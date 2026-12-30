import type {
  Accrual,
  AccrualId,
  ChargeId,
  RevenueItemId,
} from "@handijitcom/domain-billing-schedule";
import { ACCRUAL_SOURCE_TYPE } from "@handijitcom/domain-billing-schedule";
import type { AccountId } from "@handijitcom/domain-party";
import type {
  Movement,
  MovementId,
  MovementListRow,
  TreasuryAccountId,
} from "@handijitcom/domain-treasury";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";
import type { PayMethod } from "@handijitcom/engine-membership-courses-and-dues";

import type { Accounts } from "./account";
import { RUN_TYPE } from "./allocation";
import { createDebts, debtKey } from "./debts";
import type { DebtTerms, DebtView } from "./debts";
import { PERSON_TYPE } from "./whose";
import type { Accepted } from "./input";
import type { MembershipWorld } from "./world";

type LateLine = {
  /** The debt it is worked out from. */
  readonly base: string;
  readonly account: string;
  readonly name: string;
  /** A flat's account: its letter is the notice of the condominium act. */
  readonly isFlat: boolean;
  readonly debt: string;
  readonly dueOn: string;
  readonly daysLate: number;
  readonly open: number;
  readonly amount: number;
};

/** A payment as its row opens it. */
type PaymentView = {
  readonly id: string;
  readonly number: string | null;
  readonly kind: string;
  readonly method: string | null;
  readonly amount: number;
  readonly currency: string;
  readonly date: string;
  readonly accountName: string;
  readonly undo: MovementListRow["undo"];
  readonly isTakenBack: boolean;
};

type Billing = {
  /** A charge written by hand: a book, a broken locker, what an old notebook said. */
  readonly charge: (given: {
    readonly account: string;
    readonly item: string;
    readonly amount: number;
    readonly dueOn: string;
    readonly description: string;
    /** Whom it is for, on whoever's account it stands; null: the account's own. */
    readonly contact?: string | null;
  }) => { readonly id: string };
  /** Takes a charge back; one a plan or an enrolment wrote goes by its own way. */
  readonly takeBack: (
    accrual: string,
    reason: string
  ) => {
    /** Whether it can be written again: a late charge is worked out anew by its own way. */
    readonly isFinal: boolean;
  };
  /** Writes a debt nothing was paid of with another amount, in its own place: month, day and whose. */
  readonly change: (accrual: string, amount: number) => { readonly id: string };
  /** The debt as it is now, by its charge or any movement of it; null once it is deleted. */
  readonly debt: (debt: string) => DebtView | null;
  /**
   * Takes back the last change of a debt: `left` is what that change left it as (null: deleted),
   * `before` what it was (null: not there). One changed since then stays as it is, and says so.
   */
  readonly undo: (given: {
    readonly debt: string;
    readonly left: DebtTerms | null;
    readonly before: DebtTerms | null;
  }) => void;
  readonly late: (
    on: string,
    accounts?: readonly string[]
  ) => readonly LateLine[];
  readonly applyLate: (
    on: string,
    bases: readonly string[]
  ) => { readonly count: number; readonly total: number };
  readonly setDue: (movement: string, dueOn: string) => void;
  readonly collect: (given: {
    readonly account: string;
    /** Whom it was taken for: their debts close first, then the oldest of the account. */
    readonly contact?: string | null;
    readonly amount: number;
    readonly method: PayMethod;
    readonly on?: string;
    /** The till or bank it goes to; left out, the one of its method. */
    readonly into?: string;
    readonly statementLine?: string;
    readonly description?: string;
  }) => Movement;
  /** Money the account is owed, given back: the way it came, or by the method chosen. */
  readonly giveBack: (given: {
    readonly account: string;
    readonly amount: number;
    readonly method: PayMethod | null;
    readonly accept: readonly Accepted[];
  }) => readonly Movement[];
  /** Takes a payment back; answers the movements written for it. */
  readonly reversePayment: (
    movement: string,
    reason: string
  ) => readonly Movement[];
  readonly payment: (movement: string) => PaymentView;
};

const createBilling = (
  {
    clock,
    data,
    program,
    services: { billingSchedule, invoices, party, treasury },
  }: Pick<MembershipWorld, "clock" | "data" | "program" | "services">,
  accounts: Accounts
): Billing => {
  const debts = createDebts(data, party);
  const needAccount = (id: string): AccountId => {
    if (party.accounts.get(id as AccountId) === null)
      throw membershipError(
        "NOT_FOUND",
        "Borçlu bulunamadı; silinmiş olabilir."
      );
    return id as AccountId;
  };
  const accrualOf = (id: string): Accrual => {
    const known = data.db
      .prepare("SELECT 1 FROM billingschedule_accrual WHERE id = ?")
      .get(id);
    if (known === undefined)
      throw membershipError("NOT_FOUND", "Borç satırı bulunamadı.");
    return billingSchedule.getAccrual(id as AccrualId);
  };
  /** A debt of its own: one written in the parts of something else goes by that one's way. */
  const needOwn = (id: string): Accrual => {
    const accrual = accrualOf(id);
    if (accrual.reversedBy !== null || accrual.reversalOf !== null)
      throw membershipError("WRONG_STATUS", "Bu satır zaten geri alınmış.");
    if (accrual.planId !== null || (accrual.key ?? "").startsWith("refund:"))
      throw membershipError(
        "WRONG_STATUS",
        "Bu satır bir kaydın parçası; kaydından iptal edin."
      );
    if (accrual.sourceType === RUN_TYPE)
      throw membershipError(
        "WRONG_STATUS",
        "Bu satır bir gider dağıtımının payı; dağıtımın tamamı geri alınır."
      );
    if (
      invoices.liveInvoices({ origin: { type: ACCRUAL_SOURCE_TYPE, id } })
        .length > 0
    )
      throw membershipError(
        "BLOCKED",
        "Bu satırın faturası var; önce faturayı iptal edin."
      );
    return accrual;
  };
  const lateOf = (id: string): { readonly id: ChargeId } | undefined =>
    data.db
      .prepare(
        "SELECT id FROM billingschedule_charge WHERE accrual_id = ? AND kind = 'late'"
      )
      .get(id) as { id: ChargeId } | undefined;
  const late: Billing["late"] = (on, only) => {
    const names = data.db.prepare(
      `SELECT c.name, a.kind, (SELECT COALESCE(NULLIF(m.description, ''), m.reference) FROM party_movement m WHERE m.id = ?2) AS debt
       FROM party_account a JOIN party_contact c ON c.id = a.contact_id WHERE a.id = ?1`
    );
    const asked = only === undefined ? null : new Set(only);
    return billingSchedule
      .previewLateCharges({ asOf: on })
      .filter(({ accountId }) => asked === null || asked.has(accountId))
      .map((line) => {
        const { name, kind, debt } = names.get(
          line.accountId,
          line.movementId
        ) as { name: string; kind: string; debt: string };
        return {
          base: line.baseId,
          account: line.accountId,
          dueOn: line.dueDate,
          daysLate: line.daysLate,
          open: line.open,
          amount: line.amount,
          name,
          isFlat: kind === "unit",
          debt,
        };
      });
  };

  /** Writes a debt again in its own place: its month, whose it is and what it is for. */
  const writeAgain = (
    accrual: Accrual,
    { amount, dueOn }: DebtTerms
  ): AccrualId => {
    const { id } = billingSchedule.accrue({
      accountId: accrual.accountId,
      amount: amount as never,
      date: clock.today(),
      dueDate: dueOn,
      key: debtKey(accrual),
      period: accrual.period,
      reference: accrual.reference,
      sourceType: accrual.sourceType,
      sourceId: accrual.sourceId,
      revenueItemId: accrual.revenueItemId,
      description: accrual.description,
    });
    accounts.settle(accrual.accountId);
    return id;
  };
  const takeBack: Billing["takeBack"] = (id, reason) => {
    const accrual = needOwn(id);
    const late = lateOf(id);
    if (late === undefined)
      billingSchedule.reverseAccrual(accrual.id, reason, clock.today());
    else
      billingSchedule.reverseCharges({
        chargeIds: [late.id],
        reason,
        date: clock.today(),
      });
    accounts.settle(accrual.accountId);
    return { isFinal: late !== undefined };
  };
  /** Another amount or another day for a debt nothing was paid of. */
  const rewrite = (id: string, terms: DebtTerms): AccrualId => {
    const accrual = needOwn(id);
    if (lateOf(id) !== undefined)
      throw membershipError(
        "WRONG_STATUS",
        `${program.term("lateFee")} elle değişmez; yanlışsa geri alın.`
      );
    if (accrual.openAmount !== accrual.amount)
      throw membershipError(
        "WRONG_STATUS",
        "Bu borçtan ödeme alınmış; tutarı değişmez. Önce tahsilatı geri alın."
      );
    billingSchedule.reverseAccrual(
      accrual.id,
      "Tutar düzeltildi",
      clock.today()
    );
    return writeAgain(accrual, terms);
  };

  return {
    charge: ({ account, item, amount, dueOn, description, contact = null }) => {
      const accountId = needAccount(account);
      const { id } = billingSchedule.accrue({
        accountId,
        amount: amount as never,
        date: clock.today(),
        dueDate: dueOn,
        revenueItemId: item as RevenueItemId,
        ...(contact === null
          ? {}
          : { sourceType: PERSON_TYPE, sourceId: contact }),
        // What it is for is said in any case: by the item's name when nothing was written.
        description:
          description ||
          billingSchedule.getRevenueItem(item as RevenueItemId).name,
      });
      accounts.settle(account);
      return { id };
    },
    takeBack,
    change: (id, amount) => {
      // The day it was put off to stays.
      const now = debts.now(needOwn(id).id) as DebtView;
      return {
        id: now.amount === amount ? id : rewrite(id, { ...now, amount }),
      };
    },
    debt: debts.now,
    undo: ({ debt, left, before }) => {
      const now = debts.now(debt);
      if (now?.amount !== left?.amount || now?.dueOn !== left?.dueOn)
        throw membershipError(
          "CONFLICT",
          "Bu borç sonradan değişti; geri alınmadı."
        );
      if (now === null)
        writeAgain(accrualOf(debts.deleted(debt)), before as DebtTerms);
      else if (before === null) takeBack(now.accrual as string, "Geri alındı");
      else if (before.amount === now.amount)
        party.ledger.setDue({
          movementId: now.movement as never,
          dueOn: before.dueOn,
        });
      else rewrite(now.accrual as string, before);
    },
    late,
    applyLate: (on, bases) => {
      const written = billingSchedule.applyLateCharges({
        asOf: on,
        baseIds: bases,
      });
      if (written.length === 0)
        throw membershipError(
          "INVALID",
          `Uygulanacak ${program.lower("lateFee")} yok.`
        );
      for (const account of new Set(written.map(({ accountId }) => accountId)))
        accounts.settle(account);
      return {
        count: written.length,
        total: written.reduce((sum, { amount }) => sum + amount, 0),
      };
    },
    setDue: (movement, dueOn) => {
      party.ledger.setDue({ movementId: movement as never, dueOn });
    },
    collect: ({
      account,
      contact = null,
      amount,
      method,
      on = clock.today(),
      into,
      statementLine,
      description,
    }) => {
      if (on > clock.today())
        throw membershipError(
          "INVALID",
          "Tahsilat günü bugünden sonra olamaz.",
          "on"
        );
      const accountId = needAccount(account);
      const movement = treasury.recordReceipt({
        accountId: (into ??
          treasury.accountFor({ method }).id) as TreasuryAccountId,
        amount: amount as never,
        date: on,
        method,
        partyAccountId: accountId as never,
        ...(statementLine === undefined
          ? {}
          : { statementLineId: statementLine }),
        ...(description === undefined ? {} : { description }),
      });
      if (contact !== null)
        accounts.payFor(account, contact, movement.partyMovementId as string);
      accounts.settle(account);
      return movement;
    },
    giveBack: ({ account, amount, method, accept }) => {
      const accountId = needAccount(account);
      const paid = treasury.refundParty({
        partyAccountId: accountId as never,
        amount: amount as never,
        ...(method === null
          ? {}
          : { accountId: treasury.accountFor({ method }).id }),
        description: "Para iadesi",
        accept,
      });
      accounts.settle(account);
      return paid;
    },
    reversePayment: (id, reason) => {
      const movement = treasury.getMovement(id as MovementId);
      if (movement.partyAccountId === null)
        throw membershipError("NOT_FOUND", "Tahsilat bulunamadı.");
      const back = treasury.takeBack(movement.id, { reason });
      accounts.settle(movement.partyAccountId);
      return back;
    },
    payment: (id) => {
      const [row] = treasury.movements({ ids: [id as MovementId] }).rows;
      if (row === undefined)
        throw membershipError("NOT_FOUND", "Tahsilat bulunamadı.");
      return {
        id: row.id,
        number: row.number,
        kind: row.kind,
        method: row.method,
        amount: row.amount,
        currency: row.currency,
        date: row.date,
        accountName: row.accountName,
        undo: row.undo,
        isTakenBack: row.reversedBy !== null || row.takenBackBy !== null,
      };
    },
  };
};

export type { Billing, LateLine, PaymentView };
export { createBilling };

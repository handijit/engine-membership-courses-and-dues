import { BILLING_SCHEDULE_MOVEMENT_KINDS } from "@handijitcom/domain-billing-schedule";
import { addDays, daysBetween } from "@handijitcom/date";
import type {
  AccountId,
  CustomerStatement,
  CustomerStatementRow,
} from "@handijitcom/domain-party";
import { customerStatement } from "@handijitcom/domain-party/sqlite";
import { PAY_METHODS } from "@handijitcom/engine-membership-courses-and-dues";

import { dayText, debtLabel } from "./rows";
import type { Whose } from "./whose";
import { dueDaysOf, whoseOf } from "./whose";
import type { MembershipWorld } from "./world";

/** An open debt of an account, oldest first. */
type OpenDebt = {
  readonly movement: string;
  readonly label: string;
  readonly date: string;
  /** The day it is to be paid by; one written without a day is due the day it was born. */
  readonly dueOn: string;
  readonly amount: number;
  readonly open: number;
  /** What is open of it by the day: one of a debt due on one day. */
  readonly parts: readonly { readonly dueOn: string; readonly open: number }[];
  readonly isDue: boolean;
  readonly isOverdue: boolean;
  /** Whom it is for; null: the account's own (what was owed before the program). */
  readonly whose: Whose | null;
};

/** An account now (Güncel borç). */
type AccountState = {
  readonly balance: number;
  readonly overdue: number;
  /** The earliest day a debt still open was to be paid by; null when none is late. */
  readonly dueDate: string | null;
  readonly overdueDays: number;
  readonly lastPayment: string | null;
  /** What Tahsil et offers: the debts whose day has come or is near, else the nearest day's. */
  readonly offered: number;
};

/** The accounts (ORTAK section 17) as the engine's modules read them. */
type Accounts = {
  readonly state: (accountId: string) => AccountState;
  /** The same of what stands on the account for one person: a child's part of the family's. */
  readonly stateFor: (accountId: string, contact: string) => AccountState;
  /** What Tahsil et offers, person by person; empty where everything is one's. */
  readonly shares: (
    accountId: string
  ) => readonly { readonly name: string; readonly amount: number }[];
  /** A payment made for one person closes their debts first, the oldest day first. */
  readonly payFor: (accountId: string, contact: string, credit: string) => void;
  readonly openDebts: (accountId: string) => readonly OpenDebt[];
  readonly statement: (
    accountId: string,
    range?: { readonly from?: string; readonly to?: string }
  ) => CustomerStatement;
  /** What of the debt is to be paid by today, and what falls due later. */
  readonly dues: (accountId: string) => {
    readonly now: number;
    readonly later: number;
  };
  /**
   * Rule 4: what was paid closes the oldest debts, an advance the ones written after it. Called
   * after every write that adds a debt or a payment to an account, or joins two accounts.
   */
  readonly settle: (accountId: string) => void;
};

/** The day of an account's last payment (`a`: the account), as SQL. */
const LAST_PAYMENT = `(SELECT MAX(m.date) FROM party_movement m WHERE m.account_id = a.id
  AND m.side = 'credit' AND m.kind = 'collection' AND m.reversal_of IS NULL AND m.reversed_by IS NULL)`;

/** The debts of the next days a list of what falls due shows beside the late ones. */
const DUE_DAYS = 6;

const totalOf = (debts: readonly Pick<OpenDebt, "open">[]): number =>
  debts.reduce((sum, { open }) => sum + open, 0);

/** What a debt's row is: written, taken back, or put right. */
const debtType = (
  { credit, debit }: CustomerStatementRow,
  isTakenBack: boolean
): string =>
  isTakenBack && credit > 0
    ? "Borç iptali"
    : isTakenBack || debit === 0
      ? "Düzeltme"
      : "Borç";

const createAccounts = ({
  clock,
  data,
  services: { party },
}: Pick<MembershipWorld, "clock" | "data" | "services">): Accounts => {
  const { ledger } = party;
  const openDebts: Accounts["openDebts"] = (accountId) => {
    const today = clock.today();
    const open = ledger.openDebts({ accountId: accountId as AccountId, today });
    const whose = whoseOf(
      data,
      open.map(({ movement }) => movement.id)
    );
    return open.map(({ movement, dueOn, parts }) => {
      // The day put off to, else the charge's own (`dueBy: "terms"`).
      const day = dueOn ?? movement.dueDate;
      return {
        movement: movement.id,
        label: debtLabel(movement),
        // One written again on a later day is as old as it was.
        date: movement.countsFrom ?? movement.date,
        dueOn: day,
        amount: movement.amount,
        open: movement.openAmount,
        parts:
          dueOn === null
            ? [{ dueOn: day, open: movement.openAmount }]
            : parts.map((part) => ({
                dueOn: part.dueOn,
                open: part.openAmount,
              })),
        isDue: day <= today,
        isOverdue: day < today,
        whose: whose.get(movement.id) ?? null,
      };
    });
  };
  /** What is open of the debts by its day, whose it is beside it. */
  const partsOf = (debts: readonly OpenDebt[]) =>
    debts.flatMap(({ parts, whose }) =>
      parts.filter(({ open }) => open > 0).map((part) => ({ ...part, whose }))
    );
  /** What is due in the next days, else on the nearest day: an instalment of a later month waits. */
  const near = (debts: readonly OpenDebt[]) => {
    const parts = partsOf(debts);
    const nearest = parts.map(({ dueOn }) => dueOn).sort()[0] ?? "";
    const soon = addDays(clock.today(), DUE_DAYS);
    const until = nearest > soon ? nearest : soon;
    return parts.filter(({ dueOn }) => dueOn <= until);
  };
  const stateOf = (
    accountId: string,
    debts: readonly OpenDebt[],
    balance: number
  ): AccountState => {
    const today = clock.today();
    const late = partsOf(debts).filter(({ dueOn }) => dueOn < today);
    const dueDate = late.map(({ dueOn }) => dueOn).sort()[0] ?? null;
    return {
      balance,
      overdue: totalOf(late),
      dueDate,
      overdueDays: dueDate === null ? 0 : daysBetween(dueDate, today),
      lastPayment: (
        data.db
          .prepare(
            `SELECT ${LAST_PAYMENT} AS day FROM party_account a WHERE a.id = ?`
          )
          .get(accountId) as { day: string | null }
      ).day,
      offered: totalOf(near(debts)),
    };
  };
  return {
    openDebts,
    state: (accountId) =>
      stateOf(
        accountId,
        openDebts(accountId),
        ledger.balance(accountId as AccountId).balance
      ),
    stateFor: (accountId, contact) => {
      const debts = openDebts(accountId).filter(
        ({ whose }) => whose?.contact === contact
      );
      return stateOf(accountId, debts, totalOf(debts));
    },
    shares: (accountId) => {
      if (party.accounts.get(accountId as AccountId)?.kind === "person")
        return [];
      const sums = new Map<string, { name: string; amount: number }>();
      for (const { open, whose } of near(openDebts(accountId))) {
        const { contact, name } = whose ?? { contact: "", name: "Önceki borç" };
        const sum = sums.get(contact) ?? { name, amount: 0 };
        sums.set(contact, { name, amount: sum.amount + open });
      }
      return sums.size < 2 ? [] : [...sums.values()];
    },
    payFor: (accountId, contact, credit) => {
      const debts = openDebts(accountId)
        .filter(({ whose }) => whose?.contact === contact)
        .sort((a, b) => a.dueOn.localeCompare(b.dueOn));
      for (const { movement, open } of debts) {
        const { openAmount: left } = ledger.get(credit as never) as {
          openAmount: number;
        };
        if (left === 0) return;
        ledger.allocate(
          movement as never,
          credit as never,
          Math.min(left, open) as never
        );
      }
    },
    dues: (accountId) => {
      const today = clock.today();
      const parts = partsOf(openDebts(accountId));
      return {
        now: totalOf(parts.filter(({ dueOn }) => dueOn <= today)),
        later: totalOf(parts.filter(({ dueOn }) => dueOn > today)),
      };
    },
    settle: (accountId) => {
      ledger.autoAllocate(accountId as AccountId);
    },
    statement: (accountId, range = {}) => {
      const statement = customerStatement(
        { ledger, sources: new Map() },
        accountId as AccountId,
        range
      );
      // A debt goes by what it is for; a reference alone ("2026-12") says nothing to who pays. One
      // taken back says which, not why.
      const said = new Map(
        (
          data.db
            .prepare(
              `SELECT m.id, o.id IS NOT NULL AS isTakenBack, CASE WHEN o.id IS NULL THEN m.description ELSE 'Geri alındı: ' || o.description END AS description
               FROM party_movement m LEFT JOIN party_movement o ON o.id = m.reversal_of
               WHERE m.account_id = ?1 AND COALESCE(o.description, m.description) <> ''
                 AND COALESCE(o.kind, m.kind) IN (SELECT value FROM json_each(?2))`
            )
            .all(
              accountId,
              JSON.stringify(BILLING_SCHEDULE_MOVEMENT_KINDS)
            ) as {
            id: string;
            isTakenBack: number;
            description: string;
          }[]
        ).map(({ id, ...row }) => [id, row])
      );
      // How each payment came.
      const ways = new Map(
        (
          data.db
            .prepare(
              "SELECT party_movement_id AS id, method FROM treasury_movement WHERE party_account_id = ? AND party_movement_id IS NOT NULL"
            )
            .all(accountId) as { id: string; method: string }[]
        ).map(({ id, method }) => [id, method])
      );
      const moneyWords = ({ id, description }: CustomerStatementRow): string =>
        [
          PAY_METHODS.find(({ value }) => value === ways.get(id))?.label,
          description,
        ]
          .filter(Boolean)
          .join(", ");
      // The day each debt is to be paid by: the one it was put off to, else its own.
      const dueOf = dueDaysOf(
        data,
        statement.rows.map(({ id }) => id)
      );
      // On an account of several, whose each debt is.
      const whose =
        party.accounts.get(accountId as AccountId)?.kind === "person"
          ? new Map<string, Whose>()
          : whoseOf(
              data,
              statement.rows.map(({ id }) => id)
            );
      return {
        ...statement,
        rows: statement.rows.map((row) => {
          const debt = said.get(row.id);
          const text = debt?.description ?? row.label;
          const name = whose.get(row.id)?.name;
          const label = name === undefined ? text : `${name}: ${text}`;
          // A debt corrected downwards is a row that takes off: nothing of it is to be paid.
          const dueOn =
            (row.debit > 0 ? dueOf.get(row.id) : undefined) ?? row.date;
          const by = dueOn === row.date ? "" : ` · son ödeme ${dayText(dueOn)}`;
          return {
            ...row,
            label: `${label}${by}`,
            // The columns of the screen, the paper and the Excel file alike.
            ...(debt === undefined
              ? { description: moneyWords(row) }
              : {
                  type: debtType(row, debt.isTakenBack === 1),
                  // Its ledger reference is no document of the payer's.
                  number: "",
                  no: "",
                  description: `${debt.description}${by}`,
                }),
            about: name === undefined ? null : { label: name },
          };
        }),
      };
    },
  };
};

export type { Accounts, AccountState, OpenDebt };
export { createAccounts, DUE_DAYS, LAST_PAYMENT };

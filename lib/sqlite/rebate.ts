import { discountName, discountText } from "@handijitcom/app-kit";
import type { Discount } from "@handijitcom/app-kit";
import { ACCRUAL_SOURCE_TYPE } from "@handijitcom/domain-billing-schedule";
import type { RevenueItemId } from "@handijitcom/domain-billing-schedule";
import type { AccountId } from "@handijitcom/domain-party";
import {
  membershipError,
  rebateText,
} from "@handijitcom/engine-membership-courses-and-dues";

import type { Accounts } from "./account";
import type { Dues } from "./dues";
import { ENROLLMENT_TYPE, rebateKey } from "./dues";
import type { Enrollments } from "./enrollment";
import { isPeriodic } from "./pricing";
import { moneyText } from "./rows";
import type { MembershipWorld } from "./world";

type Rebates = {
  /**
   * Takes a discount off the whole of an enrolment after it was written, in place of the one before;
   * null: none. A plan's comes off what is still owed of it, the last instalment first; dues are
   * asked for at the new price from the next period on.
   */
  readonly set: (given: {
    readonly enrollment: string;
    readonly discount: Discount | null;
    /** The user is sure that MEB lets so much be taken off. */
    readonly isSure: boolean;
  }) => void;
};

const createRebates = (
  world: MembershipWorld,
  {
    accounts,
    dues,
    enrollments,
  }: {
    readonly accounts: Accounts;
    readonly dues: Dues;
    readonly enrollments: Enrollments;
  }
): Rebates => {
  const { clock, data, services } = world;
  const { billingSchedule, invoices, party } = services;
  const isInvoiced = (accrual: string): boolean =>
    invoices.liveInvoices({
      origin: { type: ACCRUAL_SOURCE_TYPE, id: accrual },
    }).length > 0;
  /** The debts a credit closed, by their movement. */
  const closedBy = (credit: string): ReadonlySet<string> =>
    new Set(
      (
        data.db
          .prepare(
            `SELECT debit_id AS debit FROM party_allocation
             WHERE credit_id = ? AND deleted_at IS NULL AND reversal_of IS NULL AND reversed_by IS NULL`
          )
          .all(credit) as { debit: string }[]
      ).map(({ debit }) => debit)
    );

  /** Writes the credit of a plan's discount in place of the one before. */
  const credit = (
    enrollment: string,
    off: number,
    discount: Discount | null
  ): void => {
    const today = clock.today();
    const key = rebateKey(enrollment);
    const lines = dues.accruals(enrollment);
    const written = lines.find((line) => line.key === key);
    if (written !== undefined) {
      const closed = closedBy(written.partyMovementId);
      if (
        lines.some(
          ({ id, partyMovementId }) =>
            closed.has(partyMovementId) && isInvoiced(id)
        )
      )
        throw membershipError(
          "CONFLICT",
          "İskonto düşülen taksidin faturası kesilmiş; iskonto artık değişmez."
        );
      billingSchedule.reverseAccrual(written.id, "İskonto değişti", today);
    }
    if (discount === null) return;
    const debts = dues
      .accruals(enrollment)
      .filter(({ planId, id }) => planId !== null && !isInvoiced(id));
    const open = debts.reduce(
      (sum, debt) => sum + (debt.openAmount as number),
      0
    );
    if (off > open)
      throw membershipError(
        "INVALID",
        open === 0
          ? "Faturası kesilmemiş borcu kalmadı; iskonto yapılamaz."
          : `İskonto, faturası kesilmemiş kalan borçtan (${moneyText(open)}) çok olamaz.`,
        "discount"
      );
    const { account, revenueItem, serviceName } = dues.payer(enrollment);
    const { partyMovementId } = billingSchedule.accrue({
      accountId: account as AccountId,
      amount: off as never,
      side: "credit",
      date: today,
      key,
      sourceType: ENROLLMENT_TYPE,
      sourceId: enrollment,
      revenueItemId: revenueItem as RevenueItemId,
      description: `${serviceName} · ${discountName(discount)}`,
    });
    let left = off;
    for (const debt of [...debts].reverse()) {
      const part = Math.min(left, debt.openAmount as number);
      if (part === 0) continue;
      party.ledger.allocate(
        debt.partyMovementId,
        partyMovementId,
        part as never
      );
      left -= part;
    }
  };

  return {
    set: ({ enrollment, discount, isSure }) => {
      const row = enrollments.needActive(enrollment);
      const service = world.record("service").get(row["service"] as string);
      const isOfDues = service !== null && isPeriodic(service);
      if (row["unit"] !== null)
        throw membershipError(
          "INVALID",
          "Dairenin aidatındaki indirim kaydın Aidat tablosuna yazılır."
        );
      if (!isOfDues && row["billing_plan"] === null)
        throw membershipError(
          "INVALID",
          "Bu kaydın borcu açılış borcu olarak girilmiş; iskonto buraya yazılmaz."
        );
      if ((discountText(discount) || null) === rebateText(row)) return;
      const before = (row["rebate_amount"] as number | null) ?? 0;
      const whole = (row["net_amount"] as number) + before;
      const off =
        discount === null
          ? 0
          : "rate" in discount
            ? Math.round((whole * discount.rate) / 10_000)
            : discount.amount;
      if (off > whole)
        throw membershipError(
          "INVALID",
          `İskonto ücretten (${moneyText(whole)}) çok olamaz.`,
          "discount"
        );
      const list = row["list_price"] as number;
      if (
        off > before &&
        service?.["refund_regime"] === "meb" &&
        (list - whole + off) * 2 > list &&
        !isSure
      )
        throw membershipError(
          "BLOCKED",
          "İndirim ilan edilen ücretin yarısını aşıyor. MEB yalnız kurum personelinin çocuğunda buna izin verir (md. 54).",
          "discount"
        );
      if (!isOfDues) credit(enrollment, off, off === 0 ? null : discount);
      enrollments.put(enrollment, {
        net_amount: whole - off,
        rebate_amount: discount === null ? null : off,
        rebate_pct2:
          discount !== null && "rate" in discount ? discount.rate : null,
      });
      accounts.settle(row["account"] as string);
    },
  };
};

export type { Rebates };
export { createRebates };

import type { Kurus, Pct2 } from "@handijitcom/decimal";
import { lateCharge } from "@handijitcom/domain-billing-schedule";
import { planAllocation } from "@handijitcom/domain-party";
import type { AllocationTarget, OpenItem } from "@handijitcom/domain-party";

/** What a payment closes. */
type Distribution = {
  readonly closed: readonly AllocationTarget[];
  /** Kuruş no debt takes: it stays on the account as an advance. */
  readonly advance: number;
};

/** Rule 4: a payment closes the oldest debt first; what is left over is an advance. */
const distributePayment = (
  amount: number,
  debts: readonly OpenItem[]
): Distribution => {
  const closed = planAllocation(amount as Kurus, debts);
  return {
    closed,
    advance: amount - closed.reduce((sum, target) => sum + target.amount, 0),
  };
};

/** The late charge of the Condominium Act (634, article 20): %5 a month, by the day. */
const CONDOMINIUM_LATE_PCT2 = 500;

type LateDebt = {
  /** Kuruş. */
  readonly amount: number;
  readonly dueOn: string;
  readonly payments?: readonly {
    readonly date: string;
    readonly amount: number;
  }[];
};

/** Rule 5: `debt × rate × days late ÷ 30`, never compounded. */
const lateCompensation = (
  { amount, dueOn, payments = [] }: LateDebt,
  asOf: string,
  monthlyPct2: number = CONDOMINIUM_LATE_PCT2
): number =>
  lateCharge({
    amount: amount as Kurus,
    dueDate: dueOn,
    payments: payments.map((payment) => ({
      date: payment.date,
      amount: payment.amount as Kurus,
    })),
    asOf,
    basis: "monthly30",
    ratePct: monthlyPct2 as Pct2,
  }).charge;

/** Who holds a flat over a stretch of days, as `asset_ownership` keeps it. */
type Holding = {
  readonly role: "owner" | "tenant";
  readonly account: string;
  readonly from: string;
  readonly to: string | null;
};

/**
 * Rule 12: the account a flat's new charge goes to on its day: the owner's, or for what the
 * occupant pays the tenant's when there is one. A debt stays with the account it was born on.
 */
const chargedAccount = (
  holdings: readonly Holding[],
  on: string,
  payer: "owner" | "occupant"
): string | null => {
  const holds = (role: Holding["role"]): string | undefined =>
    holdings.find(
      (row) =>
        row.role === role && row.from <= on && (row.to === null || on <= row.to)
    )?.account;
  return (
    (payer === "occupant" ? holds("tenant") : undefined) ??
    holds("owner") ??
    null
  );
};

export type { Distribution, Holding, LateDebt };
export {
  chargedAccount,
  CONDOMINIUM_LATE_PCT2,
  distributePayment,
  lateCompensation,
};

import { addDays, addMonths } from "@handijitcom/date";
import { mulDiv } from "@handijitcom/decimal";

/**
 * Who sets the refund of a member who leaves (YASAL.md): a school or course of the Ministry of
 * Education (`meb`), a nursery (`creche`), or a sports subscription (`subscription`).
 */
type RefundRegime = "meb" | "creche" | "subscription";

/** What the institution keeps beside what was used, by the regime; no business may add to it. */
const REFUND_DEDUCTION_PCT2: Readonly<Record<RefundRegime, number>> =
  Object.freeze({ meb: 1_000, creche: 0, subscription: 0 });

/** The last day a refund may be paid on. */
const REFUND_DEADLINE: Readonly<
  Record<RefundRegime, (leftOn: string) => string | null>
> = Object.freeze({
  meb: (leftOn: string) => addMonths(leftOn, 1),
  creche: () => null,
  subscription: (leftOn: string) => addDays(leftOn, 15),
});

type RefundQuestion = {
  readonly regime: RefundRegime;
  /** The contract's fee and what was paid of it, kuruş. */
  readonly contract: number;
  readonly paid: number;
  /** Lesson hours of a course, days of a school, a nursery or a subscription. */
  readonly used: number;
  readonly total: number;
  readonly leftOn: string;
  /** A subscription bought for a longer stay at a lower price. */
  readonly commitment?: {
    /** The discount the member had until they left. */
    readonly usedDiscount: number;
    /** What the months left would have cost. */
    readonly remainingFee: number;
  };
};

type RefundAnswer = {
  /** The fixed share the regime leaves to the institution. */
  readonly nonRefundable: number;
  /** The share of what was used. */
  readonly earned: number;
  /** What a commitment's discount takes back. */
  readonly deduction: number;
  /** Everything the institution keeps; never more than the contract. */
  readonly kept: number;
  readonly refund: number;
  /** What the member still owes when less was paid than is kept. */
  readonly owed: number;
  readonly payBy: string | null;
};

/** Rule 8: what a member who leaves gets back. */
const refundOf = ({
  regime,
  contract,
  paid,
  used,
  total,
  leftOn,
  commitment,
}: RefundQuestion): RefundAnswer => {
  if (total <= 0 || used < 0 || used > total)
    throw new TypeError(
      `refundOf: used must be between 0 and total, received ${used} of ${total}`
    );
  const nonRefundable = mulDiv(contract, REFUND_DEDUCTION_PCT2[regime], 10_000);
  const earned = mulDiv(contract, used, total);
  const deduction =
    regime === "subscription" && commitment !== undefined
      ? Math.min(commitment.usedDiscount, commitment.remainingFee)
      : 0;
  const kept = Math.min(contract, nonRefundable + earned + deduction);
  return {
    nonRefundable,
    earned,
    deduction,
    kept,
    refund: Math.max(0, paid - kept),
    owed: Math.max(0, kept - paid),
    payBy: REFUND_DEADLINE[regime](leftOn),
  };
};

export type { RefundAnswer, RefundQuestion, RefundRegime };
export { REFUND_DEDUCTION_PCT2, refundOf };

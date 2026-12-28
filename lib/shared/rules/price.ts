import { addMonths } from "@handijitcom/date";
import type { Kurus } from "@handijitcom/decimal";
import { planLines } from "@handijitcom/domain-billing-schedule";
import {
  checkEvaluateInput,
  evaluateRules,
  PROMOTION_TEXTS,
} from "@handijitcom/domain-promotion";
import type {
  EvaluateInput,
  Evaluation,
  Rule,
} from "@handijitcom/domain-promotion";

/** What a discount may ask of an enrolment, in the words a reason shows. */
const DISCOUNT_FACTS = Object.freeze({
  sibling: "Kardeşi kayıtlı",
  cash: "Peşin ödeme",
});

type DiscountFact = keyof typeof DISCOUNT_FACTS;

/** One fee and what its discounts are worked out from. */
type PriceQuestion = {
  readonly service: string;
  /** Kuruş. */
  readonly listPrice: number;
  /** The wall time the price is asked for, `YYYY-MM-DDTHH:MM`. */
  readonly at: string;
  readonly facts?: Readonly<Partial<Record<DiscountFact, boolean>>>;
  /** The discounts the user picked (a scholarship). */
  readonly selected?: readonly string[];
};

/** The question as domain-promotion's service and its pure evaluation take it. */
const discountInput = ({
  service,
  listPrice,
  at,
  facts = {},
  selected = [],
}: PriceQuestion): EvaluateInput => ({
  basket: {
    at,
    lines: [
      {
        key: "fee",
        item: { type: "membership.service", id: service },
        qty: 10_000,
        amount: listPrice,
      },
    ],
  },
  facts,
  selected,
});

/**
 * Rule 1: every discount comes off what the one before left, in their order (10.000, %10, then
 * %20: 7.200); one that does not join the others stands alone against them all, and the better of
 * the two is given. Never below zero.
 */
const discountedPrice = (
  rules: readonly Rule[],
  question: PriceQuestion
): Evaluation => {
  const input = checkEvaluateInput(
    discountInput(question),
    DISCOUNT_FACTS,
    question.at
  );
  return evaluateRules({
    rules,
    input,
    lines: input.basket.lines.map((line) => ({ ...line, groups: new Set() })),
    facts: DISCOUNT_FACTS,
    texts: PROMOTION_TEXTS,
    stacking: "combine",
  });
};

/** An instalment of a payment plan. */
type Instalment = { readonly dueOn: string; readonly amount: number };

/**
 * Rule 3: equal monthly instalments, the odd kuruş on the last ones; what is paid at once
 * (`down`) stands before them on its own day.
 */
const paymentPlan = (
  total: number,
  count: number,
  firstDueOn: string,
  down: { readonly on: string; readonly amount: number } | null = null
): readonly Instalment[] =>
  total === 0
    ? []
    : planLines({
        method: "equal",
        total: total as Kurus,
        downPayment: (down?.amount ?? 0) as Kurus,
        downPaymentDate: down?.on ?? firstDueOn,
        dueDates: Array.from({ length: count }, (_, index) =>
          addMonths(firstDueOn, index)
        ),
      }).map(({ dueDate, amount }) => ({ dueOn: dueDate, amount }));

export type { DiscountFact, Instalment, PriceQuestion };
export { DISCOUNT_FACTS, discountedPrice, discountInput, paymentPlan };

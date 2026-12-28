import { addDays, addMonths, MONTH_NAMES } from "@handijitcom/date";
import { daysIn, prorate } from "@handijitcom/domain-billing-schedule";
import type { Kurus } from "@handijitcom/decimal";

/** How often dues are charged. */
type DuesPeriod = "monthly" | "quarterly" | "yearly";

const PERIOD_MONTHS: Readonly<Record<DuesPeriod, number>> = Object.freeze({
  monthly: 1,
  quarterly: 3,
  yearly: 12,
});

type Days = { readonly from: string; readonly to: string };

/** How a month begun in its middle is asked for: by the days left of it, whole, or not at all. */
const FIRST_MONTHS = Object.freeze(["days", "whole", "none"] as const);
type FirstMonth = (typeof FIRST_MONTHS)[number];

type DuesQuestion = {
  readonly period: DuesPeriod;
  /** A whole period's dues, kuruş. */
  readonly amount: number;
  readonly startsOn: string;
  readonly endsOn: string | null;
  readonly frozen?: readonly Days[];
  /** Of the period the enrolment begins in the middle of; null: by its days. */
  readonly first?: FirstMonth | null;
  /** `YYYY-MM`. */
  readonly month: string;
};

type DuesLine = {
  /** Names the period of the enrolment: it is charged once. */
  readonly key: string;
  readonly from: string;
  readonly to: string;
  readonly amount: number;
  readonly usedDays: number;
  readonly periodDays: number;
  readonly frozenDays: number;
};

/** "Ocak 2027" of `2027-01`. */
const monthLabel = (month: string): string =>
  `${MONTH_NAMES[Number(month.slice(5, 7)) - 1] as string} ${month.slice(0, 4)}`;

/** The days two stretches share. */
const sharedDays = (a: Days, b: Days): number => {
  const from = a.from > b.from ? a.from : b.from;
  const to = a.to < b.to ? a.to : b.to;
  return from > to ? 0 : daysIn(from, to);
};

/** The period that is charged in a month: the month itself, or the one that begins in it. */
const periodIn = ({
  period,
  startsOn,
  month,
}: Pick<DuesQuestion, "period" | "startsOn" | "month">): Days | null => {
  const first = `${month}-01`;
  if (period === "monthly")
    return { from: first, to: addDays(addMonths(first, 1), -1) };
  const index = (day: string): number =>
    Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));
  const passed = index(first) - index(startsOn);
  const length = PERIOD_MONTHS[period];
  if (passed < 0 || passed % length !== 0) return null;
  return {
    from: addMonths(startsOn, passed),
    to: addDays(addMonths(startsOn, passed + length), -1),
  };
};

/**
 * Rule 2: an enrolment's dues of a month, by the days it is active and not frozen; the month's
 * own days for monthly dues, counted from the enrolment's first day for longer ones. Null when
 * nothing of it is charged in that month.
 */
const duesOf = (question: DuesQuestion): DuesLine | null => {
  const { amount, startsOn, endsOn, frozen = [], first = null } = question;
  const whole = periodIn(question);
  if (whole === null) return null;
  const active: Days = {
    from: whole.from > startsOn ? whole.from : startsOn,
    to: endsOn !== null && endsOn < whole.to ? endsOn : whole.to,
  };
  if (active.from > active.to) return null;
  const isBegun = startsOn > whole.from;
  if (isBegun && first === "none") return null;
  const periodDays = daysIn(whole.from, whole.to);
  const frozenDays = frozen.reduce(
    (sum, stretch) => sum + sharedDays(active, stretch),
    0
  );
  // Asked for whole, the days before the first one count as used.
  const from = isBegun && first === "whole" ? whole.from : active.from;
  const usedDays = daysIn(from, active.to) - frozenDays;
  return {
    key: whole.from,
    ...active,
    amount: prorate(amount as Kurus, usedDays, periodDays),
    usedDays,
    periodDays,
    frozenDays,
  };
};

export type { Days, DuesLine, DuesPeriod, DuesQuestion, FirstMonth };
export { duesOf, FIRST_MONTHS, monthLabel, periodIn, sharedDays };

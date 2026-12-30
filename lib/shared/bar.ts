import type { MenuItemId } from "./program";

/**
 * The figures of the strip under every page. Each is the count or the sum of the list it opens: a
 * figure without such a list is not here.
 */
const BAR_FIGURES = Object.freeze({
  /** The people of the business who come now. */
  active: { kind: "count", item: "people" },
  /** The enrolments that end within the week. */
  ending: { kind: "count", item: "enrollments" },
  lessons: { kind: "count", item: "attendance" },
  /** Who came today and is still here. */
  arrived: { kind: "count", item: "flow" },
  absent: { kind: "count", item: "flow" },
  faults: { kind: "count", item: "requests" },
  receivable: { kind: "money", item: "dues" },
  overdue: { kind: "money", item: "dues" },
  cash: { kind: "money", item: "cash" },
  bank: { kind: "money", item: "cash" },
} as const satisfies Readonly<
  Record<
    string,
    {
      readonly kind: "count" | "money";
      /** The page of the menu its list is on: a kind of business without the page has no such figure. */
      readonly item: MenuItemId;
    }
  >
>);

type BarFigureId = keyof typeof BAR_FIGURES;

/** What a program shows when it does not say. */
const DEFAULT_BAR: readonly BarFigureId[] = Object.freeze([
  "active",
  "receivable",
  "overdue",
  "cash",
  "bank",
]);

export type { BarFigureId };
export { BAR_FIGURES, DEFAULT_BAR };

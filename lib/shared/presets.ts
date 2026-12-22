import { VALUE_SEEDS } from "./lists";
import type { ValueListCode, ValueSeed } from "./lists";

/** What income is grouped by, as a program starts with it. */
type RevenueItemSeed = {
  readonly code: string;
  readonly name: string;
  /** The code of its late rule. */
  readonly lateRule?: string;
};

type LateRuleSeed = {
  readonly code: string;
  readonly name: string;
  /** A month's rate, `Pct2`. */
  readonly ratePct2: number;
  readonly graceDays?: number;
};

type DiscountSeed = {
  readonly code: string;
  readonly name: string;
  readonly ratePct2: number;
  readonly when: "sibling" | "cash" | "early" | "manual";
  /** The last day of an early one, `YYYY-MM-DD`. */
  readonly until?: string;
};

/**
 * The lists a program is ready with after its first start. Each entry is put in once, by its
 * code: what the user changed or removed stays so. No service is put in: its price is the
 * business's own.
 */
type Presets = {
  readonly lists?: Partial<Record<ValueListCode, readonly ValueSeed[]>>;
  readonly revenueItems?: readonly RevenueItemSeed[];
  readonly lateRules?: readonly LateRuleSeed[];
  /** Put in unused: the business sets the rate it gives before it switches one on. */
  readonly discounts?: readonly DiscountSeed[];
  /** What money is spent on (`treasury.category`). */
  readonly expenseCategories?: readonly string[];
  /** Branches (`staff.skill`). */
  readonly skills?: readonly string[];
};

/** The presets with nothing left out, as a program is made with them. */
type FullPresets = Required<Omit<Presets, "lists">> & {
  readonly lists: Readonly<Record<ValueListCode, readonly ValueSeed[]>>;
};

const ENGINE_PRESETS: FullPresets = Object.freeze({
  lists: VALUE_SEEDS,
  lateRules: [],
  discounts: [],
  skills: [],
  expenseCategories: [
    "Kira",
    "Maaş ve ücret",
    "Elektrik, su, doğal gaz",
    "İnternet ve telefon",
    "Temizlik",
    "Kırtasiye ve malzeme",
    "Bakım ve onarım",
    "Vergi ve SGK",
    "Banka masrafı",
    "Diğer gider",
  ],
  revenueItems: [
    { code: "fee", name: "Kayıt ücreti" },
    { code: "dues", name: "Aidat" },
    { code: "late", name: "Gecikme" },
  ],
});

/** The two together, the second's entry in place of the first's list. */
const mergePresets = (base: FullPresets, own: Presets = {}): FullPresets => ({
  ...base,
  ...own,
  lists: { ...base.lists, ...own.lists },
});

export type {
  DiscountSeed,
  FullPresets,
  LateRuleSeed,
  Presets,
  RevenueItemSeed,
};
export { ENGINE_PRESETS, mergePresets };

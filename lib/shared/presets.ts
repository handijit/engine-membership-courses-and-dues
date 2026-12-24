import type { Method } from "@handijitcom/domain-cost-allocation";

import { VALUE_SEEDS } from "./lists";
import type { ValueListCode, ValueSeed } from "./lists";
import type { MeterKind } from "./records/allocation";

/** What income is grouped by, as a program starts with it. */
type RevenueItemSeed = {
  readonly code: string;
  readonly name: string;
  /** Its own VAT rate, `Pct2`: 0 where it is sold without VAT (a building's dues). None: the company's. */
  readonly vatPct2?: number;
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

/** A way of sharing an expense among the flats, its parts in `Pct2` by the way's name. */
type ShareKeySeed = {
  readonly code: string;
  readonly name: string;
  readonly parts: Partial<Readonly<Record<Method, number>>>;
  readonly meter?: MeterKind;
};

/**
 * The lists a program is ready with after its first start. Each entry is put in once, by its
 * code: what the user changed or removed stays so. No service is put in: its price is the
 * business's own.
 */
type Presets = {
  /** The company's VAT rate until it says its own, `Pct2`. Default the general one. */
  readonly vatPct2?: number;
  readonly lists?: Partial<Record<ValueListCode, readonly ValueSeed[]>>;
  readonly revenueItems?: readonly RevenueItemSeed[];
  readonly lateRules?: readonly LateRuleSeed[];
  /** Put in unused: the business sets the rate it gives before it switches one on. */
  readonly discounts?: readonly DiscountSeed[];
  /** What money is spent on (`treasury.category`). */
  readonly expenseCategories?: readonly string[];
  /** How expenses are shared among the flats (`allocation.key`). */
  readonly shareKeys?: readonly ShareKeySeed[];
  /** Branches (`staff.skill`). */
  readonly skills?: readonly string[];
};

/** The presets with nothing left out, as a program is made with them. */
type FullPresets = Required<Omit<Presets, "lists">> & {
  readonly lists: Readonly<Record<ValueListCode, readonly ValueSeed[]>>;
};

const ENGINE_PRESETS = Object.freeze<FullPresets>({
  lists: VALUE_SEEDS,
  vatPct2: 2_000,
  lateRules: [],
  discounts: [],
  skills: [],
  shareKeys: [
    { code: "equal", name: "Eşit", parts: { equal: 10_000 } },
    {
      code: "land_share",
      name: "Arsa payına göre",
      parts: { land_share: 10_000 },
    },
    { code: "area", name: "Brüt m²’ye göre", parts: { area: 10_000 } },
    { code: "persons", name: "Kişi sayısına göre", parts: { persons: 10_000 } },
    {
      code: "water",
      name: "Su sayacına göre",
      parts: { meter: 10_000 },
      meter: "water",
    },
    // The heating regulation's split: 70% by what the meters show, 30% by the area.
    {
      code: "heat",
      name: "Merkezi ısıtma",
      parts: { meter: 7000, area: 3000 },
      meter: "heat",
    },
  ],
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
  ShareKeySeed,
};
export { ENGINE_PRESETS, mergePresets };

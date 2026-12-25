import { spreadEvenly } from "@handijitcom/domain-budget";
import type { Period, VersionDetail } from "@handijitcom/domain-budget";
import type { CategoryKind } from "@handijitcom/domain-treasury";
import {
  COUNTED,
  MONEY_ITEM,
  MONEY_KIND,
  MONEY_ROWS,
  membershipError,
} from "@handijitcom/engine-membership-courses-and-dues";

import type { Allocation, ShareLine } from "./allocation";
import type { MembershipWorld } from "./world";

const ITEM_TYPE = "treasury.category";

type BudgetItem = {
  readonly id: string;
  readonly name: string;
  readonly kind: CategoryKind;
  /** The year's whole amount, spread evenly over its months; null when none is written. */
  readonly amount: number | null;
  /** What was spent or came in the year before. */
  readonly before: number;
  /** The key its expenses are shared by. */
  readonly key: string | null;
};
type YearBudget = {
  readonly year: string;
  readonly items: readonly BudgetItem[];
  readonly decisionNo: string;
  readonly isWritten: boolean;
};
/** A flat's part of the year: what the plan asks of it, and every month's advance. */
type PlanShare = Pick<ShareLine, "unit" | "name" | "payer"> & {
  readonly amount: number;
  readonly monthly: number;
};
type YearPlan = YearBudget & {
  readonly expense: number;
  readonly income: number;
  readonly shares: readonly PlanShare[];
};

type Budgets = {
  readonly get: (year: string) => YearBudget;
  /** Writes the year's amounts: a change makes a revision, the one before stays as it was. */
  readonly save: (given: {
    readonly year: string;
    readonly decisionNo: string;
    readonly items: readonly {
      readonly id: string;
      readonly amount: number | null;
      readonly key?: string | null | undefined;
    }[];
  }) => YearBudget;
  /** The year's operating plan (KMK art. 37): what each flat pays of the expected expenses. */
  readonly plan: (year: string) => YearPlan;
};

/** `allocation.budget`: a year's expected income and expenses, and the plan drawn from them. */
const createBudgets = (
  {
    data,
    services: { budgets, costs, treasury },
  }: Pick<MembershipWorld, "data" | "services">,
  allocation: Allocation
): Budgets => {
  const periodOf = (year: string): Period | null =>
    budgets.periods.list().find(({ name }) => name === year) ?? null;
  const inForce = (year: string): VersionDetail | null => {
    const period = periodOf(year);
    return period === null ? null : budgets.versions.inForce(period.id);
  };

  const get: Budgets["get"] = (year) => {
    const version = inForce(year);
    const written = new Map(
      (version?.items ?? []).map(({ item, total }) => [
        item.id,
        total as number,
      ])
    );
    const before = new Map(
      (
        data.db
          .prepare(
            `SELECT ${MONEY_ITEM} AS id, SUM(CASE ${MONEY_KIND} WHEN 'income' THEN t.amount ELSE -t.amount END) AS amount
             FROM ${MONEY_ROWS} WHERE ${MONEY_KIND} IN ('income', 'expense') AND ${COUNTED}
               AND t.date >= ?1 || '-01-01' AND t.date <= ?1 || '-12-31' GROUP BY 1`
          )
          .all(String(Number(year) - 1)) as { id: string; amount: number }[]
      ).map(({ id, amount }) => [id, amount])
    );
    const items = treasury
      .listCategories({ includeInactive: true })
      .filter(({ id, isActive }) => isActive || written.has(id))
      .map(({ id, kind, name }): BudgetItem => ({
        id,
        name,
        kind,
        amount: written.get(id) ?? null,
        before: before.get(id) ?? 0,
        key: allocation.keyOf(id)?.id ?? null,
      }));
    return {
      year,
      items,
      decisionNo: version?.decisionNo ?? "",
      isWritten: version !== null,
    };
  };

  return {
    get,
    save: ({ year, decisionNo, items }) => {
      const known = get(year).items;
      const wanted = known.map((item) => {
        const given = items.find(({ id }) => id === item.id);
        if (given?.key !== undefined) allocation.remember(item.id, given.key);
        return {
          ...item,
          amount: given === undefined ? item.amount : given.amount,
        };
      });
      const asked = wanted.filter(({ amount }) => (amount ?? 0) > 0);
      if (asked.length === 0)
        throw membershipError("INVALID", "En az bir kaleme tutar yazın.");
      const period =
        periodOf(year) ??
        budgets.periods.save({
          name: year,
          firstMonth: `${year}-01`,
          lastMonth: `${year}-12`,
        });
      const count = budgets.versions.list(period.id).length;
      let version = budgets.versions.create({
        periodId: period.id,
        name: count === 0 ? "İlk bütçe" : `Değişiklik ${String(count)}`,
        kind: count === 0 ? "original" : "revision",
      });
      for (const { id, kind, amount } of asked)
        version = budgets.versions.spread(version.id, version.version, {
          direction: kind,
          item: { type: ITEM_TYPE, id },
          total: amount as number,
        });
      budgets.versions.putInForce(version.id, version.version, { decisionNo });
      return get(year);
    },
    plan: (year) => {
      const budget = get(year);
      if (!budget.isWritten)
        throw membershipError(
          "NOT_FOUND",
          `${year} bütçesi yazılmamış; önce bütçeyi kaydedin.`
        );
      const sumOf = (kind: CategoryKind): number =>
        budget.items
          .filter((item) => item.kind === kind)
          .reduce((sum, { amount }) => sum + (amount ?? 0), 0);
      // What has no key of its own is shared by the owners' shares (KMK art. 20/b).
      const fallback =
        costs.keys.byCode("land_share")?.id ??
        (costs.keys.list()[0]?.id as string);
      const shared = (kind: CategoryKind): readonly (readonly ShareLine[])[] =>
        budget.items
          .filter((item) => item.kind === kind && (item.amount ?? 0) > 0)
          .map(({ amount, key, name }) =>
            allocation.shares(
              {
                label: name,
                key: kind === "expense" ? (key ?? fallback) : fallback,
                payer: "owner",
                lines: [{ label: name, amount: amount as number }],
              },
              { isForecast: true }
            )
          );
      const totals = new Map<string, number>();
      for (const [sign, kind] of [
        [1, "expense"],
        [-1, "income"],
      ] as const)
        for (const lines of shared(kind))
          for (const { unit, amount } of lines)
            totals.set(unit, (totals.get(unit) ?? 0) + sign * amount);
      return {
        ...budget,
        expense: sumOf("expense"),
        income: sumOf("income"),
        shares: allocation.flats().map(({ id, name, owner }) => {
          const amount = Math.max(0, totals.get(id) ?? 0);
          return {
            unit: id,
            name,
            payer: owner,
            amount,
            // The months' parts differ by a kuruş at most: the largest is what is asked.
            monthly: Math.max(...spreadEvenly(amount, 12)),
          };
        }),
      };
    },
  };
};

export type { BudgetItem, Budgets, YearBudget, YearPlan };
export { createBudgets };

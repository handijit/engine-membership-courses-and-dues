import {
  UNIT_KINDS,
  VALUE_LISTS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  LateRuleId,
  RevenueItemId,
} from "@handijitcom/domain-billing-schedule";

import type { Pct2 } from "@handijitcom/decimal";
import type { Method } from "@handijitcom/domain-cost-allocation";

import { METER_TYPE } from "./meters";
import type { MembershipWorld } from "./world";

/** The setting that remembers what was put in once: an entry the user removed stays removed. */
const INSTALLED = "setup.presets";

/** A late charge counts from its debt's own due day, whenever the rule was written down. */
const LATE_SINCE = "2000-01-01";

/** What a late charge is entered as: the item the program came with, while it is kept. */
const lateItem = ({
  listRevenueItems,
}: MembershipWorld["services"]["billingSchedule"]): RevenueItemId | null =>
  listRevenueItems().find(({ code }) => code === "late")?.id ?? null;

/** The kinds of place, as domain-asset keeps them; their own fields are the dues' keys. */
const installUnitTypes = ({
  services: { assets },
}: Pick<MembershipWorld, "services">): void => {
  // A flat's meter stands in it and counts what the flat uses.
  if (assets.objectTypes.getByCode(METER_TYPE) === null)
    assets.objectTypes.define(METER_TYPE, {
      name: METER_TYPE,
      sort: UNIT_KINDS.length,
      meterUnit: "reading",
    });
  UNIT_KINDS.forEach(({ value }, sort) => {
    if (assets.objectTypes.getByCode(value) !== null) return;
    assets.objectTypes.define(value, {
      name: value,
      sort,
      fields: [
        { key: "land_share", label: "Arsa payı", type: "number" },
        { key: "gross_m2", label: "Brüt m²", type: "number" },
        { key: "people_count", label: "Kişi sayısı", type: "number" },
      ],
    });
  });
};

/**
 * Puts in what the program starts with (engine document section 8): each entry once, by its
 * code, so that what the user changed, renamed or removed stays so.
 */
const installPresets = (world: MembershipWorld): void => {
  const { lists, program, services, settings } = world;
  const { billingSchedule, costs, employee, promotions, treasury } = services;
  const {
    lists: values,
    revenueItems,
    lateRules,
    discounts,
    expenseCategories,
    skills,
    shareKeys,
  } = program.face().presets;
  const entry = settings.entry(INSTALLED);
  const installed = new Set((entry.value ?? []) as string[]);
  const before = installed.size;
  const once = (key: string, put: () => void): void => {
    if (installed.has(key)) return;
    put();
    installed.add(key);
  };
  for (const list of VALUE_LISTS)
    for (const seed of values[list])
      once(`${list}:${seed.code}`, () => {
        lists.install(list, [seed]);
      });
  for (const { code, name, vatPct2 = null } of revenueItems)
    once(`revenue_item:${code}`, () => {
      billingSchedule.saveRevenueItem({
        code,
        name,
        vatPct: vatPct2 as Pct2 | null,
      });
    });
  for (const { code, name, ratePct2, graceDays = 0 } of lateRules)
    once(`late_rule:${code}`, () => {
      billingSchedule.saveLateRule({
        name,
        ratePct: ratePct2 as never,
        graceDays,
        startsOn: LATE_SINCE,
        revenueItemId: lateItem(billingSchedule),
      });
    });
  /** The rule a seed names, unless the user renamed or removed it since. */
  const ruleOf = (code: string): LateRuleId | null => {
    const seed = lateRules.find((rule) => rule.code === code);
    const rule = billingSchedule
      .listLateRules()
      .find(({ name }) => name === seed?.name);
    return rule?.id ?? null;
  };
  for (const { code, lateRule } of revenueItems)
    if (lateRule !== undefined)
      once(`revenue_item.rule:${code}`, () => {
        const item = billingSchedule
          .listRevenueItems()
          .find((each) => each.code === code);
        if (item !== undefined)
          billingSchedule.saveRevenueItem({
            ...item,
            lateRuleId: ruleOf(lateRule),
          });
      });
  discounts.forEach(({ code, name, ratePct2, when, until }, index) => {
    once(`discount:${code}`, () => {
      promotions.rules.save({
        code,
        name,
        active: false,
        mode: when === "manual" ? "optional" : "automatic",
        effect: { kind: "percent", pct2: ratePct2 },
        condition: {
          validTo: until ?? null,
          facts: when === "sibling" || when === "cash" ? [when] : [],
        },
        order: (index + 1) * 10,
      });
    });
  });
  for (const name of expenseCategories)
    once(`expense:${name}`, () => {
      treasury.createCategory({ kind: "expense", name });
    });
  if (program.isModuleOn("allocation"))
    for (const { code, name, parts, meter = "" } of shareKeys)
      once(`share_key:${code}`, () => {
        costs.keys.save({
          code,
          name,
          description: meter,
          components: Object.entries(parts).map(([method, weightPct2]) => ({
            method: method as Method,
            weightPct2,
          })),
        });
      });
  for (const name of skills)
    once(`skill:${name}`, () => {
      employee.skills.save({ name });
    });
  if (installed.size > before)
    settings.save(
      INSTALLED,
      [...installed],
      ...(entry.version === null ? [] : [entry.version])
    );
};

export { LATE_SINCE, lateItem, installPresets, installUnitTypes };

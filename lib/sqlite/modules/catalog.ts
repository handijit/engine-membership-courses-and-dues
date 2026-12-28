import { companyVatRate } from "@handijitcom/app-kit";
import { uniqueKey } from "@handijitcom/data";
import { addDays } from "@handijitcom/date";
import { createSequences } from "@handijitcom/data/sqlite";
import type {
  LateRule,
  LateRuleId,
  RevenueItem,
  RevenueItemId,
} from "@handijitcom/domain-billing-schedule";
import type { Rule } from "@handijitcom/domain-promotion";
import {
  fieldOf,
  operation,
  operationTable,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  DISCOUNT,
  duesOf,
  FIRST_MONTHS,
  ENTITLEMENT_UNITS,
  LATE_RULE,
  membershipError,
  monthLabel,
  REVENUE_ITEM,
  SERVICE,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  DuesPeriod,
  FirstMonth,
} from "@handijitcom/engine-membership-courses-and-dues";
import { sortKeyTr } from "@handijitcom/tr";
import { z } from "zod";

import { day, id } from "../input";
import { isPeriodic, mostInstalments } from "../pricing";
import type { Pricing } from "../pricing";
import { LATE_SINCE, lateItem } from "../presets";
import { replaceChildren, tableRecord } from "@handijitcom/engine-kit/sqlite";
import { nameOf, pageOf } from "../rows";
import { MEMBERSHIP_TABLE } from "../schema";
import { SERVICE_TYPE } from "../services";
import { codeOf, holderOf } from "../taken";
import type { MembershipWorld } from "../world";

type Meta = {
  readonly id: string;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
};

const metaOf = ({ id: key, version, createdAt, updatedAt }: Meta) => ({
  id: key,
  version,
  created_at: createdAt,
  updated_at: updatedAt,
  deleted_at: null,
});

/** A record over a short list a package answers whole: its rows, its save and its removal. */
const shortRecord = (
  rows: () => readonly RecordServiceRow[],
  write: Pick<RecordService, "save" | "remove">
): RecordService => ({
  list: (query) => pageOf(rows(), query, "name"),
  get: (key) => rows().find((row) => row.id === key) ?? null,
  ...write,
});

const serviceRecord = (world: MembershipWorld): RecordService => {
  const {
    data,
    hooks,
    program,
    services: { billingSchedule, entitlements },
  } = world;
  const numbers = createSequences(data);
  /** The one kind of right per unit, made when a service first gives it. */
  const kindOf = (unit: string | null): string | null => {
    if (unit === null) return null;
    const known = entitlements.kinds.list().find(({ code }) => code === unit);
    return (
      known ??
      entitlements.kinds.save({
        code: unit,
        name: program.text(
          (
            ENTITLEMENT_UNITS.find(
              ({ value }) => value === unit
            ) as (typeof ENTITLEMENT_UNITS)[number]
          ).label
        ),
        unit: unit as never,
      })
    ).id;
  };
  /** The rate a service takes while it has none of its own: its item's, else the company's. */
  const vatElse = (item: RevenueItemId) => {
    const { vatPct } = billingSchedule.getRevenueItem(item);
    return {
      vat_else: vatPct ?? companyVatRate(world.settings),
      is_vat_of_item: vatPct !== null,
    };
  };
  const rule = (kind: string, column: string): string =>
    `(SELECT u.${column} FROM membership_usage_rule u WHERE u.service_id = t.id
       AND u.kind = '${kind}' AND u.active = 1 AND u.deleted_at IS NULL)`;
  const COPIED = [
    "name",
    "kind",
    "price",
    "vat_pct2",
    "exemption_code",
    "billing_period",
    "max_installments",
    "duration_days",
    "entitlement_unit",
    "entitlement_amount",
    "expires_after_days",
    "freeze_allowance_days",
    "freeze_allowance_count",
    "cancel_window_min",
    "valid_from",
    "valid_to",
    "active",
  ];
  return tableRecord(data, {
    table: MEMBERSHIP_TABLE.service,
    select: `t.code AS code, ${COPIED.map((column) => `t.${column} AS ${column}`).join(", ")},
      t.revenue_item_id AS revenue_item, t.unit_type_code AS unit_type, t.level_id AS level,
      ${nameOf("billingschedule_revenue_item", "t.revenue_item_id")} AS revenue_item_name,
      ${nameOf("membership_level", "t.level_id")} AS level_name,
      ${rule("refund", "refund_regime")} AS refund_regime,
      ${rule("credit", "unit_amount")} AS absence_credit,
      ${rule("charge", "unit_amount")} AS arrival_charge`,
    booleans: ["active"],
    read: (row) => ({
      ...vatElse(row["revenue_item"] as RevenueItemId),
      windows: data.db
        .prepare(
          `SELECT CAST(weekday AS TEXT) AS weekday, starts_at, ends_at FROM membership_service_window
           WHERE service_id = ? AND deleted_at IS NULL ORDER BY weekday, starts_at`
        )
        .all(row.id),
    }),
    sorts: {
      code: "t.code_key",
      kind: "t.kind",
      price: "t.price",
      billing_period: "t.billing_period",
      active: "t.active",
    },
    filters: { kind: "t.kind", active: "t.active" },
    write: ({ value, previous }) => {
      const holder = (code: string): string | null =>
        holderOf(
          data,
          "membership_service",
          { code_key: uniqueKey(code) },
          previous?.id
        );
      const code = codeOf(
        value("code") as string | null,
        () =>
          numbers.next("membership.service", { prefix: "H", width: 3 }).text,
        holder
      );
      return {
        ...Object.fromEntries(COPIED.map((column) => [column, value(column)])),
        code,
        code_key: uniqueKey(code),
        name_sort: sortKeyTr(value("name") as string),
        revenue_item_id: value("revenue_item"),
        unit_type_code: value("unit_type"),
        level_id: value("level"),
        entitlement_kind_id: kindOf(value("entitlement_unit") as string | null),
      };
    },
    saved: (serviceId, { value, previous }) => {
      replaceChildren(
        data,
        MEMBERSHIP_TABLE.service_window,
        { service_id: serviceId },
        ["weekday", "starts_at", "ends_at"],
        ((value("windows") ?? []) as readonly Record<string, string>[]).map(
          (row) => ({
            ...row,
            weekday: Number(row["weekday"]),
          })
        )
      );
      const regime = value("refund_regime") as string | null;
      const credit = value("absence_credit") as number | null;
      const charge = value("arrival_charge") as number | null;
      const item = value("revenue_item");
      replaceChildren(
        data,
        MEMBERSHIP_TABLE.usage_rule,
        { service_id: serviceId },
        ["kind"],
        [
          ...(regime === null
            ? []
            : [
                {
                  kind: "refund",
                  basis:
                    regime === "meb" && value("entitlement_unit") !== null
                      ? "unused_sessions"
                      : "unused_days",
                  refund_regime: regime,
                  // YASAL.md: the MEB rule keeps a tenth of the fee, the others nothing.
                  deduction_pct2: regime === "meb" ? 1000 : 0,
                },
              ]),
          ...(credit === null
            ? []
            : [
                {
                  kind: "credit",
                  basis: "excused_absent_days",
                  unit_amount: credit,
                  revenue_item_id: item,
                },
              ]),
          ...(charge === null
            ? []
            : [
                {
                  kind: "charge",
                  basis: "arrival_days",
                  unit_amount: charge,
                  revenue_item_id: item,
                },
              ]),
        ]
      );
      if (previous !== null && previous["price"] !== value("price"))
        hooks.events.emit({
          type: "membership.service.repriced",
          service: serviceId,
        });
    },
    canRemove: ({ id: serviceId }) => {
      const isUsed = data.db
        .prepare(
          `SELECT 1 FROM membership_enrollment WHERE service_id = ?1 AND deleted_at IS NULL
           UNION SELECT 1 FROM membership_group WHERE service_id = ?1 AND deleted_at IS NULL
           UNION SELECT 1 FROM promotion_rule_scope s JOIN promotion_rule r ON r.id = s.rule_id
             WHERE s.ref_id = ?1 AND s.deleted_at IS NULL AND r.deleted_at IS NULL`
        )
        .get(serviceId);
      if (isUsed !== undefined)
        throw membershipError(
          "CONFLICT",
          "Bu hizmet kullanılıyor; satışını durdurmak için “Kullanımda” işaretini kaldırın."
        );
    },
  });
};

const revenueItemRecord = (world: MembershipWorld): RecordService => {
  const {
    data,
    services: { billingSchedule },
  } = world;
  const rows = (): RecordServiceRow[] => {
    const rules = new Map(
      billingSchedule.listLateRules().map(({ id, name }) => [id, name])
    );
    return billingSchedule
      .listRevenueItems({ includeInactive: true })
      .map((item: RevenueItem) => ({
        ...metaOf(item),
        name: item.name,
        vat_pct2: item.vatPct,
        late_rule: item.lateRuleId,
        late_rule_name:
          item.lateRuleId === null ? null : rules.get(item.lateRuleId),
        active: item.isActive,
      }));
  };
  return shortRecord(rows, {
    save: ({ id: key, version, values }, previous) => {
      const value = fieldOf(values, previous);
      return billingSchedule.saveRevenueItem({
        ...(key === null
          ? {}
          : {
              id: key as RevenueItemId,
              version: version as number,
              code: billingSchedule.getRevenueItem(key as RevenueItemId).code,
            }),
        name: value("name") as string,
        vatPct: value("vat_pct2") as never,
        lateRuleId: value("late_rule") as LateRuleId | null,
        isActive: value("active") as boolean,
      }).id;
    },
    remove: ({ id: key, version }) => {
      const isUsed = data.db
        .prepare(
          "SELECT 1 FROM membership_service WHERE revenue_item_id = ? AND deleted_at IS NULL"
        )
        .get(key);
      if (isUsed !== undefined)
        throw membershipError(
          "CONFLICT",
          "Bu kalemi kullanan hizmet var; önce hizmetin kalemini değiştirin."
        );
      billingSchedule.removeRevenueItem(key as RevenueItemId, version);
    },
  });
};

const lateRuleRecord = ({
  clock,
  data,
  services: { billingSchedule },
}: MembershipWorld): RecordService => {
  const rows = (): RecordServiceRow[] =>
    billingSchedule.listLateRules().map((rule: LateRule) => ({
      ...metaOf(rule),
      name: rule.name,
      rate_pct2: rule.rates.at(-1)?.ratePct ?? rule.ratePct,
      grace_days: rule.graceDays,
      active: rule.isActive,
    }));
  return shortRecord(rows, {
    save: ({ id: key, version, values }, previous) => {
      const value = fieldOf(values, previous);
      const rate = value("rate_pct2") as never;
      const current =
        key === null ? null : billingSchedule.getLateRule(key as LateRuleId);
      const isCharged =
        data.db
          .prepare(
            "SELECT 1 FROM billingschedule_charge WHERE rule_id = ? AND status <> 'reversed'"
          )
          .get(key) !== undefined;
      const today = clock.today();
      return billingSchedule.saveLateRule({
        ...(key === null
          ? {}
          : { id: key as LateRuleId, version: version as number }),
        name: value("name") as string,
        // What was charged stays at its rate; another rate works from the next day on.
        ...(current === null || !isCharged
          ? { ratePct: rate }
          : {
              ratePct: current.ratePct,
              rates:
                previous?.["rate_pct2"] === rate
                  ? current.rates
                  : [
                      ...current.rates.filter(({ from }) => from <= today),
                      { from: addDays(today, 1), ratePct: rate },
                    ],
            }),
        startsOn: LATE_SINCE,
        revenueItemId: lateItem(billingSchedule),
        graceDays: value("grace_days") as number,
        isActive: value("active") as boolean,
      }).id;
    },
    remove: ({ id: key, version }) => {
      const isUsed = data.db
        .prepare(
          "SELECT 1 FROM billingschedule_revenue_item WHERE late_rule_id = ? AND deleted_at IS NULL"
        )
        .get(key);
      if (isUsed !== undefined)
        throw membershipError(
          "CONFLICT",
          "Bu kuralı kullanan ücret kalemi var; önce kalemin kuralını değiştirin."
        );
      billingSchedule.removeLateRule(key as LateRuleId, version);
    },
  });
};

/** When a rule of domain-promotion holds, in the words of an enrolment. */
const whenOf = ({ condition, mode }: Rule): string =>
  condition.facts[0] ?? (mode === "optional" ? "manual" : "early");

const discountRecord = ({
  services: { promotions },
}: MembershipWorld): RecordService => {
  const asRow = (rule: Rule): RecordServiceRow => ({
    ...metaOf(rule),
    name: rule.name,
    rate_pct2: (rule.effect as { pct2: number }).pct2,
    when: whenOf(rule),
    until: rule.condition.validTo,
    service: rule.condition.items[0]?.id ?? null,
    joins: rule.combine === "sequential",
    order_no: rule.order,
    active: rule.active,
  });
  return {
    list: ({ search, filters, offset, limit }) => {
      const page = promotions.rules.list({
        search,
        offset,
        limit,
        ...(typeof filters["active"] === "boolean"
          ? { active: filters["active"] }
          : {}),
      });
      return { rows: page.rows.map(asRow), total: page.total };
    },
    get: (key) => {
      const rule = promotions.rules.get(key);
      return rule === null ? null : asRow(rule);
    },
    save: ({ id: key, version, values }, previous) => {
      const value = fieldOf(values, previous);
      const when = value("when") as string;
      const service = value("service") as string | null;
      return promotions.rules.save({
        ...(key === null
          ? {}
          : {
              id: key,
              version: version as number,
              code: (promotions.rules.get(key) as Rule).code,
            }),
        name: value("name") as string,
        active: value("active") as boolean,
        mode: when === "manual" ? "optional" : "automatic",
        effect: { kind: "percent", pct2: value("rate_pct2") as number },
        condition: {
          validTo: value("until") as string | null,
          facts: when === "sibling" || when === "cash" ? [when] : [],
          items: service === null ? [] : [{ type: SERVICE_TYPE, id: service }],
        },
        combine: value("joins") === true ? "sequential" : "best",
        order: value("order_no") as number,
      }).id;
    },
    remove: ({ id: key, version }) => {
      promotions.rules.remove(key, version);
    },
    restore: ({ id: key, version }) =>
      asRow(promotions.rules.restore(key, version)),
  };
};

/** `catalog`: what is sold, by which item it is billed, its discounts and its late rule. */
const catalogModule = (
  world: MembershipWorld,
  { pricing }: { readonly pricing: Pricing }
): OperationTable => {
  const { bridge, clock, operations } = world;
  return {
    ...bridge(LATE_RULE.id, lateRuleRecord(world)),
    ...bridge(REVENUE_ITEM.id, revenueItemRecord(world)),
    ...bridge(SERVICE.id, serviceRecord(world)),
    ...bridge(DISCOUNT.id, discountRecord(world)),
    ...operationTable(operations, "catalog", {
      "catalog.price.preview": operation({
        input: z.object({
          service: id,
          contact: id.nullable().default(null),
          guardian: id.nullable().default(null),
          on: day.optional(),
          group: id.nullable().default(null),
          startsOn: day.optional(),
          endsOn: day.nullable().default(null),
          discounts: z.array(id).max(20).default([]),
          agreed: z.number().int().min(0).nullable().default(null),
          downPayment: z.number().int().min(0).default(0),
          /** 1: paid at once. One that takes no instalments is shown as it is paid, at once. */
          installments: z.number().int().min(1).max(60).default(1),
          firstDueOn: day.optional(),
          firstMonth: z.enum(FIRST_MONTHS).default("days"),
        }),
        run: ({
          on = clock.today(),
          firstDueOn = on,
          startsOn = on,
          endsOn,
          group,
          installments,
          firstMonth,
          ...ask
        }) => {
          const service = pricing.need(ask.service);
          const most = mostInstalments(service);
          const { list, net, evaluation, isTight, plan } = pricing.price({
            ...ask,
            on,
            firstDueOn,
            installments: most === 1 ? 1 : installments,
          });
          const billing = service["billing_period"] as string;
          const lastDay = endsOn ?? pricing.lastDay(service, group, startsOn);
          const month = startsOn.slice(0, 7);
          const firstBy = (asked: FirstMonth) =>
            isPeriodic(service)
              ? duesOf({
                  period: billing as DuesPeriod,
                  amount: net,
                  startsOn,
                  endsOn: lastDay,
                  first: asked,
                  month,
                })
              : null;
          const first = firstBy(firstMonth);
          const [days, whole] = [firstBy("days"), firstBy("whole")];
          // Neither days, rights nor a period: how much was used could not be told later.
          const needsEnd =
            lastDay === null &&
            !isPeriodic(service) &&
            service["kind"] !== "one_time" &&
            (service["entitlement_amount"] ?? null) === null;
          return {
            list,
            discounts: evaluation.applied.map(({ ruleId, name, amount }) => ({
              id: ruleId,
              name,
              amount,
            })),
            net,
            plan,
            isTight,
            billing,
            /** The most instalments it is sold in. */
            most,
            /** What is written today of dues asked for every period. */
            first:
              first === null
                ? null
                : {
                    label: monthLabel(month),
                    amount: first.amount,
                    usedDays: first.usedDays,
                    periodDays: first.periodDays,
                  },
            /** What a month begun in its middle comes to by its days and whole; null: nothing to choose. */
            firstMonth:
              days === null ||
              whole === null ||
              days.usedDays === whole.usedDays
                ? null
                : {
                    label: monthLabel(month),
                    days: days.amount,
                    whole: whole.amount,
                  },
            needsEnd,
            /** The day offered as the last one: that of the last instalment. */
            suggestedEnd:
              needsEnd && plan.length > 1
                ? (plan.at(-1) as (typeof plan)[number]).dueOn
                : null,
          };
        },
      }),
    }),
  };
};

export { catalogModule };

import { uniqueKey } from "@handijitcom/data";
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
  discountInput,
  ENTITLEMENT_UNITS,
  LATE_RULE,
  membershipError,
  paymentPlan,
  REVENUE_ITEM,
  SERVICE,
} from "@handijitcom/engine-membership-courses-and-dues";
import { sortKeyTr } from "@handijitcom/tr";
import { z } from "zod";

import { day, id } from "../input";
import type { People } from "../people";
import { nameOf, pageOf, replaceChildren, tableRecord } from "../table-record";
import type { MembershipWorld } from "../world";

const SERVICE_TYPE = "membership.service";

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

const serviceRecord = ({
  data,
  services: { entitlements },
}: MembershipWorld): RecordService => {
  const numbers = createSequences(data);
  /** The one kind of right per unit, made when a service first gives it. */
  const kindOf = (unit: string | null): string | null => {
    if (unit === null) return null;
    const known = entitlements.kinds.list().find(({ code }) => code === unit);
    return (
      known ??
      entitlements.kinds.save({
        code: unit,
        name: ENTITLEMENT_UNITS.find(({ value }) => value === unit)
          ?.label as string,
        unit: unit as never,
      })
    ).id;
  };
  const rule = (kind: string, column: string): string =>
    `(SELECT u.${column} FROM membership_usage_rule u WHERE u.service_id = t.id
       AND u.kind = '${kind}' AND u.active = 1 AND u.deleted_at IS NULL)`;
  const COPIED = [
    "name",
    "kind",
    "price",
    "vat_pct2",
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
    table: "service",
    select: `t.code AS code, ${COPIED.map((column) => `t.${column} AS ${column}`).join(", ")},
      t.revenue_item_id AS revenue_item, t.unit_type_code AS unit_type, t.level_id AS level,
      ${nameOf("billingschedule_revenue_item", "t.revenue_item_id")} AS revenue_item_name,
      ${nameOf("membership_level", "t.level_id")} AS level_name,
      ${rule("refund", "refund_regime")} AS refund_regime,
      ${rule("credit", "unit_amount")} AS absence_credit,
      ${rule("charge", "unit_amount")} AS arrival_charge`,
    booleans: ["active"],
    read: (row) => ({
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
    write: ({ value }) => {
      const code =
        (value("code") as string | null) ??
        numbers.next("membership.service", { prefix: "H", width: 3 }).text;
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
    saved: (serviceId, { value }) => {
      replaceChildren(
        data,
        "service_window",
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
        "usage_rule",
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

const revenueItemRecord = ({
  data,
  services: { billingSchedule },
}: MembershipWorld): RecordService => {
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
  data,
  services: { billingSchedule },
}: MembershipWorld): RecordService => {
  const rows = (): RecordServiceRow[] =>
    billingSchedule.listLateRules().map((rule: LateRule) => ({
      ...metaOf(rule),
      name: rule.name,
      rate_pct2: rule.ratePct,
      grace_days: rule.graceDays,
      active: rule.isActive,
    }));
  return shortRecord(rows, {
    save: ({ id: key, version, values }, previous) => {
      const value = fieldOf(values, previous);
      return billingSchedule.saveLateRule({
        ...(key === null
          ? {}
          : { id: key as LateRuleId, version: version as number }),
        name: value("name") as string,
        ratePct: value("rate_pct2") as never,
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
  { people }: { readonly people: People }
): OperationTable => {
  const { bridge, clock, data, operations, services } = world;
  const catalog = {
    ...bridge(LATE_RULE.id, lateRuleRecord(world)),
    ...bridge(REVENUE_ITEM.id, revenueItemRecord(world)),
    ...bridge(SERVICE.id, serviceRecord(world)),
    ...bridge(DISCOUNT.id, discountRecord(world)),
  };
  /** Whether one of the person's brothers or sisters is enrolled now. */
  const hasSibling = (contact: string): boolean =>
    people.siblings(contact).some(
      (sibling) =>
        data.db
          .prepare(
            `SELECT 1 FROM membership_enrollment WHERE contact_id = ? AND status IN ('active', 'frozen')
               AND deleted_at IS NULL`
          )
          .get(sibling) !== undefined
    );
  return {
    ...catalog,
    ...operationTable(operations, "catalog", {
      "catalog.price.preview": operation({
        input: z.object({
          service: id,
          contact: id.nullable().default(null),
          on: day.optional(),
          discounts: z.array(id).max(20).default([]),
          /** 1: paid at once. */
          installments: z.number().int().min(1).max(60).default(1),
          firstDueOn: day.optional(),
        }),
        run: ({
          service,
          contact,
          on = clock.today(),
          discounts,
          installments,
          firstDueOn = on,
        }) => {
          const row = world.record(SERVICE.id).get(service);
          if (row === null)
            throw membershipError(
              "NOT_FOUND",
              "Hizmet bulunamadı; silinmiş olabilir."
            );
          const most = (row["max_installments"] as number | null) ?? 1;
          if (installments > most)
            throw membershipError(
              "INVALID",
              most === 1
                ? "Bu hizmette taksit yok."
                : `Bu hizmette en çok ${most} taksit olur.`,
              "installments"
            );
          const listPrice = row["price"] as number;
          const priced = services.promotions.evaluate(
            discountInput({
              service,
              listPrice,
              at: `${on}T12:00`,
              facts: {
                sibling: contact !== null && hasSibling(contact),
                cash: installments === 1,
              },
              selected: discounts,
            })
          );
          return {
            list: listPrice,
            discounts: priced.applied.map(({ ruleId, name, amount }) => ({
              id: ruleId,
              name,
              amount,
            })),
            net: priced.total,
            plan: paymentPlan(priced.total, installments, firstDueOn),
          };
        },
      }),
    }),
  };
};

export { catalogModule };

import { newId } from "@handijitcom/data";
import { addMonths } from "@handijitcom/date";
import type {
  AccrualId,
  RevenueItemId,
} from "@handijitcom/domain-billing-schedule";
import type { AccountId } from "@handijitcom/domain-party";
import { monthLabel } from "@handijitcom/engine-membership-courses-and-dues";

import type { Accounts } from "./account";
import { ENROLLMENT_TYPE } from "./dues";
import type { MembershipWorld } from "./world";

type UsageKind = "refund" | "charge";

/** What a month's attendance changes in what is owed: meals not eaten, half days come. */
type UsageLine = {
  readonly kind: UsageKind;
  readonly units: number;
  readonly unitAmount: number;
  readonly revenueItem: string | null;
  /** What was written for it before: a mark corrected since moves the line by the difference. */
  readonly settled: number;
  readonly settledUnits: number;
  /** Whether a line or a correction of it stands. */
  readonly isWritten: boolean;
};

type UsageQuery = {
  readonly month: string;
  /** Left out: every enrolment that goes on. */
  readonly enrollment?: string;
  /** The last day counted; left out, the month's own. */
  readonly until?: string;
};

type Usage = {
  /** The lines of a month that are not written yet, by enrolment. */
  readonly read: (
    query: UsageQuery
  ) => ReadonlyMap<string, readonly UsageLine[]>;
  /** The lines with a credit no greater than what the month was charged, less `most` when given. */
  readonly within: (
    enrollment: string,
    month: string,
    lines: readonly UsageLine[],
    limit?: {
      /** Dues about to be written, which a month without a charge of its own is refunded from. */
      readonly coming?: number;
      readonly most?: number;
    }
  ) => readonly UsageLine[];
  /**
   * Writes the lines on the account and answers their ids. Of an enrolment that ended a line stays
   * as it was first written: what changed since is a line of its own.
   */
  readonly write: (given: {
    readonly enrollment: string;
    readonly account: string;
    readonly month: string;
    readonly lines: readonly UsageLine[];
    readonly on: string;
    readonly dueOn: string;
    readonly isEnded?: boolean;
  }) => readonly string[];
  /** Does what changes a person's mark of a day; an enrolment that ended is asked the difference. */
  readonly following: (contact: string, day: string, act: () => void) => void;
  /** Takes back the corrections of an enrolment: of a month, or those written since a moment. */
  readonly takeBack: (
    enrollment: string,
    which: { readonly month: string } | { readonly since: string },
    reason: string
  ) => void;
  /** The enrolments that ran out and whose last days may still be unsettled, with their last day. */
  readonly ended: () => readonly {
    readonly enrollment: string;
    readonly account: string;
    readonly endsOn: string;
  }[];
};

/** An enrolment that ended, as a mark corrected after it finds it. */
type Ended = {
  readonly id: string;
  readonly account: string;
  readonly last: string;
  readonly isMonthly: number;
  /** What its cancellation kept; null: it ran out by its own end. */
  readonly kept: number | null;
  /** The lines the cancellation wrote, as JSON. */
  readonly absences: string | null;
};

type UsageRow = UsageLine & {
  readonly enrollment: string;
  /** The day the price was set: one set after somebody left says nothing of their days. */
  readonly pricedOn: string;
};

/** What a correction written after the end comes from; the first line is the enrolment's own. */
const CORRECTION_TYPES: Readonly<Record<UsageKind, string>> = Object.freeze({
  refund: "membership.meal_refund",
  charge: "membership.half_day",
});
const IS_CORRECTION = `source_type IN ('${CORRECTION_TYPES.refund}', '${CORRECTION_TYPES.charge}')
  AND reversal_of IS NULL AND reversed_by IS NULL`;

/** The statuses a usage rule counts when it names none. */
const COUNTED: Readonly<Record<UsageKind, readonly string[]>> = Object.freeze({
  refund: ["excused", "sick"],
  charge: ["present", "late"],
});

/** The months back an enrolment that ran out is still looked at: a business shut for the summer. */
const ENDED_MONTHS = 6;

/** What the lines add to what is owed. */
const usageTotal = (lines: readonly UsageLine[]): number =>
  lines.reduce(
    (sum, { kind, units, unitAmount, settled }) =>
      sum + (kind === "refund" ? -1 : 1) * (units * unitAmount - settled),
    0
  );

const createUsage = (
  { clock, data, services: { billingSchedule } }: MembershipWorld,
  accounts: Accounts
): Usage => {
  /** The live charges and credits of an enrolment a credit of the month is measured by. */
  const refundable = (
    enrollment: string,
    month: string,
    item: string | null,
    coming: number
  ): number => {
    const rows = data.db
      .prepare(
        `SELECT period, revenue_item_id AS item, purpose, amount FROM billingschedule_accrual
         WHERE source_type = '${ENROLLMENT_TYPE}' AND source_id = ?1 AND reversal_of IS NULL AND reversed_by IS NULL
           AND ((purpose IS NULL AND side = 'debit') OR purpose = 'attendance_refund')
         UNION ALL SELECT period, revenue_item_id, 'attendance_refund', CASE side WHEN 'credit' THEN amount ELSE -amount END
         FROM billingschedule_accrual WHERE source_type = '${CORRECTION_TYPES.refund}' AND source_id = ?1
           AND reversal_of IS NULL AND reversed_by IS NULL`
      )
      .all(enrollment) as {
      period: string | null;
      item: string | null;
      purpose: string | null;
      amount: number;
    }[];
    const charges = rows.filter(({ purpose }) => purpose === null);
    const hasMonth = charges.some(({ period }) => period === month);
    const hasItem =
      charges.some((row) => row.item === item) || (!hasMonth && coming > 0);
    const sum = (isCredit: boolean): number =>
      rows
        .filter(
          (row) =>
            (row.purpose !== null) === isCredit &&
            (!hasMonth || row.period === month) &&
            (!hasItem || row.item === item)
        )
        .reduce((total, { amount }) => total + amount, 0);
    // The month's own line is written anew, so what it holds now is not in its way.
    const own = rows
      .filter((row) => row.purpose !== null && row.period === month)
      .filter((row) => row.item === item)
      .reduce((total, { amount }) => total + amount, 0);
    return Math.max(0, sum(false) + (hasMonth ? 0 : coming) - sum(true) + own);
  };

  /** The days of a month each price counts, with what stands written for them. */
  const rowsOf = ({
    month,
    enrollment = null,
    until = null,
  }: {
    readonly month: string;
    readonly enrollment?: string | null;
    readonly until?: string | null;
  }): readonly UsageRow[] =>
    (["refund", "charge"] as const).flatMap((kind) =>
      (
        data.db
          .prepare(
            `SELECT e.id AS enrollment, u.unit_amount AS price, u.revenue_item_id AS item, report_day(u.updated_at) AS pricedOn,
               (SELECT COUNT(DISTINCT substr(s.starts_at, 1, 10)) FROM scheduling_attendance a
                  JOIN scheduling_session s ON s.id = a.session_id AND s.deleted_at IS NULL
                WHERE a.contact_id = e.contact_id AND a.deleted_at IS NULL AND s.starts_at >= ?2 AND s.starts_at < ?3
                  AND substr(s.starts_at, 1, 10) >= e.starts_on
                  AND (e.ends_on IS NULL OR substr(s.starts_at, 1, 10) <= e.ends_on)
                  AND (?6 IS NULL OR substr(s.starts_at, 1, 10) <= ?6)
                  AND a.status IN (SELECT value FROM json_each(CASE WHEN u.statuses = '[]' THEN ?4 ELSE u.statuses END))
               ) AS units, w.amount AS written, w.used_days AS writtenUnits, w.revenue_item_id AS writtenItem,
               k.amount AS corrected, k.units AS correctedUnits, k.price AS correctedPrice, k.item AS correctedItem
             FROM membership_usage_rule u
               JOIN membership_enrollment e ON e.service_id = u.service_id AND e.deleted_at IS NULL
                 AND (e.status = 'active' OR ?5 IS NOT NULL)
               LEFT JOIN billingschedule_accrual w ON w.source_id = e.id AND w.source_type = '${ENROLLMENT_TYPE}'
                 AND w.purpose = ?7 AND w.period = ?8 AND w.reversal_of IS NULL AND w.reversed_by IS NULL
               LEFT JOIN (SELECT source_id, SUM(CASE side WHEN ?10 THEN amount ELSE -amount END) AS amount,
                   SUM(CAST(reference AS INTEGER)) AS units, MAX(revenue_item_id) AS item,
                   MAX(amount / ABS(CAST(reference AS INTEGER))) AS price
                 FROM billingschedule_accrual WHERE source_type = ?9 AND period = ?8 AND reversal_of IS NULL
                   AND reversed_by IS NULL GROUP BY source_id) k ON k.source_id = e.id
             WHERE u.kind = ?1 AND u.active = 1 AND u.deleted_at IS NULL AND u.unit_amount > 0
               AND (?5 IS NULL OR e.id = ?5)`
          )
          .all(
            kind === "refund" ? "credit" : "charge",
            `${month}-01`,
            addMonths(`${month}-01`, 1),
            JSON.stringify(COUNTED[kind]),
            enrollment,
            until,
            kind === "refund" ? "attendance_refund" : "attendance_charge",
            month,
            CORRECTION_TYPES[kind],
            kind === "refund" ? "credit" : "debit"
          ) as {
          enrollment: string;
          price: number;
          item: string | null;
          pricedOn: string;
          units: number;
          written: number | null;
          writtenUnits: number | null;
          writtenItem: string | null;
          corrected: number | null;
          correctedUnits: number | null;
          correctedPrice: number | null;
          correctedItem: string | null;
        }[]
      ).map((row) => {
        // What was written before keeps the price it was written with.
        const [unitAmount, revenueItem] =
          row.written !== null
            ? [
                Math.round(row.written / (row.writtenUnits as number)),
                row.writtenItem,
              ]
            : row.corrected !== null
              ? [row.correctedPrice as number, row.correctedItem]
              : [row.price, row.item];
        return {
          enrollment: row.enrollment,
          pricedOn: row.pricedOn,
          kind,
          units: row.units,
          unitAmount,
          revenueItem,
          settled: (row.written ?? 0) + (row.corrected ?? 0),
          settledUnits: (row.writtenUnits ?? 0) + (row.correctedUnits ?? 0),
          isWritten: row.written !== null || row.corrected !== null,
        };
      })
    );
  /** The days of a line that may be written: a credit stays inside what was charged. */
  const allowed = (
    enrollment: string,
    month: string,
    { kind, revenueItem, unitAmount, units }: UsageLine,
    { coming = 0, most = Number.POSITIVE_INFINITY } = {}
  ): number =>
    kind === "charge"
      ? units
      : Math.min(
          units,
          Math.floor(
            Math.max(
              0,
              Math.min(most, refundable(enrollment, month, revenueItem, coming))
            ) / unitAmount
          )
        );
  const takeBackAll = (
    where: string,
    params: readonly string[],
    reason: string
  ): void => {
    for (const { id } of data.db
      .prepare(
        `SELECT id FROM billingschedule_accrual WHERE ${IS_CORRECTION} AND ${where} ORDER BY id`
      )
      .all(...params) as { id: AccrualId }[])
      billingSchedule.reverseAccrual(id, reason, clock.today());
  };
  const correct = (given: {
    readonly enrollment: string;
    readonly account: string;
    readonly month: string;
    readonly line: UsageLine;
    /** The days added; below zero, taken off. */
    readonly days: number;
    readonly on: string;
    readonly dueOn: string;
  }): string => {
    const { days, line } = given;
    const { kind, revenueItem, unitAmount } = line;
    return billingSchedule.accrue({
      accountId: given.account as AccountId,
      amount: Math.abs(days * unitAmount) as never,
      side: (kind === "refund") === days > 0 ? "credit" : "debit",
      date: given.on,
      dueDate: given.dueOn,
      period: given.month,
      key: `usage:${newId()}`,
      sourceType: CORRECTION_TYPES[kind],
      sourceId: given.enrollment,
      revenueItemId: revenueItem as RevenueItemId | null,
      // The days it moves the line by: read back when the next correction is worked out.
      reference: String(days),
      description: `Yoklama düzeltmesi: ${kind === "refund" ? "gelinmeyen" : "gelinen"} gün ${days > 0 ? "+" : "−"}${String(Math.abs(days))} · ${monthLabel(given.month)}`,
    }).id;
  };

  /** The enrolments of a person that ended on a day or after it. */
  const endedOf = (contact: string, day: string): readonly Ended[] =>
    data.db
      .prepare(
        `SELECT e.id, e.account_id AS account, COALESCE(r.refund_on, e.ends_on) AS last, r.kept, r.absences,
           s.billing_period = 'monthly' AS isMonthly
         FROM membership_enrollment e JOIN membership_service s ON s.id = e.service_id
           LEFT JOIN membership_refund r ON r.enrollment_id = e.id AND r.deleted_at IS NULL AND r.reversed_by IS NULL
         WHERE e.contact_id = ?1 AND e.deleted_at IS NULL AND e.starts_on <= ?2
           AND ((e.status = 'cancelled' AND r.refund_on >= ?2) OR (e.status = 'active' AND e.ends_on >= ?2 AND e.ends_on < ?3))
         ORDER BY e.id`
      )
      .all(contact, day, clock.today()) as Ended[];
  /** What a cancellation leaves for the credits of a month: what it kept less those of the other. */
  const leftOf = (
    { id, absences, isMonthly, kept, last }: Ended,
    month: string
  ): number => {
    const own = last.slice(0, 7);
    const before = addMonths(`${own}-01`, -1).slice(0, 7);
    const months = isMonthly === 1 ? [own] : [own, before];
    if (kept === null || !months.includes(month))
      return Number.POSITIVE_INFINITY;
    const { given } = data.db
      .prepare(
        `SELECT COALESCE(SUM(CASE side WHEN 'credit' THEN amount ELSE -amount END), 0) AS given
         FROM billingschedule_accrual WHERE reversal_of IS NULL AND reversed_by IS NULL AND period <> ?1
           AND period IN (SELECT value FROM json_each(?2))
           AND ((source_type = '${CORRECTION_TYPES.refund}' AND source_id = ?3)
             OR (purpose = 'attendance_refund' AND id IN (SELECT value FROM json_each(?4))))`
      )
      .get(month, JSON.stringify(months), id, absences) as { given: number };
    return kept - given;
  };

  return {
    read: (query) => {
      const lines = new Map<string, UsageLine[]>();
      for (const { enrollment, ...line } of rowsOf(query))
        if (line.units !== line.settledUnits)
          lines.set(enrollment, [...(lines.get(enrollment) ?? []), line]);
      return lines;
    },
    within: (enrollment, month, lines, limit) =>
      lines.flatMap((line) => {
        const units = allowed(enrollment, month, line, limit);
        return units * line.unitAmount === line.settled
          ? []
          : [{ ...line, units }];
      }),
    write: ({
      enrollment,
      account,
      month,
      lines,
      on,
      dueOn,
      isEnded = false,
    }) =>
      lines.flatMap((line) => {
        const { kind, units, unitAmount, revenueItem, settledUnits } = line;
        if (isEnded && line.isWritten)
          return [
            correct({
              enrollment,
              account,
              month,
              line,
              days: units - settledUnits,
              on,
              dueOn,
            }),
          ];
        // One that goes on again has one line of the month, whatever was corrected in between.
        takeBackAll(
          "source_type = ? AND source_id = ? AND period = ?",
          [CORRECTION_TYPES[kind], enrollment, month],
          "Yoklama yeniden hesaplandı"
        );
        const written = billingSchedule.setAttendanceLine({
          accountId: account as AccountId,
          kind,
          sourceType: ENROLLMENT_TYPE,
          sourceId: enrollment,
          period: month,
          units,
          unitAmount: unitAmount as never,
          date: on,
          dueDate: dueOn,
          reversedOn: clock.today(),
          revenueItemId: revenueItem as RevenueItemId | null,
          description: `${kind === "refund" ? "Gelinmeyen" : "Gelinen"} ${String(units)} gün · ${monthLabel(month)}`,
        });
        return written === null ? [] : [written.id];
      }),
    following: (contact, day, act) => {
      const month = day.slice(0, 7);
      const today = clock.today();
      const read = (each: Ended): readonly UsageRow[] =>
        rowsOf({ month, enrollment: each.id, until: each.last });
      const found = endedOf(contact, day).map((each) => ({
        each,
        before: read(each),
      }));
      act();
      for (const { each, before } of found) {
        let isMoved = false;
        for (const [index, line] of read(each).entries()) {
          const was = before[index] as UsageRow;
          if (!line.isWritten && line.pricedOn > each.last) continue;
          const limit = { most: leftOf(each, month) };
          // Only what the mark changed: a month nobody settled is not settled by it.
          const days = Math.max(
            allowed(each.id, month, line, limit) -
              allowed(each.id, month, was, limit),
            -line.settledUnits
          );
          if (days === 0) continue;
          correct({
            enrollment: each.id,
            account: each.account,
            month,
            line,
            days,
            on: today,
            dueOn: today,
          });
          isMoved = true;
        }
        if (isMoved) accounts.settle(each.account);
      }
    },
    takeBack: (enrollment, which, reason) => {
      const [column, value] =
        "month" in which
          ? ["period = ?", which.month]
          : ["created_at >= ?", which.since];
      takeBackAll(`source_id = ? AND ${column}`, [enrollment, value], reason);
    },
    ended: () =>
      // A price set after somebody left says nothing of the days they were here.
      data.db
        .prepare(
          `SELECT DISTINCT e.id AS enrollment, e.account_id AS account, e.ends_on AS endsOn FROM membership_enrollment e
             JOIN membership_usage_rule u ON u.service_id = e.service_id AND u.kind IN ('credit', 'charge') AND u.active = 1
               AND u.deleted_at IS NULL AND u.unit_amount > 0 AND report_day(u.updated_at) <= e.ends_on
           WHERE e.status = 'active' AND e.deleted_at IS NULL AND e.ends_on < ? AND e.ends_on >= ? ORDER BY e.id`
        )
        .all(clock.today(), addMonths(clock.today(), -ENDED_MONTHS)) as {
        enrollment: string;
        account: string;
        endsOn: string;
      }[],
  };
};

export type { Usage, UsageLine };
export { CORRECTION_TYPES, createUsage, usageTotal };

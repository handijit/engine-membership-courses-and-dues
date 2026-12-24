import { addMonths } from "@handijitcom/date";
import type { RevenueItemId } from "@handijitcom/domain-billing-schedule";
import type { AccountId } from "@handijitcom/domain-party";
import { monthLabel } from "@handijitcom/engine-membership-courses-and-dues";

import { ENROLLMENT_TYPE } from "./dues";
import type { MembershipWorld } from "./world";

/** What a month's attendance changes in what is owed: meals not eaten, half days come. */
type UsageLine = {
  readonly kind: "refund" | "charge";
  readonly units: number;
  readonly unitAmount: number;
  readonly revenueItem: string | null;
  /** What was written for it before: a mark corrected since moves the line by the difference. */
  readonly settled: number;
};

type UsageQuery = {
  readonly month: string;
  /** Left out: every enrolment. */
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
  /** Writes the lines on the account and answers their ids. */
  readonly write: (given: {
    readonly enrollment: string;
    readonly account: string;
    readonly month: string;
    readonly lines: readonly UsageLine[];
    readonly on: string;
    readonly dueOn: string;
  }) => readonly string[];
  /** The enrolments that ran out and whose last days may still hold a credit, with their last day. */
  readonly ended: () => readonly {
    readonly enrollment: string;
    readonly account: string;
    readonly endsOn: string;
  }[];
};

/** The statuses a usage rule counts when it names none. */
const COUNTED = Object.freeze({
  credit: ["excused", "sick"],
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

const createUsage = ({
  clock,
  data,
  services: { billingSchedule },
}: MembershipWorld): Usage => {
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
         WHERE source_type = '${ENROLLMENT_TYPE}' AND source_id = ? AND reversal_of IS NULL AND reversed_by IS NULL
           AND ((purpose IS NULL AND side = 'debit') OR purpose = 'attendance_refund')`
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

  return {
    read: ({ month, enrollment = null, until = null }) => {
      const lines = new Map<string, UsageLine[]>();
      const next = addMonths(`${month}-01`, 1);
      for (const kind of ["credit", "charge"] as const) {
        const rows = data.db
          .prepare(
            `SELECT e.id AS enrollment, u.unit_amount AS unitAmount, u.revenue_item_id AS revenueItem,
               (SELECT COUNT(DISTINCT substr(s.starts_at, 1, 10)) FROM scheduling_attendance a
                  JOIN scheduling_session s ON s.id = a.session_id AND s.deleted_at IS NULL
                WHERE a.contact_id = e.contact_id AND a.deleted_at IS NULL AND s.starts_at >= ?2 AND s.starts_at < ?3
                  AND substr(s.starts_at, 1, 10) >= e.starts_on
                  AND (e.ends_on IS NULL OR substr(s.starts_at, 1, 10) <= e.ends_on)
                  AND (?6 IS NULL OR substr(s.starts_at, 1, 10) <= ?6)
                  AND a.status IN (SELECT value FROM json_each(CASE WHEN u.statuses = '[]' THEN ?4 ELSE u.statuses END))
               ) AS units, w.amount AS settled, w.used_days AS settledUnits, w.revenue_item_id AS settledItem
             FROM membership_usage_rule u
               JOIN membership_enrollment e ON e.service_id = u.service_id AND e.deleted_at IS NULL AND e.status = 'active'
               LEFT JOIN billingschedule_accrual w ON w.source_id = e.id AND w.source_type = '${ENROLLMENT_TYPE}'
                 AND w.purpose = ?7 AND w.period = ?8 AND w.reversal_of IS NULL AND w.reversed_by IS NULL
             WHERE u.kind = ?1 AND u.active = 1 AND u.deleted_at IS NULL AND u.unit_amount > 0
               AND (?5 IS NULL OR e.id = ?5)`
          )
          .all(
            kind,
            `${month}-01`,
            next,
            JSON.stringify(COUNTED[kind]),
            enrollment,
            until,
            kind === "credit" ? "attendance_refund" : "attendance_charge",
            month
          ) as {
          enrollment: string;
          unitAmount: number;
          revenueItem: string | null;
          units: number;
          settled: number | null;
          settledUnits: number | null;
          settledItem: string | null;
        }[];
        for (const row of rows) {
          if (row.units === (row.settledUnits ?? 0)) continue;
          // A line written before keeps the price it was written with.
          const isWritten = row.settled !== null;
          lines.set(row.enrollment, [
            ...(lines.get(row.enrollment) ?? []),
            {
              kind: kind === "credit" ? "refund" : "charge",
              units: row.units,
              unitAmount: isWritten
                ? Math.round(
                    (row.settled as number) / (row.settledUnits as number)
                  )
                : row.unitAmount,
              revenueItem: isWritten ? row.settledItem : row.revenueItem,
              settled: row.settled ?? 0,
            },
          ]);
        }
      }
      return lines;
    },
    within: (
      enrollment,
      month,
      lines,
      { coming = 0, most = Number.POSITIVE_INFINITY } = {}
    ) =>
      lines.flatMap((line) => {
        if (line.kind === "charge") return [line];
        const max = Math.min(
          most,
          refundable(enrollment, month, line.revenueItem, coming)
        );
        const units = Math.min(line.units, Math.floor(max / line.unitAmount));
        return units * line.unitAmount === line.settled
          ? []
          : [{ ...line, units }];
      }),
    write: ({ enrollment, account, month, lines, on, dueOn }) =>
      lines.flatMap(({ kind, units, unitAmount, revenueItem }) => {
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
          revenueItemId: revenueItem as RevenueItemId | null,
          description: `${kind === "refund" ? "Gelinmeyen" : "Gelinen"} ${String(units)} gün · ${monthLabel(month)}`,
        });
        return written === null ? [] : [written.id];
      }),
    ended: () =>
      // A price set after somebody left says nothing of the days they were here.
      data.db
        .prepare(
          `SELECT e.id AS enrollment, e.account_id AS account, e.ends_on AS endsOn FROM membership_enrollment e
             JOIN membership_usage_rule u ON u.service_id = e.service_id AND u.kind = 'credit' AND u.active = 1
               AND u.deleted_at IS NULL AND u.unit_amount > 0 AND date(u.updated_at) <= e.ends_on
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
export { createUsage, usageTotal };

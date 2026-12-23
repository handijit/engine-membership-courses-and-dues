import { sha256Hex } from "@handijitcom/data/sqlite";
import { addMonths } from "@handijitcom/date";
import type {
  AccrualId,
  RevenueItemId,
} from "@handijitcom/domain-billing-schedule";
import type { AccountId } from "@handijitcom/domain-party";
import {
  membershipError,
  monthLabel,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { Days } from "@handijitcom/engine-membership-courses-and-dues";

import type { Accounts } from "./account";
import { duesKey, ENROLLMENT_TYPE, PAYER_SQL } from "./dues";
import type { Dues, DuesPayer } from "./dues";
import type { MembershipWorld } from "./world";

/** What the attendance of the month before changes in the dues: meals not eaten, half days come. */
type UsageLine = {
  readonly kind: "refund" | "charge";
  readonly units: number;
  readonly unitAmount: number;
  readonly revenueItem: string | null;
};

/** One enrolment's dues in a run. */
type RunLine = {
  readonly enrollment: string;
  readonly number: string;
  readonly contact: string;
  readonly name: string;
  readonly account: string;
  readonly payer: string;
  /** The flat it is asked for, by its place ("A Blok / 1"); null where dues are a person's. */
  readonly unit: string | null;
  /** What the payer is to the flat. */
  readonly role: "owner" | "tenant" | null;
  readonly service: string;
  /** The month's dues by its days. */
  readonly amount: number;
  readonly usedDays: number;
  readonly periodDays: number;
  readonly frozenDays: number;
  readonly usage: readonly UsageLine[];
  /** What the account will owe for it: the dues with the month before settled. */
  readonly total: number;
};

type RunPreview = {
  readonly month: string;
  /** Names what was shown: a run is posted for the lines the user saw, or not at all. */
  readonly token: string;
  readonly lines: readonly RunLine[];
  readonly total: number;
  /** Charged before: a second run of the month writes nothing for them. */
  readonly charged: number;
  /** Frozen for the whole of their period. */
  readonly frozen: readonly {
    readonly enrollment: string;
    readonly name: string;
  }[];
};

type RunQuery = {
  readonly month: string;
  /** Left out: every service that has dues. */
  readonly services?: readonly string[] | undefined;
};

/** A run that was posted, as it stands now. */
type PostedRun = {
  readonly month: string;
  readonly on: string;
  readonly count: number;
  readonly total: number;
  readonly open: number;
};

type DuesRuns = {
  readonly preview: (query: RunQuery) => RunPreview;
  readonly post: (
    query: RunQuery & {
      readonly token: string;
      readonly dueOn: string;
      readonly exclude: readonly string[];
    }
  ) => { readonly count: number; readonly total: number };
  readonly list: () => readonly PostedRun[];
  /** Takes back a run's lines nothing was paid of; those with a payment stay and are counted. */
  readonly reverse: (run: {
    readonly month: string;
    readonly on: string;
    readonly reason: string;
  }) => { readonly reversed: number; readonly kept: number };
};

/** The statuses a usage rule counts when it names none. */
const COUNTED = Object.freeze({
  credit: ["excused", "sick"],
  charge: ["present", "late"],
});

/** The lines a run wrote: the ones of the enrolment wizard carry the enrolment's number. */
const RUN_LINES = `r.reversal_of IS NULL AND r.reversed_by IS NULL AND r.reference = r.period
  AND r.source_type = '${ENROLLMENT_TYPE}'`;

/** What a line's payer (`o`) is to its flat (`p.unit`) on a day; one who is both lives there as its owner. */
const roleSql = (day: string): string =>
  `(SELECT w.role FROM asset_ownership w JOIN party_account h ON h.id = w.party_id
    WHERE w.object_id = p.unit AND h.contact_id = o.id AND w.deleted_at IS NULL AND w.from_date <= '${day}'
      AND (w.to_date IS NULL OR w.to_date >= '${day}') ORDER BY w.role LIMIT 1)`;

const createDuesRuns = (
  { clock, data, services: { billingSchedule } }: MembershipWorld,
  { accounts, dues }: { readonly accounts: Accounts; readonly dues: Dues }
): DuesRuns => {
  /** How much of a charge a credit closed. */
  const closedBy = (credit: AccrualId, debit: AccrualId): number =>
    (
      data.db
        .prepare(
          `SELECT COALESCE(SUM(x.amount), 0) AS n FROM party_allocation x
             JOIN billingschedule_accrual c ON c.party_movement_id = x.credit_id
             JOIN billingschedule_accrual d ON d.party_movement_id = x.debit_id
           WHERE c.id = ? AND d.id = ? AND x.deleted_at IS NULL AND x.reversal_of IS NULL AND x.reversed_by IS NULL`
        )
        .get(credit, debit) as { n: number }
    ).n;

  /** The month before's days at school by the services' usage rules, not settled yet. */
  const usageOf = (
    month: string
  ): ReadonlyMap<string, readonly UsageLine[]> => {
    const before = addMonths(`${month}-01`, -1).slice(0, 7);
    const lines = new Map<string, UsageLine[]>();
    for (const kind of ["credit", "charge"] as const) {
      const rows = data.db
        .prepare(
          `SELECT e.id AS enrollment, u.unit_amount AS unitAmount, u.revenue_item_id AS revenueItem,
             COUNT(DISTINCT substr(s.starts_at, 1, 10)) AS units
           FROM membership_usage_rule u
             JOIN membership_enrollment e ON e.service_id = u.service_id AND e.deleted_at IS NULL AND e.status = 'active'
             JOIN scheduling_attendance a ON a.contact_id = e.contact_id AND a.deleted_at IS NULL
             JOIN scheduling_session s ON s.id = a.session_id AND s.deleted_at IS NULL
           WHERE u.kind = ?1 AND u.active = 1 AND u.deleted_at IS NULL AND u.unit_amount > 0
             AND s.starts_at >= ?2 AND s.starts_at < ?3
             AND substr(s.starts_at, 1, 10) >= e.starts_on AND (e.ends_on IS NULL OR substr(s.starts_at, 1, 10) <= e.ends_on)
             AND a.status IN (SELECT value FROM json_each(CASE WHEN u.statuses = '[]' THEN ?4 ELSE u.statuses END))
           GROUP BY e.id`
        )
        .all(
          kind,
          `${before}-01`,
          `${month}-01`,
          JSON.stringify(COUNTED[kind])
        ) as (Omit<UsageLine, "kind"> & { enrollment: string })[];
      const purpose =
        kind === "credit" ? "attendance_refund" : "attendance_charge";
      const settled = new Map(
        (
          data.db
            .prepare(
              `SELECT source_id AS id, SUM(amount) AS amount FROM billingschedule_accrual
               WHERE purpose = ? AND period = ? AND source_type = '${ENROLLMENT_TYPE}'
                 AND reversal_of IS NULL AND reversed_by IS NULL GROUP BY source_id`
            )
            .all(purpose, before) as { id: string; amount: number }[]
        ).map(({ id, amount }) => [id, amount])
      );
      for (const { enrollment, ...line } of rows)
        if (settled.get(enrollment) !== line.units * line.unitAmount)
          lines.set(enrollment, [
            ...(lines.get(enrollment) ?? []),
            { kind: kind === "credit" ? "refund" : "charge", ...line },
          ]);
    }
    return lines;
  };

  const preview: DuesRuns["preview"] = ({ month, services }) => {
    const first = `${month}-01`;
    const next = addMonths(first, 1);
    const payers = data.db
      .prepare(
        `SELECT p.*, c.name AS person, o.name AS payer, u.code AS unitCode, ${roleSql(clock.today())} AS role FROM (${PAYER_SQL} AND e.status = 'active'
             AND s.billing_period IN ('monthly', 'quarterly', 'yearly') AND e.starts_on < ?1
             AND (e.ends_on IS NULL OR e.ends_on >= ?2)
             AND (?3 IS NULL OR e.service_id IN (SELECT value FROM json_each(?3)))) p
           JOIN party_contact c ON c.id = p.contact JOIN party_account a ON a.id = p.account
           JOIN party_contact o ON o.id = a.contact_id
           LEFT JOIN asset_object u ON u.id = p.unit LEFT JOIN asset_object b ON b.id = u.parent_id
         ORDER BY b.code_key, length(u.code), u.code_key, c.name_sort, p.number`
      )
      .all(
        next,
        first,
        services === undefined ? null : JSON.stringify(services)
      ) as (DuesPayer & {
      person: string;
      payer: string;
      unitCode: string | null;
      role: RunLine["role"];
    })[];
    const frozen = new Map<string, Days[]>();
    for (const { id, from, to } of data.db
      .prepare(
        `SELECT owner_id AS id, starts_on AS "from", COALESCE(ended_on, ends_on) AS "to" FROM entitlement_freeze
         WHERE owner_type = '${ENROLLMENT_TYPE}' AND status <> 'cancelled' AND deleted_at IS NULL`
      )
      .all() as (Days & { id: string })[])
      frozen.set(id, [...(frozen.get(id) ?? []), { from, to }]);
    const written = new Set(
      (
        data.db
          .prepare(
            `SELECT accrual_key AS key FROM billingschedule_accrual WHERE period = ? AND accrual_key LIKE 'dues:%'
               AND reversal_of IS NULL AND reversed_by IS NULL AND deleted_at IS NULL`
          )
          .all(month) as { key: string }[]
      ).map(({ key }) => key)
    );
    const usage = usageOf(month);
    const lines: RunLine[] = [];
    const idle: { enrollment: string; name: string }[] = [];
    let charged = 0;
    for (const payer of payers) {
      const line = dues.lineOf(payer, month, frozen.get(payer.id) ?? []);
      if (line === null) continue;
      if (written.has(duesKey(payer.id, line.key))) {
        charged += 1;
        continue;
      }
      if (line.usedDays === 0) {
        idle.push({ enrollment: payer.id, name: payer.person });
        continue;
      }
      if (line.amount === 0) continue;
      const settled = usage.get(payer.id) ?? [];
      lines.push({
        enrollment: payer.id,
        number: payer.number,
        contact: payer.contact,
        name: payer.person,
        account: payer.account,
        payer: payer.payer,
        unit: payer.unitCode,
        role: payer.role,
        service: payer.serviceName,
        amount: line.amount,
        usedDays: line.usedDays,
        periodDays: line.periodDays,
        frozenDays: line.frozenDays,
        usage: settled,
        total: settled.reduce(
          (sum, { kind, units, unitAmount }) =>
            sum + (kind === "refund" ? -1 : 1) * units * unitAmount,
          line.amount
        ),
      });
    }
    return {
      month,
      token: sha256Hex(
        JSON.stringify(
          lines.map(({ enrollment, account, amount, usage: extra }) => [
            enrollment,
            account,
            amount,
            extra,
          ])
        )
      ),
      lines,
      total: lines.reduce((sum, line) => sum + line.total, 0),
      charged,
      frozen: idle,
    };
  };

  return {
    preview,
    post: ({ token, dueOn, exclude, ...query }) => {
      const { month } = query;
      const shown = preview(query);
      if (shown.token !== token)
        throw membershipError(
          "CONFLICT",
          "Kayıtlar önizlemeden sonra değişti; listeyi yeniden hesaplayın."
        );
      const left = new Set(exclude);
      const lines = shown.lines.filter(
        ({ enrollment }) => !left.has(enrollment)
      );
      if (lines.length === 0)
        throw membershipError("INVALID", "Yazılacak aidat yok.");
      const on = clock.today();
      const before = addMonths(`${month}-01`, -1).slice(0, 7);
      for (const { enrollment, account, usage } of lines) {
        const payer = dues.payer(enrollment);
        const line = dues.lineOf(payer, month, dues.frozen(enrollment));
        dues.charge(payer, line as NonNullable<typeof line>, {
          month,
          on,
          dueOn,
        });
        for (const { kind, units, unitAmount, revenueItem } of usage)
          billingSchedule.setAttendanceLine({
            accountId: account as AccountId,
            kind,
            sourceType: ENROLLMENT_TYPE,
            sourceId: enrollment,
            period: before,
            units,
            unitAmount: unitAmount as never,
            date: on,
            dueDate: dueOn,
            revenueItemId: revenueItem as RevenueItemId | null,
            description: `${kind === "refund" ? "Gelinmeyen" : "Gelinen"} ${units} gün · ${monthLabel(before)}`,
          });
      }
      for (const account of new Set(lines.map((line) => line.account)))
        accounts.settle(account);
      return {
        count: lines.length,
        total: lines.reduce((sum, line) => sum + line.total, 0),
      };
    },
    list: () =>
      data.db
        .prepare(
          `SELECT r.period AS month, r.date AS "on", COUNT(*) AS count, SUM(r.amount) AS total,
             SUM(COALESCE(i.open_amount, 0)) AS open
           FROM billingschedule_accrual r LEFT JOIN party_open_item i ON i.movement_id = r.party_movement_id
           WHERE ${RUN_LINES} AND r.accrual_key LIKE 'dues:%' GROUP BY r.period, r.date
           ORDER BY r.period DESC, r.date DESC LIMIT 60`
        )
        .all() as PostedRun[],
    reverse: ({ month, on, reason }) => {
      const rows = data.db
        .prepare(
          `SELECT r.id, r.account_id AS account, r.source_id AS enrollment FROM billingschedule_accrual r
           WHERE ${RUN_LINES} AND r.accrual_key LIKE 'dues:%' AND r.period = ? AND r.date = ? ORDER BY r.id`
        )
        .all(month, on) as {
        id: AccrualId;
        account: string;
        enrollment: string;
      }[];
      if (rows.length === 0)
        throw membershipError("NOT_FOUND", "Bu ayın aidatı yazılmamış.");
      const settled = data.db.prepare(
        `SELECT id FROM billingschedule_accrual WHERE purpose IN ('attendance_refund', 'attendance_charge')
           AND source_type = '${ENROLLMENT_TYPE}' AND source_id = ? AND period = ? AND date = ?
           AND reversal_of IS NULL AND reversed_by IS NULL`
      );
      const before = addMonths(`${month}-01`, -1).slice(0, 7);
      let kept = 0;
      for (const { id, enrollment } of rows) {
        // What the attendance took off goes first: it may have closed a part of the dues.
        const extras = settled.all(enrollment, before, on) as {
          id: AccrualId;
        }[];
        const credits = extras.reduce(
          (sum, extra) => sum + closedBy(extra.id, id),
          0
        );
        const line = billingSchedule.getAccrual(id);
        if ((line.openAmount as number) + credits !== line.amount) {
          kept += 1;
          continue;
        }
        for (const extra of extras)
          billingSchedule.reverseAccrual(extra.id, reason);
        billingSchedule.reverseAccrual(id, reason);
      }
      for (const account of new Set(rows.map((row) => row.account)))
        accounts.settle(account);
      return { reversed: rows.length - kept, kept };
    },
  };
};

export type { DuesRuns, PostedRun, RunLine, RunPreview, UsageLine };
export { createDuesRuns };

import { sha256Hex } from "@handijitcom/data/sqlite";
import { addMonths } from "@handijitcom/date";
import type { AccrualId } from "@handijitcom/domain-billing-schedule";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";
import type { Days } from "@handijitcom/engine-membership-courses-and-dues";

import { groupedBy } from "./every";
import type { Accounts } from "./account";
import { duesKey, ENROLLMENT_TYPE, PAYER_SQL } from "./dues";
import type { Dues, DuesPayer } from "./dues";
import { CORRECTION_TYPES, usageTotal } from "./usage";
import type { Usage, UsageLine } from "./usage";
import { EVERY_UNIT } from "./units";
import type { MembershipWorld } from "./world";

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
  /** Marked as gone while the enrolment still runs: left out until the user says otherwise. */
  readonly isLeft: boolean;
  /** Dues of a group's service while the person is in no group: chosen still, and said. */
  readonly isGroupless: boolean;
  /** The month's dues by its days; 0 where only the month before is settled. */
  readonly amount: number;
  readonly usedDays: number;
  readonly periodDays: number;
  readonly frozenDays: number;
  /** What the month before asked for, where both are whole months; null: nothing to compare. */
  readonly before: number | null;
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
  /** Began in the middle of the month, agreed that it is not asked for. */
  readonly skipped: readonly {
    readonly enrollment: string;
    readonly name: string;
  }[];
  /** Flats whose discount is the whole of their dues: nothing is written for them. */
  readonly exempt: readonly {
    readonly enrollment: string;
    readonly name: string;
    readonly unit: string;
  }[];
  /** Flats somebody holds and no dues are kept of: the month passes them by. */
  readonly unset: readonly string[];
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

/** The services whose dues are written period by period. */
const PERIODIC: ReadonlySet<string> = new Set([
  "monthly",
  "quarterly",
  "yearly",
]);

/** The lines a run wrote: the ones of the enrolment wizard carry the enrolment's number. */
const RUN_LINES = `r.reversal_of IS NULL AND r.reversed_by IS NULL AND r.reference = r.period
  AND r.source_type = '${ENROLLMENT_TYPE}'`;
/**
 * What a run settled of the month before for one it wrote no dues for: frozen the whole month, or
 * charged ahead. What somebody was given as they left is not a run's.
 */
const USAGE_ALONE = `SELECT u.id, u.account_id, u.source_id, u.party_movement_id, u.side, u.amount, u.date,
    strftime('%Y-%m', u.period || '-01', '+1 month') AS month
  FROM billingschedule_accrual u JOIN membership_enrollment e ON e.id = u.source_id
  WHERE u.purpose IN ('attendance_refund', 'attendance_charge') AND u.source_type = '${ENROLLMENT_TYPE}'
    AND u.reversal_of IS NULL AND u.reversed_by IS NULL AND e.status = 'active'
    AND (e.ends_on IS NULL OR e.ends_on >= date(u.period || '-01', '+1 month'))
    AND NOT EXISTS (SELECT 1 FROM billingschedule_accrual r WHERE ${RUN_LINES} AND r.accrual_key LIKE 'dues:%'
      AND r.source_id = u.source_id AND r.date = u.date
      AND r.period = strftime('%Y-%m', u.period || '-01', '+1 month'))`;

/** What a line's payer (`o`) is to its flat (`p.unit`) on a day; one who is both lives there as its owner. */
const roleSql = (day: string): string =>
  `(SELECT w.role FROM asset_ownership w JOIN party_account h ON h.id = w.party_id
    WHERE w.object_id = p.unit AND h.contact_id = o.id AND w.deleted_at IS NULL AND w.from_date <= '${day}'
      AND (w.to_date IS NULL OR w.to_date >= '${day}') ORDER BY w.role LIMIT 1)`;

/** Whether somebody enrolled in a group (`e`) is in none any more by the end of the month (`next`: the day after). */
const grouplessSql = (next: string): string =>
  `(EXISTS (SELECT 1 FROM membership_enrollment e WHERE e.id = p.id AND e.group_id IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM membership_group_member m JOIN membership_group g ON g.id = m.group_id AND g.deleted_at IS NULL
      WHERE m.contact_id = p.contact AND m.deleted_at IS NULL AND m.makeup = 0 AND (m.ends_on IS NULL OR m.ends_on >= '${next}')))`;

const createDuesRuns = (
  { clock, data, program, services: { billingSchedule } }: MembershipWorld,
  {
    accounts,
    dues,
    usage,
  }: {
    readonly accounts: Accounts;
    readonly dues: Dues;
    readonly usage: Usage;
  }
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

  const preview: DuesRuns["preview"] = ({ month, services }) => {
    const first = `${month}-01`;
    const next = addMonths(first, 1);
    const payers = data.db
      .prepare(
        `SELECT p.*, c.name AS person, c.status = 'passive' AS isLeft, o.name AS payer, u.code AS unitCode, ${grouplessSql(next)} AS isGroupless, ${roleSql(clock.today())} AS role FROM (${PAYER_SQL} AND e.status = 'active'
             AND (s.billing_period IN ('monthly', 'quarterly', 'yearly') OR EXISTS (SELECT 1 FROM membership_usage_rule v
               WHERE v.service_id = s.id AND v.unit_amount > 0 AND v.active = 1 AND v.deleted_at IS NULL)) AND e.starts_on < ?1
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
      isLeft: number;
      isGroupless: number;
      payer: string;
      unitCode: string | null;
      role: RunLine["role"];
    })[];
    const frozen = groupedBy(
      data.db
        .prepare(
          `SELECT owner_id AS id, starts_on AS "from", COALESCE(ended_on, ends_on) AS "to" FROM entitlement_freeze
         WHERE owner_type = '${ENROLLMENT_TYPE}' AND status <> 'cancelled' AND deleted_at IS NULL`
        )
        .all() as (Days & { id: string })[],
      ({ id }) => id
    );
    const writtenIn = (period: string): ReadonlyMap<string, number> =>
      new Map(
        (
          data.db
            .prepare(
              `SELECT accrual_key AS key, amount FROM billingschedule_accrual WHERE period = ? AND accrual_key LIKE 'dues:%'
                 AND reversal_of IS NULL AND reversed_by IS NULL AND deleted_at IS NULL`
            )
            .all(period) as { key: string; amount: number }[]
        ).map(({ key, amount }) => [key, amount])
      );
    const written = writtenIn(month);
    const before = addMonths(first, -1).slice(0, 7);
    const lastMonth = writtenIn(before);
    const wholeBefore = (payer: DuesPayer): number | null => {
      const line = dues.lineOf(payer, before, frozen.get(payer.id) ?? []);
      return line === null || line.usedDays < line.periodDays
        ? null
        : (lastMonth.get(duesKey(payer.id, line.key)) ?? null);
    };
    const attended = usage.read({ month: before });
    const hasGroups = program.isModuleOn("program");
    const lines: RunLine[] = [];
    const idle: { enrollment: string; name: string }[] = [];
    const exempt: { enrollment: string; name: string; unit: string }[] = [];
    const skipped: { enrollment: string; name: string }[] = [];
    let charged = 0;
    for (const payer of payers) {
      // One who pays by a plan has no dues of the month: only their days are settled.
      const line = PERIODIC.has(payer.billing)
        ? dues.lineOf(payer, month, frozen.get(payer.id) ?? [])
        : null;
      const isWritten =
        line !== null && written.has(duesKey(payer.id, line.key));
      const isIdle = line !== null && !isWritten && line.usedDays === 0;
      if (
        line === null &&
        payer.first === "none" &&
        payer.startsOn.slice(0, 7) === month
      )
        skipped.push({ enrollment: payer.id, name: payer.person });
      if (isWritten) charged += 1;
      if (isIdle) idle.push({ enrollment: payer.id, name: payer.person });
      if (
        payer.unitCode !== null &&
        payer.amount === 0 &&
        line !== null &&
        !isWritten &&
        !isIdle
      )
        exempt.push({
          enrollment: payer.id,
          name: payer.person,
          unit: payer.unitCode,
        });
      const amount = line === null || isWritten || isIdle ? 0 : line.amount;
      // The month before is settled for everybody, whether or not this month asks for dues.
      const settled = usage.within(
        payer.id,
        before,
        attended.get(payer.id) ?? [],
        { coming: amount }
      );
      if (amount === 0 && settled.length === 0) continue;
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
        isLeft: payer.isLeft === 1,
        isGroupless: hasGroups && payer.isGroupless === 1,
        amount,
        usedDays: line?.usedDays ?? 0,
        periodDays: line?.periodDays ?? 0,
        frozenDays: line?.frozenDays ?? 0,
        before: amount === 0 ? null : wholeBefore(payer),
        usage: settled,
        total: amount + usageTotal(settled),
      });
    }
    const unset = program.isModuleOn("program")
      ? []
      : (
          data.db
            .prepare(
              `SELECT f.code FROM (${EVERY_UNIT}) f WHERE EXISTS (SELECT 1 FROM asset_ownership w WHERE w.object_id = f.id
                 AND w.role IN ('owner', 'tenant') AND w.deleted_at IS NULL AND w.from_date < ?1 AND (w.to_date IS NULL OR w.to_date >= ?2))
               AND NOT EXISTS (SELECT 1 FROM membership_enrollment e WHERE e.unit_object_id = f.id AND e.status = 'active'
                 AND e.deleted_at IS NULL AND (e.ends_on IS NULL OR e.ends_on >= ?2))`
            )
            .all(next, first) as { code: string }[]
        ).map(({ code }) => code);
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
      skipped,
      exempt,
      unset,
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
      for (const { enrollment, account, amount, usage: settled } of lines) {
        if (amount > 0) {
          const payer = dues.payer(enrollment);
          const line = dues.lineOf(payer, month, dues.frozen(enrollment));
          dues.charge(payer, line as NonNullable<typeof line>, {
            month,
            on,
            // Nobody is late for days before they came.
            dueOn: dueOn < payer.startsOn ? payer.startsOn : dueOn,
          });
        }
        usage.write({
          enrollment,
          account,
          month: before,
          lines: settled,
          on,
          dueOn,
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
          `SELECT l.month, l.date AS "on", COUNT(DISTINCT l.source_id) AS count,
             SUM(CASE l.side WHEN 'debit' THEN l.amount ELSE -l.amount END) AS total,
             SUM(CASE l.side WHEN 'debit' THEN COALESCE(i.open_amount, 0) ELSE 0 END) AS open
           FROM (SELECT r.period AS month, r.date, r.source_id, r.side, r.amount, r.party_movement_id
                 FROM billingschedule_accrual r WHERE ${RUN_LINES} AND r.accrual_key LIKE 'dues:%'
                 UNION ALL SELECT a.month, a.date, a.source_id, a.side, a.amount, a.party_movement_id
                 FROM (${USAGE_ALONE}) a) l
             LEFT JOIN party_open_item i ON i.movement_id = l.party_movement_id
           GROUP BY l.month, l.date ORDER BY l.month DESC, l.date DESC`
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
      const alone = data.db
        .prepare(
          `SELECT a.id, a.account_id AS account, a.source_id AS enrollment, a.side, a.amount FROM (${USAGE_ALONE}) a
           WHERE a.month = ? AND a.date = ? ORDER BY a.id`
        )
        .all(month, on) as {
        id: AccrualId;
        account: string;
        enrollment: string;
        side: "credit" | "debit";
        amount: number;
      }[];
      if (rows.length + alone.length === 0)
        throw membershipError("NOT_FOUND", "Bu ayın aidatı yazılmamış.");
      const settled = data.db.prepare(
        `SELECT id FROM billingschedule_accrual WHERE purpose IN ('attendance_refund', 'attendance_charge')
           AND source_type = '${ENROLLMENT_TYPE}' AND source_id = ? AND period = ? AND date = ?
           AND reversal_of IS NULL AND reversed_by IS NULL`
      );
      // A line taken back takes with it what was corrected of it after somebody left.
      const corrections = data.db.prepare(
        `SELECT id FROM billingschedule_accrual WHERE source_type IN ('${CORRECTION_TYPES.refund}', '${CORRECTION_TYPES.charge}')
           AND source_id = ? AND period = ? AND reversal_of IS NULL AND reversed_by IS NULL`
      );
      const today = clock.today();
      const before = addMonths(`${month}-01`, -1).slice(0, 7);
      let kept = 0;
      for (const { id, enrollment } of rows) {
        // What the attendance took off goes first: it may have closed a part of the dues.
        const written = settled.all(enrollment, before, on) as {
          id: AccrualId;
        }[];
        const extras =
          written.length === 0
            ? []
            : [
                ...written,
                ...(corrections.all(enrollment, before) as { id: AccrualId }[]),
              ];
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
          billingSchedule.reverseAccrual(extra.id, reason, today);
        billingSchedule.reverseAccrual(id, reason, today);
      }
      const paid = new Set<string>();
      for (const { id, enrollment, side, amount } of alone) {
        const isPaid =
          side === "debit" &&
          (billingSchedule.getAccrual(id).openAmount as number) !== amount;
        if (isPaid) paid.add(enrollment);
        else {
          billingSchedule.reverseAccrual(id, reason, today);
          usage.takeBack(enrollment, { month: before }, reason);
        }
      }
      const every = [...rows, ...alone];
      for (const account of new Set(every.map((row) => row.account)))
        accounts.settle(account);
      const people = new Set(every.map(({ enrollment }) => enrollment)).size;
      kept += paid.size;
      return { reversed: people - kept, kept };
    },
  };
};

export type { DuesRuns, PostedRun, RunLine, RunPreview };
export { createDuesRuns };

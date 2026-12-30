import type {
  CommissionPeriods,
  PeriodDays,
  RuleReader,
  WorkFact,
} from "@handijitcom/domain-commission";
import { commissionPeriods } from "@handijitcom/domain-commission/sqlite";
import { EARNING_TEXTS } from "@handijitcom/engine-membership-courses-and-dues";

import { ENROLLMENT_TYPE } from "./dues";
import { GROUP_TYPE, SESSION_TYPE } from "./roster";
import { groupedBy } from "./every";
import type { Accepted } from "./input";
import type { Lesson, Rosters } from "./roster";
import type { Till } from "./till";
import type { MembershipWorld } from "./world";

/** The marks (`a`) of those who sat in the lesson. */
const CAME = "a.deleted_at IS NULL AND a.status IN ('present', 'late')";
/** Who sat in the lessons of a period whose attendance is closed (`?1` to `?2`). */
const SAT = `FROM scheduling_session s CROSS JOIN scheduling_attendance a ON a.session_id = s.id AND ${CAME}
  WHERE s.deleted_at IS NULL AND s.status <> 'cancelled' AND s.attendance_closed_at IS NOT NULL
    AND s.starts_at >= ?1 AND s.starts_at < date(?2, '+1 day')`;
/** The months a fee is for, by how often it is written. */
const MONTHS: Readonly<Record<string, number>> = {
  monthly: 1,
  quarterly: 3,
  yearly: 12,
};

type Held = {
  readonly id: string;
  readonly staff: string;
  readonly date: string;
  readonly minutes: number;
  /** Null: one person's own lesson. */
  readonly group: string | null;
  readonly skill: string | null;
  /** How many came. */
  readonly came: number;
};
/** An enrolment one who came may sit in a group's lessons by, and what it pays. */
type Seat = {
  readonly contact: string;
  readonly group: string | null;
  readonly enrollment: string;
  /** Whether it is for the group itself, or for the group's service. */
  readonly isGroups: number;
  readonly isService: number;
  /** Whether it is good for any group: it has rights and names none. */
  readonly isLoose: number;
  readonly net: number;
  readonly startsOn: string;
  readonly endsOn: string | null;
  readonly period: string;
  readonly bought: number | null;
  readonly minutes: number | null;
};
type Days = { readonly startsOn: string; readonly endsOn: string | null };
const isOn = ({ startsOn, endsOn }: Days, day: string): boolean =>
  startsOn <= day && (endsOn === null || endsOn >= day);

/**
 * Hakediş (`commission`, rule 11): every lesson whose attendance is closed is paid to its teacher
 * by the rule that fits it; an approved month never changes and its pay goes out of the till.
 */
const createCommission = (
  world: MembershipWorld,
  { rosters, till }: { readonly rosters: Rosters; readonly till: Till }
): CommissionPeriods => {
  const { clock, data, services } = world;
  const { commissions, treasury } = services;

  const heldIn = ({ startsOn, endsOn }: PeriodDays): readonly Held[] =>
    data.db
      .prepare(
        `SELECT s.id, substr(s.starts_at, 1, 10) AS date, s.duration_min AS minutes, g.id AS "group", g.scope_value AS skill,
           (SELECT COUNT(*) FROM scheduling_attendance a WHERE a.session_id = s.id AND ${CAME}) AS came,
           (SELECT r.subject_id FROM json_each(s.resources) j JOIN scheduling_resource r
              ON r.id = json_extract(j.value, '$.resourceId') WHERE r.kind = 'instructor' LIMIT 1) AS staff
         FROM scheduling_session s LEFT JOIN membership_group g ON g.id = s.group_id
         WHERE s.deleted_at IS NULL AND s.status <> 'cancelled' AND s.attendance_closed_at IS NOT NULL
           AND s.starts_at >= ?1 AND s.starts_at < date(?2, '+1 day') AND staff IS NOT NULL
         ORDER BY s.starts_at, s.id`
      )
      .all(startsOn, endsOn) as Held[];

  /**
   * What the people of a lesson pay for it. A month is a thousand lessons of twenty: who came, by
   * which enrolments they may have and each group's lessons are read once for all of them.
   */
  const feesOfMonth = ({
    startsOn: first,
    endsOn: last,
  }: PeriodDays): ((lesson: Held) => number) => {
    const all = (sql: string): readonly unknown[] =>
      data.db.prepare(sql).all(first, last);
    const came = groupedBy(
      all(
        `SELECT s.id, a.contact_id AS contact ${SAT} ORDER BY a.contact_id`
      ) as readonly {
        id: string;
        contact: string;
      }[],
      ({ id }) => id
    );
    const linked = groupedBy(
      all(`SELECT m.enrollment_id || m.group_id AS seat, m.starts_on AS startsOn, m.ends_on AS endsOn
           FROM membership_group_member m
           WHERE m.group_id IN (SELECT s.group_id FROM scheduling_session s WHERE s.starts_at >= ?1 AND s.starts_at < date(?2, '+1 day') AND s.deleted_at IS NULL)
             AND m.enrollment_id IS NOT NULL AND m.deleted_at IS NULL AND m.makeup = 0
             AND m.starts_on <= ?2 AND (m.ends_on IS NULL OR m.ends_on >= ?1)`) as readonly (Days & {
        seat: string;
      })[],
      ({ seat }) => seat
    );
    const seats = groupedBy(
      all(`WITH came AS (SELECT DISTINCT a.contact_id AS contact, s.group_id AS "group" ${SAT})
           SELECT h.contact, h."group", e.id AS enrollment, h."group" IS NOT NULL AND e.group_id IS h."group" AS isGroups,
             e.service_id IS g.service_id AS isService,
             e.group_id IS NULL AND e.entitlement_package_id IS NOT NULL AS isLoose,
             e.net_amount AS net, e.starts_on AS startsOn, e.ends_on AS endsOn, v.billing_period AS period,
             (SELECT SUM(m.units) FROM entitlement_movement m JOIN entitlement_package p ON p.id = m.package_id
                WHERE p.owner_type = '${ENROLLMENT_TYPE}' AND p.owner_id = e.id AND p.unit = 'session' AND m.kind = 'grant'
                  AND p.deleted_at IS NULL AND m.reversed_by IS NULL AND m.reverses_id IS NULL) AS bought,
             (SELECT SUM(m.units) FROM entitlement_movement m JOIN entitlement_package p ON p.id = m.package_id
                WHERE p.owner_type = '${ENROLLMENT_TYPE}' AND p.owner_id = e.id AND p.unit = 'minute' AND m.kind = 'grant'
                  AND p.deleted_at IS NULL AND m.reversed_by IS NULL AND m.reverses_id IS NULL) AS minutes
           FROM came h LEFT JOIN membership_group g ON g.id = h."group"
             CROSS JOIN membership_enrollment e ON e.contact_id = h.contact AND e.status = 'active' AND e.deleted_at IS NULL
             JOIN membership_service v ON v.id = e.service_id
           WHERE e.starts_on <= ?2 AND (e.ends_on IS NULL OR e.ends_on >= ?1)
           ORDER BY e.starts_on, e.id`) as readonly Seat[],
      ({ contact, group }) => contact + (group ?? "")
    );
    /** The enrolment a lesson is of, chosen as its list chooses it (`Rosters.of`). */
    const seatOf = (
      contact: string,
      { date, group }: Held
    ): Seat | undefined => {
      const rankOf = (seat: Seat): number => {
        const isLinked = (
          linked.get(seat.enrollment + (group ?? "")) ?? []
        ).some((days) => isOn(days, date));
        return !isOn(seat, date) ||
          !(isLinked || seat.isGroups || seat.isService || seat.isLoose)
          ? -1
          : seat.isGroups * 4 + Number(isLinked) * 2 + seat.isService;
      };
      const ranked = (seats.get(contact + (group ?? "")) ?? [])
        .map((seat) => ({ seat, rank: rankOf(seat) }))
        .filter(({ rank }) => rank >= 0);
      const best = Math.max(...ranked.map(({ rank }) => rank));
      return ranked.find(({ rank }) => rank === best)?.seat;
    };
    const held = data.db.prepare(
      `SELECT COUNT(*) AS count FROM scheduling_session WHERE group_type = '${GROUP_TYPE}' AND group_id = ?
         AND deleted_at IS NULL AND status <> 'cancelled' AND starts_at >= ? AND starts_at < date(?, '+1 day')`
    );
    const counts = new Map<string, number>();
    /** A group's lessons that were not called off, between two days. */
    const lessonsOf = (group: string, from: string, to: string): number => {
      const key = [group, from, to].join(" ");
      const count =
        counts.get(key) ??
        (held.get(group, from, to) as { count: number }).count;
      counts.set(key, count);
      return count;
    };
    /**
     * What an enrolment pays for one lesson: its fee over the lessons it bought, a month's fee over
     * the month's lessons, or a term's over the group's lessons of its days.
     */
    const priceOf = (
      { bought, endsOn, minutes, net, period, startsOn }: Seat,
      { date, group, minutes: length }: Held
    ): number => {
      if (bought !== null) return net / bought;
      // One's own lesson is taken from rights alone: of lessons, or of minutes.
      if (group === null)
        return minutes === null ? 0 : (net * length) / minutes;
      const months = MONTHS[period];
      if (months === undefined && endsOn !== null)
        return net / lessonsOf(group, startsOn, endsOn);
      const month = date.slice(0, 7);
      return (
        net / (months ?? 1) / lessonsOf(group, `${month}-01`, `${month}-31`)
      );
    };
    return (lesson) =>
      Math.round(
        (came.get(lesson.id) ?? []).reduce((sum, { contact }) => {
          const seat = seatOf(contact, lesson);
          return seat === undefined ? sum : sum + priceOf(seat, lesson);
        }, 0)
      );
  };

  const factsOf = (
    days: PeriodDays,
    rules: RuleReader
  ): readonly WorkFact[] => {
    // Read when a rule asks for it: only a part of the fee does.
    let fees: ReturnType<typeof feesOfMonth> | undefined;
    const feeOf = (lesson: Held): number => {
      fees ??= feesOfMonth(days);
      return fees(lesson);
    };
    return heldIn(days).map((lesson) => {
      const fact: WorkFact = {
        staffId: lesson.staff,
        date: lesson.date,
        sourceType: SESSION_TYPE,
        sourceId: lesson.id,
        jobType: SESSION_TYPE,
        jobId: lesson.id,
        sessions: 1,
        minutes: lesson.minutes,
        participants: lesson.came,
        attributes: {
          ...(lesson.group === null ? {} : { group: lesson.group }),
          ...(lesson.skill === null ? {} : { skill: lesson.skill }),
        },
      };
      return rules.ruleOf(fact)?.method === "percent"
        ? { ...fact, amount: feeOf(lesson) }
        : fact;
    });
  };

  return commissionPeriods({ ...data, now: clock.now }, commissions, {
    texts: EARNING_TEXTS,
    facts: (days, rules) => ({ facts: factsOf(days, rules) }),
    sourceOf: ({ jobId }) => {
      // Every line is of a closed lesson, and a closed lesson is never removed.
      const { id, name, startsAt } = rosters.lesson(jobId as string) as Lesson;
      return {
        reference: `${name} · ${startsAt.slice(8, 10)}.${startsAt.slice(5, 7)} ${startsAt.slice(11, 16)}`,
        recordId: id,
      };
    },
    money: {
      post: ({
        amount,
        category,
        date,
        description,
        method,
        partyName,
        accept = [],
      }) =>
        till.spend({
          account: treasury.accountFor({
            method: method === "cash" ? "cash" : "wire_transfer",
          }).id,
          category: till.expenseOf(category),
          amount,
          date,
          partyName,
          description,
          accept: accept as readonly Accepted[],
        }).id,
    },
  });
};

export { createCommission };

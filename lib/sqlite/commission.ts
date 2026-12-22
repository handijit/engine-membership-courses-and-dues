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
import type { Lesson, Rosters } from "./roster";
import type { Till } from "./till";
import type { MembershipWorld } from "./world";

/** The states of one who sat in the lesson. */
const CAME: ReadonlySet<string | null> = new Set(["present", "late"]);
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
  readonly group: string;
  readonly skill: string | null;
};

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
           (SELECT r.subject_id FROM json_each(s.resources) j JOIN scheduling_resource r
              ON r.id = json_extract(j.value, '$.resourceId') WHERE r.kind = 'instructor' LIMIT 1) AS staff
         FROM scheduling_session s JOIN membership_group g ON g.id = s.group_id
         WHERE s.deleted_at IS NULL AND s.status <> 'cancelled' AND s.attendance_closed_at IS NOT NULL
           AND s.starts_at >= ?1 AND s.starts_at < date(?2, '+1 day') AND staff IS NOT NULL
         ORDER BY s.starts_at, s.id`
      )
      .all(startsOn, endsOn) as Held[];

  /** A group's lessons that were not called off, between two days. */
  const lessonsOf = (group: string, from: string, to: string): number =>
    (
      data.db
        .prepare(
          `SELECT COUNT(*) AS count FROM scheduling_session WHERE group_type = '${GROUP_TYPE}' AND group_id = ?
             AND deleted_at IS NULL AND status <> 'cancelled' AND starts_at >= ? AND starts_at < date(?, '+1 day')`
        )
        .get(group, from, to) as { count: number }
    ).count;

  /**
   * What an enrolment pays for one lesson: its fee over the lessons it bought, a month's fee over
   * the month's lessons, or a term's over the group's lessons of its days.
   */
  const priceOf = (enrollment: string, { date, group }: Held): number => {
    const paid = data.db
      .prepare(
        `SELECT e.net_amount AS net, e.starts_on AS startsOn, e.ends_on AS endsOn, s.billing_period AS period,
           (SELECT SUM(m.units) FROM entitlement_movement m JOIN entitlement_package p ON p.id = m.package_id
              WHERE p.owner_type = '${ENROLLMENT_TYPE}' AND p.owner_id = e.id AND p.unit = 'session' AND m.kind = 'grant'
                AND p.deleted_at IS NULL AND m.reversed_by IS NULL AND m.reverses_id IS NULL) AS bought
         FROM membership_enrollment e JOIN membership_service s ON s.id = e.service_id WHERE e.id = ?`
      )
      .get(enrollment) as {
      net: number;
      startsOn: string;
      endsOn: string | null;
      period: string;
      bought: number | null;
    };
    if (paid.bought !== null) return paid.net / paid.bought;
    const months = MONTHS[paid.period];
    if (months === undefined && paid.endsOn !== null)
      return paid.net / lessonsOf(group, paid.startsOn, paid.endsOn);
    const month = date.slice(0, 7);
    return (
      paid.net / (months ?? 1) / lessonsOf(group, `${month}-01`, `${month}-31`)
    );
  };

  const factOf = (lesson: Held, rules: RuleReader): WorkFact => {
    const roster = rosters
      .of(rosters.lesson(lesson.id) as never)
      .filter(({ status }) => CAME.has(status));
    const fact: WorkFact = {
      staffId: lesson.staff,
      date: lesson.date,
      sourceType: SESSION_TYPE,
      sourceId: lesson.id,
      jobType: SESSION_TYPE,
      jobId: lesson.id,
      sessions: 1,
      minutes: lesson.minutes,
      participants: roster.length,
      attributes: {
        group: lesson.group,
        ...(lesson.skill === null ? {} : { skill: lesson.skill }),
      },
    };
    return rules.ruleOf(fact)?.method !== "percent"
      ? fact
      : {
          ...fact,
          amount: Math.round(
            roster.reduce(
              (sum, { enrollment }) =>
                sum + (enrollment === null ? 0 : priceOf(enrollment, lesson)),
              0
            )
          ),
        };
  };

  return commissionPeriods({ ...data, now: clock.now }, commissions, {
    texts: EARNING_TEXTS,
    facts: (days, rules) => ({
      facts: heldIn(days).map((lesson) => factOf(lesson, rules)),
    }),
    sourceOf: ({ jobId }) => {
      // Every line is of a closed lesson, and a closed lesson is never removed.
      const { id, name, startsAt } = rosters.lesson(jobId as string) as Lesson;
      return {
        reference: `${name} · ${startsAt.slice(8, 10)}.${startsAt.slice(5, 7)} ${startsAt.slice(11, 16)}`,
        recordId: id,
      };
    },
    money: {
      post: ({ amount, category, date, description, method, partyName }) =>
        till.spend({
          account: treasury.accountFor({
            method: method === "cash" ? "cash" : "wire_transfer",
          }).id,
          category: till.expenseOf(category),
          amount,
          date,
          partyName,
          description,
        }).id,
    },
  });
};

export { createCommission };

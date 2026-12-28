import type { AttendanceState } from "@handijitcom/engine-membership-courses-and-dues";

import { ENROLLMENT_TYPE } from "./dues";
import { frozenSql, remainingSql } from "./enrollment";
import { phaseSql, wallOf } from "./lesson-phase";
import type { LessonPhase } from "./lesson-phase";
import { openForSql } from "./whose";
import type { MembershipWorld } from "./world";

const GROUP_TYPE = "membership.group";
const SESSION_TYPE = "scheduling.session";

/** A person in a lesson's list. */
type RosterRow = {
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
  /** Null: not marked yet. */
  readonly status: AttendanceState | null;
  readonly isMakeup: boolean;
  readonly note: string | null;
  /** The enrolment the lesson is taken from. */
  readonly enrollment: string | null;
  /** The rights left; null when the enrolment gives none. */
  readonly remaining: number | null;
  readonly isFrozen: boolean;
  /** Whether the lesson took a right. */
  readonly isUsed: boolean;
  /** The mark takes a right and there was none left. */
  readonly isShort: boolean;
  /** Their own debt whose day has come: neither a brother's nor next month's instalment. */
  readonly owed: number;
};

/** A lesson as its row is stored. */
type Lesson = {
  readonly id: string;
  readonly version: number;
  readonly group: string | null;
  readonly series: string | null;
  readonly name: string;
  readonly startsAt: string;
  readonly duration: number;
  readonly status: string;
  readonly closedAt: string | null;
  readonly phase: LessonPhase;
};

type Rosters = {
  readonly lesson: (session: string) => Lesson | null;
  /** The people of a lesson: its group's of that day and those who come to this one only. */
  readonly of: (lesson: Lesson, contact?: string) => readonly RosterRow[];
  /** The lesson a person comes in for: one of theirs that starts soon or goes on, not marked yet. */
  readonly comingTo: (
    contact: string,
    at: { readonly date: string; readonly time: string }
  ) => Lesson | null;
};

/** How long before its hour a lesson's people may come in for it. */
const EARLY_MINUTES = 30;

/** The minutes of a clock time from midnight. */
const minutesOf = (time: string): number =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Statuses of one who is not coming: they hold no place in the list to be marked. */
const GONE = "'cancelled_on_time', 'offer_expired', 'waiting', 'offered'";

const createRosters = ({
  clock,
  data,
}: Pick<MembershipWorld, "clock" | "data">): Rosters => {
  const rosters: Omit<Rosters, "comingTo"> = {
    lesson: (session) =>
      (data.db
        .prepare(
          `SELECT s.id, s.version, CASE WHEN s.group_type = '${GROUP_TYPE}' THEN s.group_id END AS "group", s.series_id AS series,
           COALESCE(s.title, s.group_name, 'Ders') AS name, s.starts_at AS startsAt,
           s.duration_min AS duration, s.status, s.attendance_closed_at AS closedAt,
           ${phaseSql(wallOf(clock.now()))} AS phase
         FROM scheduling_session s WHERE s.id = ? AND s.deleted_at IS NULL`
        )
        .get(session) as Lesson | undefined) ?? null,
    of: ({ id, group, startsAt }, contact) => {
      const day = startsAt.slice(0, 10);
      // The enrolment of a lesson: the one that is for its group or came to it, else for its service, else one with rights.
      return (
        data.db
          .prepare(
            `WITH people AS (
             SELECT m.contact_id AS contact FROM membership_group_member m
               WHERE m.group_id = ?2 AND m.deleted_at IS NULL AND m.makeup = 0 AND m.starts_on <= ?3
                 AND (m.ends_on IS NULL OR m.ends_on >= ?3)
             UNION SELECT a.contact_id FROM scheduling_attendance a WHERE a.session_id = ?1 AND a.deleted_at IS NULL
           ), linked AS (
             SELECT DISTINCT m.enrollment_id AS id FROM membership_group_member m
               WHERE m.group_id = ?2 AND m.deleted_at IS NULL AND m.makeup = 0 AND m.starts_on <= ?3
                 AND (m.ends_on IS NULL OR m.ends_on >= ?3) AND m.enrollment_id IS NOT NULL
           ), chosen AS (
             SELECT p.contact, (SELECT e.id FROM membership_enrollment e
                 LEFT JOIN linked l ON l.id = e.id
                 LEFT JOIN membership_group g ON g.id = ?2
               WHERE e.contact_id = p.contact AND e.status = 'active' AND e.deleted_at IS NULL
                 AND e.starts_on <= ?3 AND (e.ends_on IS NULL OR e.ends_on >= ?3)
                 AND (e.group_id = ?2 OR l.id IS NOT NULL OR e.service_id = g.service_id OR (e.group_id IS NULL AND e.entitlement_package_id IS NOT NULL))
               ORDER BY e.group_id IS NOT ?2, l.id IS NULL, e.service_id IS NOT g.service_id, e.starts_on, e.id LIMIT 1) AS id
             FROM people p WHERE ?4 IS NULL OR p.contact = ?4)
           SELECT c.id AS contact, c.name, NULLIF(c.phone_e164, '') AS phone, a.status,
             COALESCE(a.makeup, 0) AS isMakeup, a.note, t.id AS enrollment, ${remainingSql(day)} AS remaining,
             ${frozenSql(day)} AS isFrozen,
             EXISTS (SELECT 1 FROM entitlement_movement v JOIN entitlement_package k ON k.id = v.package_id
               JOIN membership_enrollment n ON n.id = k.owner_id
               WHERE v.source_type = '${SESSION_TYPE}' AND v.source_id = ?1 AND v.kind = 'consume'
                 AND v.reversed_by IS NULL AND v.reverses_id IS NULL AND k.owner_type = '${ENROLLMENT_TYPE}'
                 AND n.contact_id = c.id) AS isUsed,
             (SELECT unit FROM entitlement_package u WHERE u.owner_type = '${ENROLLMENT_TYPE}' AND u.owner_id = t.id
               AND u.deleted_at IS NULL LIMIT 1) AS unit,
             ${openForSql("SELECT t.account_id", "c.id", "?3")} AS owed
           FROM chosen h JOIN party_contact c ON c.id = h.contact
             LEFT JOIN membership_enrollment t ON t.id = h.id
             LEFT JOIN scheduling_attendance a ON a.session_id = ?1 AND a.contact_id = h.contact AND a.deleted_at IS NULL
           WHERE a.status IS NULL OR a.status NOT IN (${GONE}) OR ?4 IS NOT NULL
           ORDER BY c.name_sort, c.id`
          )
          .all(id, group, day, contact ?? null) as (Omit<
          RosterRow,
          "isMakeup" | "isFrozen" | "isUsed" | "isShort"
        > & {
          isMakeup: number;
          isFrozen: number;
          isUsed: number;
          unit: string | null;
        })[]
      ).map(({ unit, isMakeup, isFrozen, isUsed, ...row }) => ({
        ...row,
        isMakeup: isMakeup === 1,
        isFrozen: isFrozen === 1,
        isUsed: isUsed === 1,
        isShort:
          isUsed === 0 &&
          isMakeup === 0 &&
          (unit === "session" || unit === "minute") &&
          ["present", "late", "absent", "cancelled_late"].includes(
            row.status ?? ""
          ),
      }));
    },
  };
  return {
    ...rosters,
    comingTo: (contact, { date, time }) => {
      const now = minutesOf(time);
      const lessons = data.db
        .prepare(
          `SELECT id FROM scheduling_session WHERE starts_at BETWEEN ?1 || 'T00:00' AND ?1 || 'T23:59'
             AND status <> 'cancelled' AND deleted_at IS NULL ORDER BY starts_at, id`
        )
        .all(date) as { id: string }[];
      for (const { id } of lessons) {
        const lesson = rosters.lesson(id) as Lesson;
        const start = minutesOf(lesson.startsAt.slice(11));
        if (
          lesson.closedAt !== null ||
          now < start - EARLY_MINUTES ||
          now >= start + lesson.duration
        )
          continue;
        const [row] = rosters.of(lesson, contact);
        if (
          row !== undefined &&
          !row.isFrozen &&
          (row.status ?? "enrolled") === "enrolled"
        )
          return lesson;
      }
      return null;
    },
  };
};

export type { Lesson, RosterRow, Rosters };
export { createRosters, GROUP_TYPE, minutesOf, SESSION_TYPE };

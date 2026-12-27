import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";
import type { AttendanceState } from "@handijitcom/engine-membership-courses-and-dues";
import { foldTurkish } from "@handijitcom/tr";

import type { AttendanceSessions, LessonLine } from "./lesson-line";
import { ENDS_AT, phaseSql, wallOf } from "./lesson-phase";
import { GROUP_TYPE } from "./roster";
import type { RosterRow, Rosters } from "./roster";
import type { MembershipWorld } from "./world";

/** A person's lesson as their page lists it. */
type HistoryRow = {
  readonly id: string;
  readonly session: string;
  readonly lesson: string;
  readonly startsAt: string;
  readonly status: AttendanceState;
  readonly isMakeup: boolean;
  readonly note: string | null;
};

/** A group's list over some lessons: the paper sheet and its way back in. */
type Sheet = {
  readonly group: string;
  readonly name: string;
  readonly sessions: readonly {
    readonly id: string;
    readonly startsAt: string;
    readonly isClosed: boolean;
  }[];
  readonly people: readonly {
    readonly contact: string;
    readonly name: string;
    /** By lesson: absent where the person is not in that day's list. */
    readonly marks: Readonly<Record<string, RosterRow["status"]>>;
  }[];
};

type AttendanceBook = {
  readonly sessions: AttendanceSessions;
  readonly history: (query: {
    readonly contact: string;
    readonly offset: number;
    readonly limit: number;
  }) => { readonly rows: readonly HistoryRow[]; readonly total: number };
  readonly sheet: (query: {
    readonly group: string;
    readonly from: string;
    readonly to: string;
  }) => Sheet;
};

/** The most lessons one sheet has: a month of every working day. */
const SHEET_LESSONS = 31;

const createAttendanceBook = (
  { clock, data, program }: MembershipWorld,
  rosters: Rosters
): AttendanceBook => ({
  sessions: ({ view, search, offset, limit }) => {
    const today = clock.today();
    const wall = wallOf(clock.now());
    const words = foldTurkish(search)
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => `%${word}%`);
    const where = [
      "s.deleted_at IS NULL AND s.status <> 'cancelled'",
      view === "today"
        ? `s.starts_at >= '${today}' AND s.starts_at < '${today}~'`
        : view === "unclosed"
          ? `s.status = 'planned' AND s.starts_at < '${today}~' AND ${ENDS_AT} <= '${wall}'`
          : `s.starts_at < '${today}~'`,
      ...words.map(() => "s.search LIKE ?"),
    ].join(" AND ");
    const order = view === "all" ? "DESC" : "ASC";
    return {
      total: (
        data.db
          .prepare(
            `SELECT COUNT(*) AS n FROM scheduling_session s WHERE ${where}`
          )
          .get(...words) as { n: number }
      ).n,
      rows: (
        data.db
          .prepare(
            `SELECT s.id, COALESCE(s.title, s.group_name, 'Ders') AS name, s.starts_at AS startsAt,
               s.duration_min AS duration, s.attendance_closed_at IS NOT NULL AS isClosed,
               ${phaseSql(wall)} AS phase,
               (SELECT COUNT(*) FROM scheduling_attendance a WHERE a.session_id = s.id AND a.deleted_at IS NULL
                 AND a.status IN ('present', 'late')) AS came,
               (SELECT COUNT(*) FROM scheduling_attendance a WHERE a.session_id = s.id AND a.deleted_at IS NULL
                 AND a.status IN ('absent', 'excused', 'sick', 'cancelled_late')) AS away
             FROM scheduling_session s WHERE ${where} ORDER BY s.starts_at ${order}, s.id LIMIT ? OFFSET ?`
          )
          .all(...words, limit, offset) as (Omit<LessonLine, "isClosed"> & {
          isClosed: number;
        })[]
      ).map((row) => ({ ...row, isClosed: row.isClosed === 1 })),
    };
  },
  history: ({ contact, offset, limit }) => ({
    total: (
      data.db
        .prepare(
          `SELECT COUNT(*) AS n FROM scheduling_attendance a JOIN scheduling_session s ON s.id = a.session_id
           WHERE a.contact_id = ? AND a.deleted_at IS NULL AND s.deleted_at IS NULL`
        )
        .get(contact) as { n: number }
    ).n,
    rows: (
      data.db
        .prepare(
          `SELECT a.id, s.id AS session, COALESCE(s.title, s.group_name, 'Ders') AS lesson, s.starts_at AS startsAt,
             a.status, a.makeup AS isMakeup, a.note
           FROM scheduling_attendance a JOIN scheduling_session s ON s.id = a.session_id
           WHERE a.contact_id = ? AND a.deleted_at IS NULL AND s.deleted_at IS NULL
           ORDER BY s.starts_at DESC, a.id LIMIT ? OFFSET ?`
        )
        .all(contact, limit, offset) as (Omit<HistoryRow, "isMakeup"> & {
        isMakeup: number;
      })[]
    ).map((row) => ({ ...row, isMakeup: row.isMakeup === 1 })),
  }),
  sheet: ({ group, from, to }) => {
    const named = data.db
      .prepare("SELECT name FROM membership_group WHERE id = ?")
      .get(group) as { name: string } | undefined;
    if (named === undefined)
      throw membershipError(
        "NOT_FOUND",
        `${program.term("group")} bulunamadı.`
      );
    const ids = data.db
      .prepare(
        `SELECT id FROM scheduling_session WHERE group_type = '${GROUP_TYPE}' AND group_id = ? AND status <> 'cancelled'
           AND deleted_at IS NULL AND starts_at >= ? AND starts_at < ? ORDER BY starts_at LIMIT ${SHEET_LESSONS + 1}`
      )
      .all(group, from, `${to}~`) as { id: string }[];
    if (ids.length === 0)
      throw membershipError(
        "INVALID",
        `Bu günlerde ${program.lower("lesson")} yok.`,
        "from"
      );
    if (ids.length > SHEET_LESSONS)
      throw membershipError(
        "INVALID",
        `Bir föye en çok ${SHEET_LESSONS} ${program.lower("lesson")} sığar; daha kısa bir aralık seçin.`,
        "to"
      );
    const people = new Map<
      string,
      { name: string; marks: Record<string, RosterRow["status"]> }
    >();
    const sessions = ids.map(({ id }) => {
      const lesson = rosters.lesson(id) as NonNullable<
        ReturnType<Rosters["lesson"]>
      >;
      for (const { contact, name, status } of rosters.of(lesson)) {
        const row = people.get(contact) ?? { name, marks: {} };
        row.marks[id] = status;
        people.set(contact, row);
      }
      return {
        id,
        startsAt: lesson.startsAt,
        isClosed: lesson.closedAt !== null,
      };
    });
    return {
      group,
      name: named.name,
      sessions,
      people: [...people]
        .map(([contact, row]) => ({ contact, ...row }))
        .sort((a, b) => a.name.localeCompare(b.name, "tr")),
    };
  },
});

export type { AttendanceBook, HistoryRow, Sheet };
export { createAttendanceBook };

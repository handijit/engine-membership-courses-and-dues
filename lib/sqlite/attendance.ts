import { addDays, daysBetween } from "@handijitcom/date";
import { SCHEDULING_RECORD_TYPES } from "@handijitcom/domain-scheduling";
import type { MarkBefore, StatusRule } from "@handijitcom/domain-scheduling";
import {
  ATTENDANCE_MARKS,
  membershipError,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { AttendanceMark } from "@handijitcom/engine-membership-courses-and-dues";

import { ENROLLMENT_TYPE } from "./dues";
import { ownerOf } from "./enrollment";
import { ENDS_AT, wallOf } from "./lesson-phase";
import { SESSION_TYPE } from "./roster";
import type { Lesson, RosterRow, Rosters } from "./roster";
import { CONTACT_TYPE } from "./services";
import type { Usage } from "./usage";
import type { MembershipWorld } from "./world";

/**
 * Where a mark came from: the screen, the printed sheet, the card read at the door, or the closing
 * that wrote whoever was left as come (`file`), which opening the roll again takes back.
 */
type MarkSource = "manual" | "sheet" | "card" | "file";
/** What happens to one who is written in a full lesson. */
type WhenFull = "ask" | "seat" | "line";
type Mark = {
  readonly contact: string;
  readonly status: AttendanceMark;
  readonly note?: string | null;
};

/** The mark an arrival wrote, and what stood there before it. */
type ArrivalMark = {
  readonly session: string;
  readonly version: number;
  readonly previous: MarkBefore | null;
};

type LessonList = {
  readonly lesson: Lesson;
  readonly people: readonly RosterRow[];
  /** Those in line for a place, the first first. */
  readonly inLine: readonly {
    readonly contact: string;
    readonly name: string;
  }[];
};

type Makeup = {
  readonly id: string;
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
  readonly enrollment: string;
  readonly lesson: string;
  readonly startsAt: string;
};

type Attendance = {
  readonly list: (session: string) => LessonList;
  readonly mark: (
    session: string,
    marks: readonly Mark[],
    source: MarkSource
  ) => void;
  /** Marks who comes in for a lesson and answers what `takeBack` needs. */
  readonly arrive: (lesson: Lesson, mark: Mark) => ArrivalMark;
  /**
   * Takes an arrival's mark back with the right it took and the fee it changed. False: the mark was
   * changed, or the roll call closed, since then, and stays as it is.
   */
  readonly takeBack: (contact: string, mark: ArrivalMark) => boolean;
  /** Writes whoever has no mark as come, closes the lesson and answers how many those were. */
  readonly close: (session: string) => number;
  /** Opens a closed roll: whoever the closing wrote as come waits for a mark again. */
  readonly reopen: (session: string) => void;
  /** Whether nobody of a lesson waits for a mark. */
  readonly isComplete: (session: string) => boolean;
  /** Keeps a place in a lesson for one who is not of its group. */
  readonly book: (
    session: string,
    contact: string,
    whenFull: WhenFull
  ) => { readonly status: string };
  /** A person told they will not come: in time it takes no right, late it does (rule 6). */
  readonly sayNo: (
    session: string,
    contact: string
  ) => { readonly status: string };
  readonly makeups: () => readonly Makeup[];
  readonly useMakeup: (makeup: string, session: string) => void;
};

/** The statuses a person who is not coming has. */
const NOT_COMING = ["excused", "sick"];

/** What a makeup right is opened for: one person's mark in one lesson. */
const ATTENDANCE_TYPE = SCHEDULING_RECORD_TYPES.attendance;

const createAttendance = (
  world: MembershipWorld,
  rosters: Rosters,
  usage: Usage
): Attendance => {
  const {
    clock,
    data,
    hooks,
    program,
    settings,
    services: { entitlements, scheduling, tasks },
  } = world;
  const { attendance } = scheduling;

  const need = (session: string): Lesson => {
    const lesson = rosters.lesson(session);
    if (lesson === null)
      throw membershipError(
        "NOT_FOUND",
        `${program.term("lesson")} bulunamadı; silinmiş olabilir.`
      );
    return lesson;
  };
  const rules = (): ReadonlyMap<string, StatusRule> =>
    new Map(scheduling.statusRules.list().map((rule) => [rule.status, rule]));
  const personIn = (lesson: Lesson, contact: string): RosterRow => {
    const [row] = rosters.of(lesson, contact);
    if (row === undefined)
      throw membershipError(
        "NOT_FOUND",
        `Bu kişi bu ${program.lower("lesson.gen")} listesinde değil.`
      );
    return row;
  };

  /** The live use of a person's right by a lesson, whichever enrolment it was taken from. */
  const useOf = (
    session: string,
    contact: string
  ): { readonly id: string; readonly isCancelled: number } | undefined =>
    data.db
      .prepare(
        `SELECT v.operation_id AS id, e.status = 'cancelled' AS isCancelled FROM entitlement_movement v JOIN entitlement_package k ON k.id = v.package_id
             JOIN membership_enrollment e ON e.id = k.owner_id
           WHERE v.source_type = '${SESSION_TYPE}' AND v.source_id = ? AND v.kind = 'consume'
             AND v.reversed_by IS NULL AND v.reverses_id IS NULL AND k.owner_type = '${ENROLLMENT_TYPE}'
             AND e.contact_id = ? LIMIT 1`
      )
      .get(session, contact) as { id: string; isCancelled: number } | undefined;
  const markOf = (session: string, contact: string): string =>
    (
      data.db
        .prepare(
          "SELECT id FROM scheduling_attendance WHERE session_id = ? AND contact_id = ? AND deleted_at IS NULL"
        )
        .get(session, contact) as { id: string }
    ).id;
  const makeupOf = (session: string, contact: string) =>
    data.db
      .prepare(
        `SELECT m.id, m.version, m.status FROM entitlement_makeup m JOIN membership_enrollment e ON e.id = m.owner_id
           JOIN scheduling_attendance a ON a.id = m.source_id
         WHERE m.source_type = '${ATTENDANCE_TYPE}' AND a.session_id = ? AND m.owner_type = '${ENROLLMENT_TYPE}'
           AND e.contact_id = ? AND m.status <> 'cancelled' AND m.deleted_at IS NULL`
      )
      .get(session, contact) as
      { id: string; version: number; status: string } | undefined;

  /** A seat in a lesson; one of its group is not counted against themselves. */
  const seat = (
    session: string,
    contact: string,
    { isMakeup = false, whenFull = "line" as WhenFull } = {}
  ) => {
    hooks.seating.contact = contact;
    try {
      return attendance.enroll(session, contact, {
        ...(isMakeup ? { makeup: true } : {}),
        ...(whenFull === "seat" ? { overCapacity: true } : {}),
      });
    } finally {
      hooks.seating.contact = null;
    }
  };

  /**
   * Rule 6: a mark that takes a right takes one, and a corrected mark gives it back by a reversed
   * row. Where none is left the mark stands and the right is taken when more are bought.
   */
  const settle = (
    lesson: Lesson,
    contact: string,
    row: RosterRow = personIn(lesson, contact)
  ): void => {
    const rule = rules().get(row.status as string);
    const used = useOf(lesson.id, contact);
    const takes = rule?.deducts === true && !row.isMakeup;
    // A cancelled enrolment's rights were settled with its refund: they wait for its reversal.
    if (!takes && used?.isCancelled === 0)
      entitlements.ledger.reverse(used.id as never, {
        reason: "Yoklama düzeltildi",
      });
    if (takes && used === undefined && row.isShort) {
      const amount =
        entitlements.packages.list({
          owner: ownerOf(row.enrollment as string),
        })[0]?.unit === "minute"
          ? lesson.duration
          : 1;
      if ((row.remaining as number) >= amount)
        entitlements.ledger.consume({
          owner: ownerOf(row.enrollment as string),
          amount,
          sourceType: SESSION_TYPE,
          sourceId: lesson.id,
          on: lesson.startsAt.slice(0, 10),
        });
    }
    const makeup = makeupOf(lesson.id, contact);
    const opens =
      rule?.grantsMakeup === true && !row.isMakeup && row.enrollment !== null;
    if (opens && makeup === undefined)
      entitlements.makeups.open({
        owner: ownerOf(row.enrollment as string),
        // The person's own mark: two of one lesson each have a right of their own.
        sourceType: ATTENDANCE_TYPE,
        sourceId: markOf(lesson.id, contact),
        on: clock.today(),
      });
    if (!opens && makeup !== undefined) {
      if (makeup.status === "used")
        throw membershipError(
          "CONFLICT",
          `${row.name}: telafisi verilmiş ${program.lower("lesson")} düzeltilmez; önce telafideki yerini kaldırın.`
        );
      entitlements.makeups.cancel(makeup.id as never, {
        reason: "Yoklama düzeltildi",
        version: makeup.version,
      });
    }
  };

  const markOne = (
    lesson: Lesson,
    { contact, status, note }: Mark,
    source: MarkSource
  ): void => {
    const row = personIn(lesson, contact);
    if (row.isFrozen && !NOT_COMING.includes(status))
      throw membershipError(
        "BLOCKED",
        `${row.name} dondurulmuş; önce dondurmayı bitirin.`
      );
    usage.following(contact, lesson.startsAt.slice(0, 10), () => {
      attendance.mark(lesson.id, contact, status, source, {
        ...(note === undefined ? {} : { note }),
      });
    });
    settle(lesson, contact);
  };
  const markable = (session: string): Lesson => {
    const lesson = need(session);
    if (lesson.status === "cancelled")
      throw membershipError(
        "WRONG_STATUS",
        `İptal edilmiş ${program.lower("lesson.gen")} yoklaması alınmaz.`
      );
    return lesson;
  };
  const seatOf = (session: string, contact: string) =>
    attendance.list(session).find(({ contactId }) => contactId === contact);
  const isOfGroup = ({ group, startsAt }: Lesson, contact: string): boolean =>
    data.db
      .prepare(
        `SELECT 1 FROM membership_group_member WHERE group_id = ?1 AND contact_id = ?2 AND deleted_at IS NULL AND makeup = 0
           AND starts_on <= ?3 AND (ends_on IS NULL OR ends_on >= ?3) LIMIT 1`
      )
      .get(group, contact, startsAt.slice(0, 10)) !== undefined;
  const isAhead = ({ startsAt }: Lesson): boolean =>
    daysBetween(clock.today(), startsAt.slice(0, 10)) > 0;
  const waiting = (lesson: Lesson): readonly RosterRow[] =>
    rosters
      .of(lesson)
      .filter(
        ({ status, isFrozen }) =>
          (status === null || status === "enrolled") && !isFrozen
      );

  /** One who stayed away as often as the setting says is called. */
  const callAbsent = (lesson: Lesson): void => {
    const limit = settings.read("attendance.absence_threshold") as number;
    const missed = [...rules().values()]
      .filter(({ countsAbsence }) => countsAbsence)
      .map(({ status }) => `'${status}'`)
      .join(", ");
    for (const { contact, name, status, enrollment } of rosters.of(lesson)) {
      if (rules().get(status as never)?.countsAbsence !== true) continue;
      const { count } = data.db
        .prepare(
          `SELECT COUNT(*) AS count FROM scheduling_attendance a JOIN scheduling_session s ON s.id = a.session_id
           WHERE a.contact_id = ?1 AND a.deleted_at IS NULL AND s.deleted_at IS NULL AND a.status IN (${missed})
             AND substr(s.starts_at, 1, 10) >= COALESCE((SELECT starts_on FROM membership_enrollment WHERE id = ?2), '0000')`
        )
        .get(contact, enrollment) as { count: number };
      const title = `${name} ${count} kez gelmedi; arayın`;
      const target = { type: CONTACT_TYPE, id: contact };
      // A roll opened and closed again calls nobody twice.
      if (
        count > 0 &&
        count % limit === 0 &&
        !tasks
          .listTasks({ target, status: "all", search: title })
          .items.some((task) => task.title === title)
      )
        tasks.addTask({ title, dueDate: clock.today(), target });
    }
  };

  // Rights bought after a lesson that found none: the lesson takes its own.
  hooks.events.on("membership.rights.added", ({ enrollment, contactId }) => {
    const lessons = data.db
      .prepare(
        `SELECT a.session_id AS id FROM scheduling_attendance a JOIN scheduling_session s ON s.id = a.session_id
           JOIN membership_enrollment e ON e.id = ?1
         WHERE a.contact_id = ?2 AND a.deleted_at IS NULL AND a.makeup = 0 AND s.deleted_at IS NULL
           AND substr(s.starts_at, 1, 10) BETWEEN e.starts_on AND COALESCE(e.ends_on, '9999-12-31')
         ORDER BY s.starts_at`
      )
      .all(enrollment, contactId) as { id: string }[];
    for (const { id } of lessons) {
      const lesson = need(id);
      if (personIn(lesson, contactId).isShort) settle(lesson, contactId);
    }
  });
  hooks.events.on(
    "membership.enrollment.resumed",
    ({ enrollment, contactId, since }) => {
      const lessons = data.db
        .prepare(
          `SELECT a.session_id AS id FROM scheduling_attendance a JOIN scheduling_session s ON s.id = a.session_id
             JOIN membership_enrollment e ON e.id = ?1
           WHERE a.contact_id = ?2 AND a.deleted_at IS NULL AND a.updated_at >= ?3 AND s.deleted_at IS NULL
             AND substr(s.starts_at, 1, 10) BETWEEN e.starts_on AND COALESCE(e.ends_on, '9999-12-31')
           ORDER BY s.starts_at`
        )
        .all(enrollment, contactId, since) as { id: string }[];
      for (const { id } of lessons) settle(need(id), contactId);
    }
  );
  // Every lesson that is over and not closed waits on Bugün.
  hooks.waiting.push(() => {
    const minutes = settings.read("attendance.unclosed_alert_min") as number;
    return (
      data.db
        .prepare(
          `SELECT s.id, COALESCE(s.title, s.group_name, 'Ders') AS name, s.starts_at AS startsAt
           FROM scheduling_session s WHERE s.status = 'planned' AND s.deleted_at IS NULL AND s.starts_at >= ?
             AND s.starts_at < ? AND ${ENDS_AT} <= ?
           ORDER BY s.starts_at LIMIT 200`
        )
        .all(
          addDays(clock.today(), -30),
          addDays(clock.today(), 1),
          wallOf(clock.now(), minutes)
        ) as {
        id: string;
        name: string;
        startsAt: string;
      }[]
    ).map(({ id, name, startsAt }) => ({
      id: `unclosed:${id}`,
      text: `${name} yoklaması kapanmadı`,
      detail: `${startsAt.slice(8, 10)}.${startsAt.slice(5, 7)} ${startsAt.slice(11)}`,
      contact: null,
      lesson: id,
    }));
  });
  const isComplete: Attendance["isComplete"] = (session) =>
    waiting(need(session)).length === 0;
  return {
    list: (session) => {
      const lesson = need(session);
      return {
        lesson,
        people: rosters.of(lesson),
        inLine: data.db
          .prepare(
            `SELECT c.id AS contact, c.name FROM scheduling_attendance a JOIN party_contact c ON c.id = a.contact_id
             WHERE a.session_id = ? AND a.status = 'waiting' AND a.deleted_at IS NULL ORDER BY a.waitlist_no, c.name_sort`
          )
          .all(session) as { contact: string; name: string }[],
      };
    },
    mark: (session, marks, source) => {
      const lesson = markable(session);
      if (
        isAhead(lesson) &&
        marks.some(({ status }) => !NOT_COMING.includes(status))
      )
        throw membershipError(
          "WRONG_STATUS",
          "Günü gelmeden yalnız Mazeretli ya da Hasta işaretlenir."
        );
      for (const mark of marks) markOne(lesson, mark, source);
    },
    arrive: (lesson, mark) => {
      const previous = seatOf(lesson.id, mark.contact) ?? null;
      markOne(lesson, mark, "manual");
      const { version } = seatOf(lesson.id, mark.contact) as {
        version: number;
      };
      return { session: lesson.id, version, previous };
    },
    takeBack: (contact, { previous, session, version }) => {
      // A lesson somebody is marked in is neither cancelled nor removed.
      const lesson = need(session);
      if (
        lesson.closedAt !== null ||
        seatOf(session, contact)?.version !== version
      )
        return false;
      const row = personIn(lesson, contact);
      usage.following(contact, lesson.startsAt.slice(0, 10), () => {
        attendance.unmark(session, contact, { version, previous });
      });
      settle(lesson, contact, { ...row, status: previous?.status ?? null });
      return true;
    },
    isComplete,
    close: (session) => {
      const lesson = markable(session);
      const rest = waiting(lesson);
      // Whoever has no mark is written as come: nobody has before it starts.
      if (rest.length > 0 && lesson.phase === "ahead")
        throw membershipError(
          "WRONG_STATUS",
          `Başlamayan ${program.lower("lesson.gen")} yoklaması kapanmaz.`
        );
      for (const { contact } of rest)
        markOne(lesson, { contact, status: "present" }, "file");
      attendance.close(session);
      callAbsent(lesson);
      return rest.length;
    },
    reopen: (session) => {
      if (markable(session).closedAt === null)
        throw membershipError("WRONG_STATUS", "Yoklama zaten açık.");
      attendance.reopen(session);
      const lesson = need(session);
      const day = lesson.startsAt.slice(0, 10);
      for (const written of attendance.list(session)) {
        if (written.source !== "file") continue;
        const contact = written.contactId;
        const row = personIn(lesson, contact);
        // One of the group is in the list by that alone; a guest had a place kept.
        const previous = isOfGroup(lesson, contact)
          ? null
          : { ...written, status: "enrolled" as const, markedAt: null };
        usage.following(contact, day, () => {
          attendance.unmark(session, contact, {
            version: written.version,
            previous,
          });
        });
        settle(lesson, contact, { ...row, status: null });
      }
    },
    book: (session, contact, whenFull) => {
      const known = seatOf(session, contact)?.status;
      const { status } =
        known === "waiting" && whenFull !== "seat"
          ? { status: known }
          : seat(session, contact, { whenFull });
      if (status === "waiting" && whenFull === "ask") {
        const { capacity } = scheduling.sessions.get(session);
        throw membershipError(
          "CONFLICT",
          `${program.term("lesson")} dolu (${String(capacity)} kişilik). Yine de eklensin mi?`
        );
      }
      return { status };
    },
    sayNo: (session, contact) => {
      const lesson = markable(session);
      let status = "";
      usage.following(contact, lesson.startsAt.slice(0, 10), () => {
        if (personIn(lesson, contact).status === null) seat(session, contact);
        ({ status } = attendance.cancel(session, contact));
      });
      settle(lesson, contact);
      return { status };
    },
    makeups: () =>
      data.db
        .prepare(
          `SELECT m.id, c.id AS contact, c.name, NULLIF(c.phone_e164, '') AS phone, e.id AS enrollment,
             COALESCE(s.title, s.group_name, 'Ders') AS lesson, s.starts_at AS startsAt
           FROM entitlement_makeup m JOIN membership_enrollment e ON e.id = m.owner_id AND e.status = 'active'
             JOIN party_contact c ON c.id = e.contact_id JOIN scheduling_attendance a ON a.id = m.source_id
             JOIN scheduling_session s ON s.id = a.session_id
           WHERE m.owner_type = '${ENROLLMENT_TYPE}' AND m.status = 'open' AND m.deleted_at IS NULL
             AND (m.expires_on IS NULL OR m.expires_on >= ?) ORDER BY s.starts_at, c.name_sort`
        )
        .all(clock.today()) as Makeup[],
    useMakeup: (makeup, session) => {
      const right = entitlements.makeups.get(makeup as never);
      const { contact } = data.db
        .prepare(
          "SELECT contact_id AS contact FROM membership_enrollment WHERE id = ?"
        )
        .get(right.owner.id) as { contact: string };
      const { status } = seat(session, contact, { isMakeup: true });
      if (status === "waiting")
        throw membershipError("BLOCKED", "Seçtiğiniz günde boş yer yok.");
      entitlements.makeups.use(right.id, {
        sourceType: SESSION_TYPE,
        sourceId: session,
        on: clock.today(),
        version: right.version,
      });
    },
  };
};

export type { ArrivalMark, Attendance, LessonList, Makeup, Mark, WhenFull };
export { ATTENDANCE_MARKS, createAttendance };

import type {
  Conflict,
  ResourceId,
  SeriesInput,
  WriteOptions,
} from "@handijitcom/domain-scheduling";
import { addDays, daysBetween } from "@handijitcom/date";
import {
  GROUP,
  membershipError,
  UNIT,
} from "@handijitcom/engine-membership-courses-and-dues";

import { groupedBy } from "./every";
import type { People, Recipient } from "./people";
import { ENDS_AT, phaseSql, wallOf } from "./lesson-phase";
import type { LessonPhase } from "./lesson-phase";
import { GROUP_TYPE } from "./roster";
import type { Rosters } from "./roster";
import type { MembershipWorld } from "./world";

/** What holds a lesson: who gives it, where, and the group itself, which cannot be in two. */
const RESOURCE_KINDS = Object.freeze({
  instructor: "employee.staff",
  place: "asset.object",
  group: GROUP_TYPE,
});
type ResourceKind = keyof typeof RESOURCE_KINDS;

/** What of a group's lessons a day holds; null takes the group's own. */
type LessonPlace = {
  readonly instructor?: string | null;
  readonly room?: string | null;
};

type SeriesPlan = LessonPlace & {
  readonly group: string;
  /** `startsAt`: `HH:MM`; the days with one hour and length are one series. */
  readonly slots: readonly {
    readonly weekday: number;
    readonly startsAt: string;
    readonly duration: number;
  }[];
  readonly from: string;
  readonly until: string;
};

type LessonInput = LessonPlace & {
  readonly id: string | null;
  readonly version?: number;
  readonly group: string;
  readonly startsAt: string;
  readonly duration: number;
};

/** A lesson of the board. */
type BoardLesson = {
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly group: string | null;
  /** The series it was written with; null for one written alone. */
  readonly series: string | null;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly duration: number;
  readonly status: string;
  readonly isClosed: boolean;
  readonly phase: LessonPhase;
  readonly instructor: string | null;
  readonly instructorName: string | null;
  readonly room: string | null;
  readonly roomName: string | null;
  readonly people: number;
  readonly capacity: number | null;
};

type Clash = { readonly startsAt: string; readonly text: string };

type Schedule = {
  /** The board's resource of someone who works here: what their days away stand on. */
  readonly instructorOf: (staff: string) => ResourceId;
  readonly preview: (plan: SeriesPlan) => {
    readonly count: number;
    readonly clashes: readonly Clash[];
  };
  /** `reason`: the user saw what clashes and goes on (rule 9). */
  readonly create: (
    plan: SeriesPlan,
    reason: string | null
  ) => { readonly count: number };
  /** Takes the lessons of a group's series from a day on, those not held yet. */
  readonly end: (group: string, from: string) => { readonly count: number };
  readonly saveLesson: (lesson: LessonInput, reason: string | null) => string;
  /** The same change to a lesson of a series and to every later one of its weekday not held yet. */
  readonly saveFollowing: (
    lesson: LessonInput & { readonly id: string },
    reason: string | null
  ) => { readonly count: number };
  /** Takes a lesson and the later ones of its series, those nobody has a place or a mark in. */
  readonly removeFollowing: (session: string) => {
    readonly count: number;
    readonly kept: number;
  };
  readonly cancelLesson: (
    session: string,
    reason: string
  ) => readonly (Recipient & { readonly person: string })[];
  /** Takes a cancellation back; hours given away meanwhile are refused unless `isSure`. */
  readonly reopenLesson: (session: string, isSure: boolean) => void;
  readonly board: (query: {
    readonly from: string;
    readonly to: string;
    readonly group?: string;
    readonly instructor?: string;
    readonly room?: string;
  }) => readonly BoardLesson[];
};

/** Holds the lesson's place on the board, as SQL over `scheduling_session s`. */
const held = (kind: ResourceKind, column: string): string =>
  `(SELECT r.${column} FROM json_each(s.resources) j JOIN scheduling_resource r
      ON r.id = json_extract(j.value, '$.resourceId') WHERE r.kind = '${kind}' LIMIT 1)`;

const createSchedule = (
  world: MembershipWorld,
  { people, rosters }: { readonly people: People; readonly rosters: Rosters }
): Schedule => {
  const {
    clock,
    data,
    hooks,
    program,
    services: { employee, scheduling },
  } = world;
  for (const [kind, subject] of Object.entries(RESOURCE_KINDS))
    scheduling.resources.register(kind, { subjectTypes: [subject] });
  // The board's holdings are worked out from the lessons: a lesson taken back takes them along. All
  // of them are written anew, which takes seconds after some years, so only for a lesson.
  hooks.undone.push((tables) => {
    if (tables.has("scheduling_session")) scheduling.rebuild();
  });

  /** The board's resource of a person, a place or a group; opened when it is first used. */
  const resourceOf = (
    kind: ResourceKind,
    id: string,
    name: string
  ): ResourceId => {
    const known = data.db
      .prepare(
        "SELECT id, version, name FROM scheduling_resource WHERE kind = ? AND subject_id = ? AND deleted_at IS NULL"
      )
      .get(kind, id) as
      { id: ResourceId; version: number; name: string } | undefined;
    if (known?.name === name) return known.id;
    return scheduling.resources.save({
      ...(known === undefined ? {} : { id: known.id, version: known.version }),
      kind,
      name,
      subjectType: RESOURCE_KINDS[kind],
      subjectId: id,
    }).id;
  };
  const nameIn = (record: string, id: string): string => {
    const row = world.record(record).get(id);
    if (row === null)
      throw membershipError(
        "NOT_FOUND",
        "Kayıt bulunamadı; silinmiş olabilir."
      );
    return row["name"] as string;
  };
  /** One removed who still stands before a group keeps their name on its lessons. */
  const instructorOf = (staff: string): ResourceId =>
    resourceOf(
      "instructor",
      staff,
      employee.staff.get(staff, { deleted: true })?.name ??
        nameIn("employee", staff)
    );
  /** A group's lesson as the package keeps it: who and where from the group unless said. */
  const fieldsOf = (groupId: string, place: LessonPlace, duration: number) => {
    const group = world.record(GROUP.id).get(groupId);
    if (group === null)
      throw membershipError(
        "NOT_FOUND",
        `${program.term("group")} bulunamadı; silinmiş olabilir.`
      );
    const name = group["name"] as string;
    const instructor =
      place.instructor === undefined ? group["instructor"] : place.instructor;
    const room = place.room === undefined ? group["room"] : place.room;
    const window = data.db
      .prepare(
        "SELECT cancel_window_min AS minutes FROM membership_service WHERE id = ?"
      )
      .get(group["service"] as string | null) as
      { minutes: number | null } | undefined;
    return {
      kind: "lesson",
      groupType: GROUP_TYPE,
      groupId,
      groupName: name,
      durationMin: duration,
      capacity: group["capacity"] as number | null,
      cancelWindowMin: window?.minutes ?? null,
      resources: [
        { resourceId: resourceOf("group", groupId, name) },
        ...(typeof instructor === "string"
          ? [{ resourceId: instructorOf(instructor) }]
          : []),
        ...(typeof room === "string"
          ? [{ resourceId: resourceOf("place", room, nameIn(UNIT.id, room)) }]
          : []),
      ],
    };
  };
  const seriesOf = ({
    group,
    slots,
    from,
    until,
    ...place
  }: SeriesPlan): SeriesInput[] => {
    if (until < from)
      throw membershipError(
        "INVALID",
        "Bitiş başlangıçtan önce olamaz.",
        "until"
      );
    const alike = groupedBy(
      slots,
      (slot) => `${slot.startsAt}|${slot.duration}`
    );
    return [...alike.values()].map((days) => {
      const { startsAt, duration } = days[0] as (typeof slots)[number];
      return {
        ...fieldsOf(group, place, duration),
        rule: {
          schema: 1,
          frequency: "weekly",
          start: from,
          time: startsAt,
          weekdays: [...new Set(days.map(({ weekday }) => weekday))].sort(),
        },
        until,
      };
    });
  };
  const optionsOf = (reason: string | null): WriteOptions =>
    reason === null ? {} : { override: { reason } };
  type Following = {
    readonly id: string;
    readonly version: number;
    readonly startsAt: string;
    readonly isTaken: number;
  };
  /** A lesson and the later ones of its series that are still to be held. */
  const followingOf = (session: string): readonly Following[] =>
    data.db
      .prepare(
        `SELECT s.id, s.version, s.starts_at AS startsAt, EXISTS (SELECT 1 FROM scheduling_attendance a
             WHERE a.session_id = s.id AND a.deleted_at IS NULL) AS isTaken
         FROM scheduling_session s JOIN scheduling_session f ON f.id = ?1
         WHERE (s.id = f.id OR s.series_id = f.series_id) AND s.starts_at >= f.starts_at AND s.status = 'planned'
           AND s.deleted_at IS NULL ORDER BY s.starts_at`
      )
      .all(session) as Following[];
  // Every record of the board is a group's lesson.
  const textOf = ({ kind, resourceName, item }: Conflict): string =>
    `${resourceName}: ${kind === "unavailable" ? "izinli" : (item as { groupName: string }).groupName}`;

  const saveLesson: Schedule["saveLesson"] = (
    { id, version, group, startsAt, duration, ...place },
    reason
  ) => {
    if (id !== null && rosters.lesson(id)?.status !== "planned")
      throw membershipError(
        "WRONG_STATUS",
        `Yapılmış ya da iptal edilmiş ${program.lower("lesson")} değişmez.`
      );
    return scheduling.sessions.save(
      {
        ...(id === null ? {} : { id, version: version as number }),
        ...fieldsOf(group, place, duration),
        startsAt,
      },
      optionsOf(reason)
    ).id;
  };
  // A group that takes more or fewer people: the lessons to come take as many.
  hooks.events.on("membership.group.resized", ({ group, capacity }) => {
    const ahead = data.db
      .prepare(
        `SELECT id, version FROM scheduling_session WHERE group_type = '${GROUP_TYPE}' AND group_id = ? AND status = 'planned'
           AND deleted_at IS NULL AND starts_at > ? AND capacity IS NOT ?`
      )
      .all(group, wallOf(clock.now()), capacity) as {
      id: string;
      version: number;
    }[];
    for (const { id, version } of ahead) {
      const { startsAt, durationMin, resources, ...kept } =
        scheduling.sessions.get(id);
      scheduling.sessions.save(
        { ...kept, id, version, startsAt, durationMin, resources, capacity },
        optionsOf(`${program.term("group.gen")} kontenjanı değişti`)
      );
    }
  });

  return {
    instructorOf,
    preview: (plan) => {
      const occurrences = seriesOf(plan).flatMap((series) =>
        scheduling.sessions.previewSeries(series)
      );
      return {
        count: occurrences.length,
        clashes: occurrences.flatMap(({ startsAt, conflicts }) =>
          conflicts.map((conflict) => ({ startsAt, text: textOf(conflict) }))
        ),
      };
    },
    create: (plan, reason) => {
      let count = 0;
      for (const series of seriesOf(plan))
        count += scheduling.sessions.saveSeries(series, optionsOf(reason))
          .created.length;
      if (count === 0)
        throw membershipError(
          "INVALID",
          `Bu günlerde ${program.lower("lesson")} oluşmuyor.`,
          "slots"
        );
      return { count };
    },
    end: (group, from) => {
      const open = data.db
        .prepare(
          `SELECT s.id, s.version FROM scheduling_session s WHERE s.group_type = '${GROUP_TYPE}' AND s.group_id = ?
             AND s.series_id IS NOT NULL AND s.status = 'planned' AND s.deleted_at IS NULL AND s.starts_at >= ?
             AND NOT EXISTS (SELECT 1 FROM scheduling_attendance a WHERE a.session_id = s.id AND a.deleted_at IS NULL)`
        )
        .all(group, from) as { id: string; version: number }[];
      for (const { id, version } of open)
        scheduling.sessions.remove(id, version);
      return { count: open.length };
    },
    saveLesson,
    saveFollowing: ({ id, version, startsAt, ...change }, reason) => {
      const [first, ...later] = followingOf(id);
      if (first?.id !== id)
        throw membershipError(
          "WRONG_STATUS",
          `Yapılmış ya da iptal edilmiş ${program.lower("lesson")} değişmez.`
        );
      const dayOf = (at: string): string => at.slice(0, 10);
      const shift = daysBetween(dayOf(first.startsAt), dayOf(startsAt));
      const same = [
        { ...first, version: version ?? first.version },
        ...later.filter(
          (each) =>
            daysBetween(dayOf(first.startsAt), dayOf(each.startsAt)) % 7 === 0
        ),
      ];
      // Put off, the last goes first: none lands on the one before it moves.
      for (const each of shift > 0 ? same.toReversed() : same)
        saveLesson(
          {
            ...change,
            id: each.id,
            version: each.version,
            startsAt: `${addDays(dayOf(each.startsAt), shift)}${startsAt.slice(10)}`,
          },
          reason
        );
      return { count: same.length };
    },
    removeFollowing: (session) => {
      const lessons = followingOf(session);
      const free = lessons.filter(({ isTaken }) => isTaken === 0);
      if (free.length === 0)
        throw membershipError(
          "WRONG_STATUS",
          `Kaldırılacak ${program.lower("lesson")} yok: yoklaması alınmış ya da yer ayrılmış olanlar kalır.`
        );
      for (const { id, version } of free)
        scheduling.sessions.remove(id, version);
      return { count: free.length, kept: lessons.length - free.length };
    },
    cancelLesson: (session, reason) => {
      const lesson = rosters.lesson(session);
      if (lesson === null)
        throw membershipError(
          "NOT_FOUND",
          `${program.term("lesson")} bulunamadı.`
        );
      const called = rosters.of(lesson);
      if (called.some(({ status }) => status !== null && status !== "enrolled"))
        throw membershipError(
          "WRONG_STATUS",
          `Yoklaması alınmış ${program.lower("lesson")} iptal edilmez.`
        );
      scheduling.sessions.cancel(session, reason);
      return called.map(({ contact, name }) => ({
        ...people.recipient(contact),
        person: name,
      }));
    },
    reopenLesson: (session, isSure) => {
      const { version } = scheduling.sessions.get(session);
      scheduling.sessions.reopen(
        session,
        version,
        optionsOf(isSure ? "İptal geri alındı" : null)
      );
    },
    board: ({ from, to, group = null, instructor = null, room = null }) =>
      (
        data.db
          .prepare(
            `SELECT * FROM (SELECT s.id, s.version, COALESCE(s.title, s.group_name, 'Ders') AS title, s.group_id AS "group", s.series_id AS series,
               s.starts_at AS startsAt, ${ENDS_AT} AS endsAt,
               s.duration_min AS duration, s.status, s.attendance_closed_at IS NOT NULL AS isClosed,
               ${phaseSql(wallOf(clock.now()))} AS phase,
               ${held("instructor", "subject_id")} AS instructor, ${held("instructor", "name")} AS instructorName,
               ${held("place", "subject_id")} AS room, ${held("place", "name")} AS roomName,
               (SELECT COUNT(*) FROM (SELECT m.contact_id FROM membership_group_member m WHERE m.group_id = s.group_id
                    AND m.deleted_at IS NULL AND m.makeup = 0 AND m.starts_on <= substr(s.starts_at, 1, 10)
                    AND (m.ends_on IS NULL OR m.ends_on >= substr(s.starts_at, 1, 10))
                  UNION SELECT a.contact_id FROM scheduling_attendance a WHERE a.session_id = s.id AND a.deleted_at IS NULL
                    AND a.status NOT IN ('waiting', 'offer_expired', 'cancelled_on_time', 'cancelled_late'))) AS people,
               s.capacity
             FROM scheduling_session s WHERE s.deleted_at IS NULL AND s.starts_at >= ?1 AND s.starts_at < ?2
               AND (?3 IS NULL OR s.group_id = ?3)) b
             WHERE (?4 IS NULL OR b.instructor = ?4) AND (?5 IS NULL OR b.room = ?5) ORDER BY b.startsAt, b.title, b.id`
          )
          .all(from, addDays(to, 1), group, instructor, room) as (Omit<
          BoardLesson,
          "isClosed"
        > & { isClosed: number })[]
      ).map((lesson) => ({ ...lesson, isClosed: lesson.isClosed === 1 })),
  };
};

export type { BoardLesson, Clash, LessonInput, Schedule, SeriesPlan };
export { createSchedule, RESOURCE_KINDS };

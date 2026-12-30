import type { ResourceId } from "@handijitcom/domain-scheduling";
import { addDays } from "@handijitcom/date";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";

import type { BoardLesson, Schedule } from "./schedule";
import { ownerOf } from "./schedule";
import type { MembershipWorld } from "./world";

/** The days in a row someone is away, the whole day (no hours) or the same hours of each. */
type AbsenceDays = {
  readonly from: string;
  readonly to: string;
  readonly start: string | null;
  readonly end: string | null;
};
type AbsenceInput = AbsenceDays & {
  /** The absence written anew; null: a new one. */
  readonly id: string | null;
  readonly staff: string;
  readonly note: string | null;
};
type Absence = AbsenceDays & {
  /** Its first day's row. */
  readonly id: string;
  readonly staff: string;
  readonly name: string;
  readonly note: string | null;
  /** The lessons of these days that still wait for someone else. */
  readonly lessons: number;
};

type Absences = {
  /** The latest first. */
  readonly list: () => readonly Absence[];
  readonly save: (absence: AbsenceInput) => Absence;
  readonly remove: (id: string) => void;
  /** The lessons someone away still has. */
  readonly lessons: (id: string) => readonly BoardLesson[];
  /** Gives lessons of an absence to someone else; `reason`: although they clash. */
  readonly cover: (given: {
    readonly id: string;
    readonly lessons: readonly string[];
    readonly instructor: string;
    readonly reason: string | null;
  }) => { readonly count: number };
};

type DayRow = AbsenceDays & {
  readonly id: string;
  readonly version: number;
  readonly staff: string;
  readonly name: string;
  readonly note: string | null;
};
type Span = DayRow & {
  readonly rows: readonly DayRow[];
};

const gone = () =>
  membershipError("NOT_FOUND", "İzin bulunamadı; silinmiş olabilir.");

/** İzin ve yerine atama: who is away when, the lessons that leaves, and who gives them instead. */
const createAbsences = (
  { data, program, services: { scheduling } }: MembershipWorld,
  schedule: Schedule
): Absences => {
  /** The board keeps a row for each day: those that follow each other alike are one absence. */
  const spans = (): readonly Span[] => {
    const days = data.db
      .prepare(
        `SELECT a.id, a.version, a.date AS "from", a.date AS "to", a.starts_at AS "start", a.ends_at AS "end", a.note,
           e.id AS staff, e.name
         FROM scheduling_availability a JOIN scheduling_resource r ON r.id = a.resource_id AND r.kind = 'instructor'
         JOIN employee_staff e ON e.id = r.subject_id
         WHERE a.deleted_at IS NULL AND a.available = 0 AND a.date IS NOT NULL
         ORDER BY e.id, a.starts_at, a.ends_at, a.note, a.date`
      )
      .all() as DayRow[];
    const found: Span[] = [];
    for (const day of days) {
      const last = found.at(-1);
      if (
        last !== undefined &&
        last.staff === day.staff &&
        last.start === day.start &&
        last.end === day.end &&
        last.note === day.note &&
        addDays(last.to, 1) === day.from
      )
        found[found.length - 1] = {
          ...last,
          to: day.to,
          rows: [...last.rows, day],
        };
      else found.push({ ...day, rows: [day] });
    }
    return found;
  };
  const spanOf = (id: string): Span => {
    const span = spans().find((each) => each.rows.some((row) => row.id === id));
    if (span === undefined) throw gone();
    return span;
  };
  const lessonsOf = ({ staff, from, to, start, end }: Span) =>
    schedule
      .board({ from, to, instructor: staff })
      .filter(
        ({ startsAt, endsAt, status, isClosed, phase }) =>
          status === "planned" &&
          !isClosed &&
          phase === "ahead" &&
          (start === null ||
            (startsAt < `${startsAt.slice(0, 10)}T${end as string}` &&
              endsAt > `${startsAt.slice(0, 10)}T${start}`))
      );
  const absenceOf = (span: Span): Absence => {
    const { id, staff, name, from, to, start, end, note } = span;
    const lessons = lessonsOf(span).length;
    return { id, staff, name, from, to, start, end, note, lessons };
  };
  const removeRows = ({ rows }: Span): void => {
    for (const { id, version } of rows)
      scheduling.availability.remove(id, version);
  };

  return {
    list: () =>
      spans()
        .toSorted(
          (a, b) =>
            b.from.localeCompare(a.from) || a.name.localeCompare(b.name, "tr")
        )
        .map(absenceOf),
    save: ({ id, staff, from, to, start, end, note }) => {
      if (to < from)
        throw membershipError(
          "INVALID",
          "Son gün ilk günden önce olamaz.",
          "to"
        );
      if ((start === null) !== (end === null))
        throw membershipError(
          "INVALID",
          "İki saati de yazın ya da ikisini de boş bırakın.",
          "end"
        );
      if (start !== null && (end as string) <= start)
        throw membershipError(
          "INVALID",
          "Bitiş saati başlangıçtan sonra olmalı.",
          "end"
        );
      if (id !== null) removeRows(spanOf(id));
      const taken = spans().some(
        (each) =>
          each.staff === staff &&
          each.from <= to &&
          each.to >= from &&
          (start === null ||
            each.start === null ||
            (each.start < (end as string) && (each.end as string) > start))
      );
      if (taken)
        throw membershipError(
          "INVALID",
          "Bu günlerde yazılmış bir izni var.",
          "from"
        );
      const { rows } = scheduling.availability.markAway({
        resourceId: schedule.instructorOf(staff) as ResourceId,
        from,
        to,
        start,
        end,
        note,
      });
      return absenceOf(spanOf((rows[0] as { id: string }).id));
    },
    remove: (id) => removeRows(spanOf(id)),
    lessons: (id) => lessonsOf(spanOf(id)),
    cover: ({ id, lessons, instructor, reason }) => {
      const left = new Map(
        lessonsOf(spanOf(id)).map((lesson) => [lesson.id, lesson])
      );
      for (const each of lessons) {
        const lesson = left.get(each);
        if (lesson === undefined)
          throw membershipError(
            "WRONG_STATUS",
            `Seçilenler arasında artık verilemeyecek bir ${program.lower("lesson")} var; pencereyi kapatıp yeniden açın.`
          );
        const { version, startsAt, duration, room } = lesson;
        schedule.saveLesson(
          {
            id: each,
            version,
            ...ownerOf(lesson),
            startsAt,
            duration,
            instructor,
            room,
          },
          reason
        );
      }
      return { count: lessons.length };
    },
  };
};

export type { Absences };
export { createAbsences };

import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Absences } from "../absences";
import { day, id, nothing, reason } from "../input";
import type { Attendance } from "../attendance";
import type { Schedule } from "../schedule";
import type { MembershipWorld } from "../world";

const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Saat yazın.");
const wall = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Günü ve saati yazın.");
const duration = z.number().int().min(5, "Süreyi yazın.").max(1440);
const place = {
  /** Left out: the group's own. Null: none. */
  instructor: id.nullable().optional(),
  room: id.nullable().optional(),
};
/** Whose the lesson is: a group's, or one person's own. */
const owner = { group: id.optional(), person: id.optional() };
const hasOwner = (given: {
  readonly group?: string | undefined;
  readonly person?: string | undefined;
}): boolean => (given.group === undefined) !== (given.person === undefined);
const OWNER_ASKED = { path: ["group"], message: "Kimin için olduğunu seçin." };
const plan = z.object({
  ...owner,
  slots: z
    .array(
      z.object({
        weekday: z.number().int().min(1).max(7),
        startsAt: clockTime,
        duration,
      })
    )
    .min(1, "En az bir gün seçin.")
    .max(28),
  from: day,
  until: day,
  ...place,
});
/** What clashes is passed with a reason only (rule 9). */
const override = reason.nullable().default(null);

/** `schedule`: the lessons of the groups, week by week, and what holds a teacher or a room twice. */
const scheduleModule = (
  { operations }: MembershipWorld,
  {
    absences,
    attendance,
    schedule,
  }: {
    readonly absences: Absences;
    readonly attendance: Attendance;
    readonly schedule: Schedule;
  }
): OperationTable =>
  operationTable(operations, "schedule", {
    "schedule.board": operation({
      input: z.object({
        from: day,
        to: day,
        group: id.optional(),
        instructor: id.optional(),
        room: id.optional(),
      }),
      run: ({ from, to, group, instructor, room }) =>
        schedule.board({
          from,
          to,
          ...(group === undefined ? {} : { group }),
          ...(instructor === undefined ? {} : { instructor }),
          ...(room === undefined ? {} : { room }),
        }),
    }),
    "schedule.series.preview": operation({
      input: plan.refine(hasOwner, OWNER_ASKED),
      run: (given) => schedule.preview(given as never),
    }),
    "schedule.series.create": operation({
      input: plan.extend({ reason: override }).refine(hasOwner, OWNER_ASKED),
      undo: "Haftalık program",
      run: ({ reason: why, ...given }) => schedule.create(given as never, why),
    }),
    "schedule.series.end": operation({
      input: z.object({ group: id, from: day }),
      undo: "Programı bitirme",
      run: ({ group, from }) => schedule.end(group, from),
    }),
    // The two that a series written wrong is put right by, from the lesson's own page.
    "schedule.following.remove": operation({
      input: z.object({ session: id }),
      undo: "Seriyi kaldırma",
      run: ({ session }) => schedule.removeFollowing(session),
    }),
    "schedule.following.save": operation({
      input: z
        .object({
          id,
          version: z.number().int().optional(),
          ...owner,
          startsAt: wall,
          duration,
          ...place,
          reason: override,
        })
        .refine(hasOwner, OWNER_ASKED),
      undo: "Seri değişikliği",
      run: ({ reason: why, ...given }) =>
        schedule.saveFollowing(given as never, why),
    }),
    "schedule.session.save": operation({
      input: z
        .object({
          id: id.nullable().default(null),
          version: z.number().int().optional(),
          ...owner,
          startsAt: wall,
          duration,
          ...place,
          reason: override,
        })
        .refine(hasOwner, OWNER_ASKED),
      undo: "Takvim kaydı",
      run: ({ reason: why, ...given }) => ({
        id: schedule.saveLesson(given as never, why),
      }),
    }),
    "schedule.session.cancel": operation({
      input: z.object({ session: id, reason }),
      undo: "Takvimden iptal",
      run: ({ session, reason: why }) => ({
        people: schedule.cancelLesson(session, why),
      }),
    }),
    "schedule.session.reopen": operation({
      input: z.object({
        session: id,
        /** Its hours were given away meanwhile, and the user goes on. */
        isSure: z.boolean().default(false),
      }),
      undo: "İptali geri alma",
      run: ({ session, isSure }) => {
        schedule.reopenLesson(session, isSure);
        return { id: session };
      },
    }),
    "schedule.book": operation({
      input: z.object({
        session: id,
        contact: id,
        /** A full lesson: asked about, given a place all the same, or put in line. */
        whenFull: z.enum(["ask", "seat", "line"]).default("line"),
      }),
      undo: "Yer ayırma",
      run: ({ session, contact, whenFull }) =>
        attendance.book(session, contact, whenFull),
    }),
    "schedule.absence.list": operation({
      input: nothing,
      run: () => absences.list(),
    }),
    "schedule.absence.lessons": operation({
      input: z.object({ id }),
      run: ({ id: absence }) => absences.lessons(absence),
    }),
    "schedule.absence.save": operation({
      input: z.object({
        id: id.nullable().default(null),
        staff: id,
        from: day,
        to: day,
        start: clockTime.nullable().default(null),
        end: clockTime.nullable().default(null),
        note: z.string().trim().min(1).max(200).nullable().default(null),
      }),
      undo: "İzin",
      run: (given) => absences.save(given),
    }),
    "schedule.absence.remove": operation({
      input: z.object({ id }),
      undo: "İzni silme",
      run: ({ id: absence }) => absences.remove(absence),
    }),
    "schedule.absence.cover": operation({
      input: z.object({
        id,
        lessons: z.array(id).min(1, "En az birini seçin.").max(500),
        instructor: id,
        reason: override,
      }),
      undo: "Yerine atama",
      run: (given) => absences.cover(given),
    }),
  });

export { scheduleModule };

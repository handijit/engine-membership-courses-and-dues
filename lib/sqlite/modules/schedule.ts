import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { day, id, reason } from "../input";
import type { Attendance } from "../attendance";
import type { Schedule } from "../schedule";
import type { MembershipWorld } from "../world";

const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Saat yazın.");
const duration = z.number().int().min(5, "Süreyi yazın.").max(1440);
const place = {
  /** Left out: the group's own. Null: none. */
  instructor: id.nullable().optional(),
  room: id.nullable().optional(),
};
const plan = z.object({
  group: id,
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
    attendance,
    schedule,
  }: { readonly attendance: Attendance; readonly schedule: Schedule }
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
      input: plan,
      run: (given) => schedule.preview(given as never),
    }),
    "schedule.series.create": operation({
      input: plan.extend({ reason: override }),
      undo: "Ders programı",
      run: ({ reason: why, ...given }) => schedule.create(given as never, why),
    }),
    "schedule.series.end": operation({
      input: z.object({ group: id, from: day }),
      undo: "Programı bitirme",
      run: ({ group, from }) => schedule.end(group, from),
    }),
    "schedule.session.save": operation({
      input: z.object({
        id: id.nullable().default(null),
        version: z.number().int().optional(),
        group: id,
        startsAt: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Günü ve saati yazın."),
        duration,
        ...place,
        reason: override,
      }),
      undo: "Ders",
      run: ({ reason: why, ...given }) => ({
        id: schedule.saveLesson(given as never, why),
      }),
    }),
    "schedule.session.cancel": operation({
      input: z.object({ session: id, reason }),
      undo: "Ders iptali",
      run: ({ session, reason: why }) => ({
        people: schedule.cancelLesson(session, why),
      }),
    }),
    "schedule.book": operation({
      input: z.object({ session: id, contact: id }),
      undo: "Yer ayırma",
      run: ({ session, contact }) => attendance.book(session, contact),
    }),
  });

export { scheduleModule };

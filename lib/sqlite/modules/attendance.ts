import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { ATTENDANCE_MARKS } from "@handijitcom/engine-membership-courses-and-dues";
import type { AttendanceMark } from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import type { Attendance } from "../attendance";
import type { AttendanceBook } from "../attendance-book";
import { day, id, nothing } from "../input";
import type { MembershipWorld } from "../world";

const status = z.enum(
  ATTENDANCE_MARKS.map(({ value }) => value) as [
    AttendanceMark,
    ...AttendanceMark[],
  ]
);
const note = z.string().trim().max(300).nullable();
const page = {
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(500).default(100),
};

/** `attendance`: who came, what it took of their rights, and the paper list and its way back. */
const attendanceModule = (
  { operations }: MembershipWorld,
  {
    attendance,
    book,
  }: { readonly attendance: Attendance; readonly book: AttendanceBook }
): OperationTable =>
  operationTable(operations, "attendance", {
    "attendance.sessions": operation({
      input: z.object({
        view: z.enum(["today", "unclosed", "all"]).default("today"),
        search: z.string().default(""),
        ...page,
      }),
      run: book.sessions,
    }),
    "attendance.list": operation({
      input: z.object({ session: id }),
      run: ({ session }) => attendance.list(session),
    }),
    "attendance.history": operation({
      input: z.object({ contact: id, ...page }),
      run: book.history,
    }),
    // A mark is corrected by another mark: the right it took comes back by a reversed row.
    "attendance.mark": operation({
      input: z.object({
        session: id,
        contact: id,
        status,
        note: note.optional(),
      }),
      write: true,
      run: ({ session, contact, status: mark, note: said }) => {
        attendance.mark(
          session,
          [
            {
              contact,
              status: mark,
              ...(said === undefined ? {} : { note: said }),
            },
          ],
          "manual"
        );
        return attendance.list(session);
      },
    }),
    "attendance.markAll": operation({
      input: z.object({ session: id, status: status.default("present") }),
      write: true,
      run: ({ session, status: mark }) => {
        attendance.markRest(session, mark);
        return attendance.list(session);
      },
    }),
    "attendance.sayNo": operation({
      input: z.object({ session: id, contact: id }),
      write: true,
      run: ({ session, contact }) => attendance.sayNo(session, contact),
    }),
    "attendance.close": operation({
      input: z.object({ session: id }),
      write: true,
      run: ({ session }) => {
        attendance.close(session);
        return attendance.list(session);
      },
    }),
    "attendance.sheet": operation({
      input: z.object({ group: id, from: day, to: day }),
      run: book.sheet,
    }),
    "attendance.sheet.enter": operation({
      input: z.object({
        marks: z
          .array(z.object({ session: id, contact: id, status }))
          .min(1, "İşaretlenen kimse yok.")
          .max(5000),
        /** Closes the lessons nobody of which waits for a mark any more. */
        isClosing: z.boolean().default(true),
      }),
      write: true,
      run: ({ marks, isClosing }) => {
        let closed = 0;
        for (const session of new Set(marks.map((mark) => mark.session))) {
          attendance.mark(
            session,
            marks.filter((mark) => mark.session === session),
            "sheet"
          );
          if (
            isClosing &&
            attendance.isComplete(session) &&
            attendance.list(session).lesson.closedAt === null
          ) {
            attendance.close(session);
            closed += 1;
          }
        }
        return { marked: marks.length, closed };
      },
    }),
    "attendance.makeups": operation({
      input: nothing,
      run: () => attendance.makeups(),
    }),
    "attendance.makeup.assign": operation({
      input: z.object({ makeup: id, session: id }),
      undo: "Telafi dersi",
      run: ({ makeup, session }) => {
        attendance.useMakeup(makeup, session);
        return {};
      },
    }),
  });

export { attendanceModule };

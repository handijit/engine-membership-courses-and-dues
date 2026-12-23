import type { LessonPhase } from "./lesson-phase";

/** A lesson as the attendance page lists it. */
type LessonLine = {
  readonly id: string;
  readonly name: string;
  readonly startsAt: string;
  readonly duration: number;
  readonly isClosed: boolean;
  readonly phase: LessonPhase;
  readonly came: number;
  readonly away: number;
};

type AttendanceSessions = (query: {
  readonly view: "today" | "unclosed" | "all";
  readonly search: string;
  readonly offset: number;
  readonly limit: number;
}) => { readonly rows: readonly LessonLine[]; readonly total: number };

export type { AttendanceSessions, LessonLine };

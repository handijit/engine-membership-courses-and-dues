import { formatDay } from "@handijitcom/app-kit";
import { ATTENDANCE_STATES } from "@handijitcom/engine-membership-courses-and-dues";
import type { StatusTone } from "@handijitcom/ui";

/** A lesson as `schedule.board` lists it. */
type BoardLesson = {
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly group: string | null;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly duration: number;
  readonly status: string;
  readonly isClosed: boolean;
  readonly instructor: string | null;
  readonly instructorName: string | null;
  readonly room: string | null;
  readonly roomName: string | null;
  readonly people: number;
  readonly capacity: number | null;
};

const WEEKDAY = new Intl.DateTimeFormat("tr-TR", {
  weekday: "short",
  timeZone: "UTC",
});

/** The hour of a lesson's wall time. */
const hourOf = (at: string): string => at.slice(11, 16);
/** "24.12.2026 Per 18:00". */
const lessonTime = (at: string): string =>
  `${formatDay(at.slice(0, 10))} ${WEEKDAY.format(new Date(`${at.slice(0, 10)}T00:00:00Z`))} ${hourOf(at)}`;

/** A day some days on. */
const dayAfter = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
/** The Monday of a day's week. */
const mondayOf = (day: string): string =>
  dayAfter(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

/** What a mark or a kept place is called; one with neither waits for its mark. */
const stateText = (status: string | null): string =>
  ATTENDANCE_STATES.find(({ value }) => value === status)?.label ??
  "İşaretlenmedi";

const STATE_TONES: Readonly<Record<string, StatusTone>> = {
  present: "success",
  late: "warning",
  absent: "danger",
  excused: "neutral",
  sick: "neutral",
  enrolled: "info",
  waiting: "warning",
  offered: "warning",
  offer_expired: "neutral",
  cancelled_on_time: "neutral",
  cancelled_late: "danger",
};

export type { BoardLesson };
export { dayAfter, hourOf, lessonTime, mondayOf, STATE_TONES, stateText };

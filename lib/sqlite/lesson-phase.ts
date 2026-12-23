import { instantToZonedTime } from "@handijitcom/date";

/** Where a lesson stands against the clock: only one that is over can have been left open. */
type LessonPhase = "ahead" | "running" | "over";

/** The company's wall time a number of minutes ago, as a lesson's hour is written. */
const wallOf = (now: string, minutes = 0): string => {
  const { date, time } = instantToZonedTime(Date.parse(now) - minutes * 60_000);
  return `${date}T${time.slice(0, 5)}`;
};

/** When a lesson (`s`) ends. */
const ENDS_AT =
  "strftime('%Y-%m-%dT%H:%M', s.starts_at, '+' || s.duration_min || ' minutes')";
/** A lesson's phase at a wall time. */
const phaseSql = (wall: string): string =>
  `CASE WHEN s.starts_at > '${wall}' THEN 'ahead' WHEN ${ENDS_AT} > '${wall}' THEN 'running' ELSE 'over' END`;

export type { LessonPhase };
export { ENDS_AT, phaseSql, wallOf };

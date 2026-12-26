import type { FilterValues } from "@handijitcom/report";

/** Never: the last day of what has none. */
const OPEN = "9999-12-31";

/** The last day a report's period asks about; today when the period goes on. */
const lastDay = (
  { period }: Readonly<Record<string, FilterValues[string]>>,
  today: string
): string => {
  const to = (period as { readonly to?: string | null } | null)?.to ?? today;
  return to < today ? to : today;
};

/** The day a period's rows end with, as it was asked for; never when it goes on. */
const until = ({
  period,
}: Readonly<Record<string, FilterValues[string]>>): string =>
  (period as { readonly to?: string | null } | null)?.to ?? OPEN;

/** A day in SQL (`?1`) and the instants of a row compared with it, as the company's days. */
const writtenBy = (instant: string, day: string): string =>
  `report_day(${instant}) <= ${day}`;

/**
 * Whether a row stood on a day: one written for an earlier day counts from that day, and one taken
 * back or removed since was still there. `gone` is the instant it went, null while it stands.
 */
const stoodOn = (day: string, created: string, gone: string): string =>
  `(${gone} IS NULL OR (${writtenBy(created, day)} AND NOT ${writtenBy(gone, day)}))`;

/** The cancellation (`r`) of an enrolment (`e`) that stood on a day, as SQL that reads `column`. */
const cancelledOn = (day: string, column: string): string =>
  `(SELECT r.${column} FROM membership_refund r LEFT JOIN membership_refund w ON w.id = r.reversed_by
    WHERE r.enrollment_id = e.id AND r.deleted_at IS NULL AND r.refund_on <= ${day} AND ${standingRefund(day)}
    ORDER BY r.id DESC LIMIT 1)`;
/** Whether a cancellation (`r`, the row that took it back is `w`) stood on a day; its twin never does. */
const standingRefund = (day: string): string =>
  `(r.reversed_by IS NULL OR w.id > r.id) AND ${stoodOn(day, "r.created_at", "w.created_at")}`;

/** What of an enrolment (`e`) its own row keeps the past of, besides its freezes by their id. */
type Kept = "ends_on" | "contact_id" | "group_id";

/**
 * What an enrolment (`e`) had on a day: what it had before the first change written after it, else
 * `now`. The row itself keeps it (`past_json`): the journal is packed away in time.
 */
const wasOn = (day: string, what: string, now: string): string =>
  `COALESCE((SELECT COALESCE(j.value ->> '$.was', '') FROM json_each(e.past_json) j
    WHERE j.value ->> '$.what' = ${what} AND NOT ${writtenBy("j.value ->> '$.at'", day)} ORDER BY j.key LIMIT 1), ${now})`;
const keptOn = (day: string, what: Kept): string =>
  wasOn(day, `'${what}'`, `e.${what}`);

/** The last day an enrolment (`e`) had on a day: one moved since had the day it was moved from. */
const endsOnAt = (day: string): string =>
  `COALESCE(NULLIF(${keptOn(day, "ends_on")}, ''), '${OPEN}')`;

export {
  cancelledOn,
  endsOnAt,
  keptOn,
  lastDay,
  OPEN,
  standingRefund,
  stoodOn,
  until,
  wasOn,
  writtenBy,
};

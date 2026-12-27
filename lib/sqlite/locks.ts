import type { Row } from "@handijitcom/data";
import type { DataContext, DataContextOptions } from "@handijitcom/data/sqlite";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";

import { MEMBERSHIP_TABLE } from "./schema";

type WriteGuard = NonNullable<DataContextOptions["beforeWrite"]>;

const GROUP_PERIOD = "(SELECT period_id FROM membership_group WHERE id = ?)";

/** The period a row of these tables belongs to, as SQL over the column it is read from. */
const PERIOD_OF: ReadonlyMap<
  string,
  { readonly column: string; readonly period: string }
> = new Map<string, { readonly column: string; readonly period: string }>([
  [MEMBERSHIP_TABLE.group.name, { column: "period_id", period: "?" }],
  [
    MEMBERSHIP_TABLE.group_member.name,
    {
      column: "group_id",
      period: GROUP_PERIOD,
    },
  ],
  [MEMBERSHIP_TABLE.enrollment.name, { column: "period_id", period: "?" }],
  ...[MEMBERSHIP_TABLE.level_move.name, "assessment_evaluation"].map(
    (table) => [table, { column: "period_id", period: "?" }] as const
  ),
  // A lesson names its group by a plain id: a group's id is no other thing's.
  ...["scheduling_series", "scheduling_session"].map(
    (table) => [table, { column: "group_id", period: GROUP_PERIOD }] as const
  ),
  [
    "scheduling_attendance",
    {
      column: "session_id",
      period: `(SELECT g.period_id FROM membership_group g JOIN scheduling_session s ON s.group_id = g.id WHERE s.id = ?)`,
    },
  ],
]);

/**
 * Invariant 4: the groups of a closed period, who was in them, their enrolments and lessons stay as they were. It stands
 * before every write of the file, so "Geri al" and an import taken back pass it too.
 */
const closedPeriodGuard =
  (
    db: Pick<DataContext["db"], "prepare">,
    { lower }: Pick<LiveProgram, "lower">
  ): WriteGuard =>
  ({ table, row, previous }) => {
    const place = PERIOD_OF.get(table.name);
    if (place === undefined) return;
    for (const each of [row, previous] as readonly (Row | null)[]) {
      const held = each?.[place.column] ?? null;
      if (held === null) continue;
      const closed = db
        .prepare(
          `SELECT 1 FROM membership_period WHERE closed_at IS NOT NULL AND id = ${place.period}`
        )
        .get(held as string);
      if (closed !== undefined)
        throw membershipError(
          "PERIOD_LOCKED",
          `Kapatılmış ${lower("period")} değişmez.`,
          undefined,
          // Which of the locks (the other is the day a till was closed on).
          { lock: "membership_period" }
        );
    }
  };

import type { LiveProgram } from "./live-program";

/**
 * The closed day's lock: a closing stays as it was counted, whoever writes. Its money needs no
 * lock of its own: a till's movement is a ledger row, taken back only by a row of an open day.
 */
const closedDayGuard: WriteGuard = ({ previous, table }) => {
  if (table.name === "treasury_session" && previous?.["status"] === "closed")
    throw membershipError(
      "PERIOD_LOCKED",
      "Bu günün kasası kapandı; kapanmış gün değişmez.",
      undefined,
      { lock: "treasury_session" }
    );
};

/** What stands before every write of the file: a closed period's lock and a closed day's. */
const writeGuard =
  (program: Pick<LiveProgram, "lower">) =>
  (db: Pick<DataContext["db"], "prepare">): WriteGuard => {
    const period = closedPeriodGuard(db, program);
    return (event) => {
      period(event);
      closedDayGuard(event);
    };
  };

/** For two cards made one: a closed period's rows then name the card that stays, nothing else. */
const pastLocks = (data: DataContext): DataContext => ({
  ...data,
  beforeWrite: () => undefined,
});

export { pastLocks, writeGuard };

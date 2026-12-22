import type { Row } from "@handijitcom/data";
import type { DataContext, DataContextOptions } from "@handijitcom/data/sqlite";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";

import { MEMBERSHIP_TABLE } from "./schema";

type WriteGuard = NonNullable<DataContextOptions["beforeWrite"]>;

/** The period a row of these tables belongs to, as SQL over the column it is read from. */
const PERIOD_OF: ReadonlyMap<
  string,
  { readonly column: string; readonly period: string }
> = new Map([
  [MEMBERSHIP_TABLE.group.name, { column: "period_id", period: "?" }],
  [
    MEMBERSHIP_TABLE.group_member.name,
    {
      column: "group_id",
      period: "(SELECT period_id FROM membership_group WHERE id = ?)",
    },
  ],
]);

/**
 * Invariant 4: the groups of a closed period, and who was in them, stay as they were. It stands
 * before every write of the file, so "Geri al" and an import taken back pass it too.
 */
const closedPeriodGuard =
  (db: Pick<DataContext["db"], "prepare">): WriteGuard =>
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
          "Kapatılmış dönem değişmez.",
          undefined,
          // Which of the locks (the other is the day a till was closed on).
          { lock: "membership_period" }
        );
    }
  };

/** For two cards made one: a closed period's rows then name the card that stays, nothing else. */
const pastLocks = (data: DataContext): DataContext => ({
  ...data,
  beforeWrite: () => undefined,
});

export { closedPeriodGuard, pastLocks };

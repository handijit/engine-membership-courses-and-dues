import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const LIB = join(import.meta.dirname, "../../lib");

/** The query texts that read a debt's first day, or the day it was put off to, on their own. */
const ownReadings = (text: string): readonly string[] =>
  [
    ...text
      // The one rule takes the first day beside it, and an order only says which comes before.
      .replaceAll(/dueOnSql\([^)]*\)/gu, "")
      .replaceAll(/ORDER BY[^`]*/gu, "")
      .matchAll(/[^\n]*(?:\bdue_date\b(?!")|\bparty_item_due\b)[^\n]*/gu),
  ].map(([line]) => line.trim());

// `party_open_item.due_date` stays the first day when a debt is put off: what reads it by itself
// calls late what every list says is not.
it("what is due is read through the one rule", () => {
  const files = globSync("{sqlite,shared}/**/*.ts", { cwd: LIB }).filter(
    (name) => name !== join("shared", "due.ts")
  );
  expect(files.length).toBeGreaterThan(100);
  expect(
    files.flatMap((name) =>
      ownReadings(readFileSync(join(LIB, name), "utf8")).map(
        (line) => `${name}: ${line}`
      )
    )
  ).toEqual([]);
});

it.each([
  "`SELECT 1 FROM party_open_item WHERE due_date < ?`",
  "`${owed} AND i.due_date ${clause}`",
  "`SELECT COALESCE(d.due_on, m.due_date) AS dueOn FROM party_movement m`",
  "`LEFT JOIN party_item_due d ON d.movement_id = m.id`",
])("sees one of its own: %s", (query) => {
  expect(ownReadings(query)).toHaveLength(1);
});

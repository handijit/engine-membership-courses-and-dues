import type { DataContext } from "@handijitcom/data/sqlite";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";

/**
 * The name of the live record that already holds what a new or changed one is given and that only
 * one may hold, or null. Asked before the write, so the person reads a sentence under the field
 * and not the database's own fault.
 */
const holderOf = (
  { db }: Pick<DataContext, "db">,
  table: string,
  held: Readonly<Record<string, string | number | null>>,
  /** The record that is being written. */
  except: unknown
): string | null => {
  const columns = Object.keys(held);
  const row = db
    .prepare(
      `SELECT name FROM ${table} WHERE deleted_at IS NULL AND id IS NOT ?
         AND ${columns.map((column) => `${column} IS ?`).join(" AND ")} LIMIT 1`
    )
    .get((except as string | undefined) ?? null, ...Object.values(held)) as
    { name: string } | undefined;
  return row?.name ?? null;
};

/** The code a person gave, refused when another record has it, or the next free one of the series. */
const codeOf = (
  given: string | null,
  next: () => string,
  holder: (code: string) => string | null
): string => {
  if (given === null) {
    let code = next();
    while (holder(code) !== null) code = next();
    return code;
  }
  const name = holder(given);
  if (name !== null)
    throw membershipError(
      "CONFLICT",
      `Bu kod “${name}” kaydında. Başka bir kod yazın.`,
      "code"
    );
  return given;
};

export { codeOf, holderOf };

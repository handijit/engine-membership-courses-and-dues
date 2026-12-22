import type {
  RecordService,
  RecordServiceQuery,
  RecordServiceRow,
} from "@handijitcom/engine-kit";
import { foldTurkish } from "@handijitcom/tr";

/** The name of the record a column refers to, beside its id: `<field>_name` in the row. */
const nameOf = (table: string, id: string): string =>
  `(SELECT n.name FROM ${table} n WHERE n.id = ${id})`;

/** The page a list asks for out of a short list a package answers whole. */
const pageOf = (
  rows: readonly RecordServiceRow[],
  { search, filters, sort, offset, limit }: RecordServiceQuery,
  title: string
): ReturnType<RecordService["list"]> => {
  const words = foldTurkish(search).split(/\s+/).filter(Boolean);
  const found = rows.filter(
    (row) =>
      words.every((word) => foldTurkish(row[title] as string).includes(word)) &&
      Object.entries(filters).every(([id, value]) => row[id] === value)
  );
  const ordered = sort.direction === "desc" ? [...found].reverse() : found;
  return { rows: ordered.slice(offset, offset + limit), total: found.length };
};

/** A day as the user reads it: 22.12.2026. */
const dayText = (day: string): string => day.split("-").reverse().join(".");

export { dayText, nameOf, pageOf };

import type { TestWorld } from "./world";

type Row = Readonly<Record<string, unknown>>;
type Read = <R = Row>(sql: string, ...params: string[]) => R[];

/**
 * What a program keeps. Not among them: data's own tables (the journal and the map of merges tell
 * what was done, so they grow), a search index's pages, and the reminder package's inbox, made
 * again from its rules.
 */
const TABLES_SQL = `SELECT name FROM sqlite_master
  WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%' AND name NOT GLOB 'data_*' AND name NOT GLOB 'sqlite_*'
    AND name NOT GLOB '*_fts_*' AND name <> 'reminder_item'`;

/**
 * Only added to: what is taken back stands there with its opposite, so what counts is what
 * stands, by what it says and not by its own id.
 */
const LEDGER: Readonly<Record<string, string>> = {
  party_movement: `SELECT account_id, date, due_date, kind, side, amount, amount_base, source_type, source_id,
      reference, description FROM party_movement WHERE reversal_of IS NULL AND reversed_by IS NULL`,
  party_allocation: `SELECT al.account_id, al.amount, d.date AS debit_on, d.description AS debit, d.amount AS debit_amount,
      c.date AS credit_on, c.description AS credit, c.amount AS credit_amount
    FROM party_allocation al JOIN party_movement d ON d.id = al.debit_id JOIN party_movement c ON c.id = al.credit_id
    WHERE al.reversal_of IS NULL AND al.reversed_by IS NULL`,
  party_open_item: `SELECT o.account_id, o.open_amount, o.side, o.date, o.due_date, o.kind, m.description FROM party_open_item o
    JOIN party_movement m ON m.id = o.movement_id`,
  party_item_due: `SELECT i.account_id, i.due_on, m.date, m.amount, m.description FROM party_item_due i
    JOIN party_movement m ON m.id = i.movement_id WHERE i.deleted_at IS NULL`,
};

/** A row without what every write of it changes. */
const said = (row: Row): string =>
  JSON.stringify(
    Object.entries(row).filter(
      ([column]) => column !== "version" && column !== "updated_at"
    )
  );

/** What the file says: table → its rows, each under a key. */
type FileState = ReadonlyMap<string, ReadonlyMap<string, string>>;

/** Everything the open file says, for `stateDifferences`. */
const readState = (read: Read): FileState =>
  new Map(
    read<{ name: string }>(TABLES_SQL).map(({ name }) => {
      const ledger = LEDGER[name];
      const rows =
        ledger === undefined
          ? read(`SELECT * FROM ${name}`).map((row): [string, string] => [
              String(row["id"] ?? said(row)),
              said(row),
            ])
          : read(ledger)
              .map(said)
              .sort()
              .map((text, index): [string, string] => [String(index), text]);
      return [name, new Map(rows)];
    })
  );

/** One line per row that is not as it was; a row that came and went again is none. */
const stateDifferences = (
  before: FileState,
  after: FileState
): readonly string[] =>
  [...after].flatMap(([table, rows]) => {
    const were = before.get(table) as ReadonlyMap<string, string>;
    return [...new Set([...were.keys(), ...rows.keys()])].flatMap((key) => {
      const [was, is] = [were.get(key), rows.get(key)];
      if (was === is) return [];
      if (was === undefined && /\["deleted_at","/.test(is as string)) return [];
      return [`${table}: ${was ?? "none"} → ${is ?? "none"}`];
    });
  });

/**
 * Merges two cards of the world's file and takes it back, as the person's page does. Answers what
 * is then not as it was before; empty when every row and balance of both is.
 */
const mergeAndTakeBack = (
  { call, read }: Pick<TestWorld, "call" | "read">,
  { keep, merge }: { readonly keep: string; readonly merge: string }
): readonly string[] => {
  const before = readState(read);
  const [card] = read<{ version: number }>(
    "SELECT version FROM party_contact WHERE id = ?",
    merge
  );
  call("party.duplicates.merge", { keep, merge, version: card?.version });
  call("party.duplicates.unmerge", { merge });
  return stateDifferences(before, readState(read));
};

export type { FileState };
export { mergeAndTakeBack, readState, stateDifferences };

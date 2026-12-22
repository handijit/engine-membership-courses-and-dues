import { createStore } from "@handijitcom/data/sqlite";
import { foldTurkish } from "@handijitcom/tr";
import type { Row } from "@handijitcom/data";
import type { DataContext, SqlValue } from "@handijitcom/data/sqlite";
import type {
  FilterValue,
  RecordService,
  RecordServiceQuery,
  RecordServiceRow,
} from "@handijitcom/engine-kit";
import {
  allOf,
  fieldOf,
  inClause,
  readPage,
  searchClause,
} from "@handijitcom/engine-kit/sqlite";
import type { Clause } from "@handijitcom/engine-kit/sqlite";

import { ENGINE, MEMBERSHIP_TABLE } from "./schema";
import type { MembershipTableName } from "./schema";

/** A filter's column, or its clause. */
type Filters = Readonly<
  Record<string, string | ((value: FilterValue) => Clause)>
>;

/** How a record's rows are read from a table (`t`), the engine's own or a package's. */
type ListingSpec = {
  readonly table: string;
  /** The record's fields as columns, beside the common ones; a function reads them each time. */
  readonly select: string | (() => string);
  /** Joins after `<table> t`. */
  readonly joins?: string;
  /** What every row of the record passes. */
  readonly where?: string;
  readonly booleans?: readonly string[];
  /** The fields read beside the row (its child rows). */
  readonly read?: (row: RecordServiceRow) => Readonly<Record<string, unknown>>;
  readonly sorts?: Readonly<Record<string, string>>;
  readonly filters?: Filters;
  /** The folded search column. Default `t.search`. */
  readonly search?: string;
  /** The order after the one asked for. Default `t.name_sort`. */
  readonly name?: string;
};

type Listing = Pick<RecordService, "list" | "get">;

/** Yes or no as a filter's clause, a list as one of its values; empty when it is not set. */
const flagClause = (column: string, value: FilterValue): Clause =>
  typeof value === "boolean"
    ? { sql: `${column} = ${value ? 1 : 0}`, params: [] }
    : inClause(column, value);

/** A from-to filter's clause, both ends included. */
const rangeClause = (column: string, value: FilterValue): Clause => {
  const { from, to } = value as { from?: SqlValue; to?: SqlValue };
  const ends = [
    ...(from === undefined || from === null ? [] : [[">=", from] as const]),
    ...(to === undefined || to === null ? [] : [["<=", to] as const]),
  ];
  return {
    sql: ends.map(([sign]) => `${column} ${sign} ?`).join(" AND "),
    params: ends.map(([, end]) => end),
  };
};

const listing = (
  { db }: Pick<DataContext, "db">,
  {
    table,
    select,
    joins = "",
    where = "",
    booleans = [],
    read = () => ({}),
    sorts = {},
    filters = {},
    name = "t.name_sort",
    search: searched = "t.search",
  }: ListingSpec
): Listing => {
  const from = `${table} t ${joins}`;
  const columns =
    (): string => `t.id AS id, t.version AS version, t.created_at AS created_at,
    t.updated_at AS updated_at, t.deleted_at AS deleted_at, ${typeof select === "string" ? select : select()}`;
  const live = allOf([
    { sql: "t.deleted_at IS NULL", params: [] },
    { sql: where, params: [] },
  ]);
  const asRow = (raw: RecordServiceRow): RecordServiceRow => {
    const row = {
      ...raw,
      ...Object.fromEntries(booleans.map((field) => [field, raw[field] === 1])),
    };
    return { ...row, ...read(row) };
  };
  return {
    list: ({ search, filters: asked, sort, offset, limit }) => {
      const direction = sort.direction === "desc" ? "DESC" : "ASC";
      const sorted = sorts[sort.field];
      const page = readPage<RecordServiceRow>(db, {
        select: columns(),
        from,
        where: allOf([
          live,
          searchClause(searched, search),
          ...Object.entries(asked).map(([id, value]) => {
            const filter = filters[id] as Filters[string];
            return typeof filter === "string"
              ? flagClause(filter, value)
              : filter(value);
          }),
        ]),
        orderBy:
          sorted === undefined
            ? `${name.replace(/^([^,]+)/, `$1 ${direction}`)}, t.id`
            : `${sorted} ${direction}, ${name}, t.id`,
        offset,
        limit,
      });
      return { rows: page.rows.map(asRow), total: page.total };
    },
    get: (id) => {
      const raw = db
        .prepare(
          `SELECT ${columns()} FROM ${from} WHERE ${live.sql} AND t.id = ?`
        )
        .get(id) as RecordServiceRow | undefined;
      return raw === undefined ? null : asRow(raw);
    },
  };
};

/** A save as a table record's own part sees it. */
type TableChange = {
  /** A field after the save: the value given, else the stored one, else null. */
  readonly value: (field: string) => unknown;
  readonly previous: RecordServiceRow | null;
};

/** A record over one of the engine's tables, whose rules a definition cannot say. */
type TableRecordSpec = Omit<ListingSpec, "table"> & {
  readonly table: MembershipTableName;
  /** The row's columns after a save. */
  readonly write: (change: TableChange) => Row;
  /** Writes what stands beside the row, in the save's transaction. */
  readonly saved?: (id: string, change: TableChange) => void;
  /** Throws when the record is in use. */
  readonly canRemove: (row: RecordServiceRow) => void;
};

/** The record service of one of the engine's tables. */
const tableRecord = (
  data: DataContext,
  { table, write, saved = () => undefined, canRemove, ...spec }: TableRecordSpec
): Required<Omit<RecordService, "undoInsert" | "find">> => {
  const store = createStore(data, MEMBERSHIP_TABLE[table]);
  const { list, get } = listing(data, {
    ...spec,
    table: `${ENGINE.prefix}${table}`,
  });
  return {
    list,
    get,
    save: ({ id, version, values }, previous) => {
      const change = { value: fieldOf(values, previous), previous };
      const row = write(change);
      const savedId = (
        id === null
          ? store.insert(row)
          : store.update(id, version as number, row)
      ).id as string;
      saved(savedId, change);
      return savedId;
    },
    remove: ({ id, version }, previous) => {
      canRemove(previous);
      store.remove(id, version);
    },
    restore: ({ id, version }) => {
      store.restore(id, version);
      return get(id) as RecordServiceRow;
    },
  };
};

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

/**
 * Makes a record's child rows those given, in order: a row whose keys are kept keeps its id, the
 * others are added and removed.
 */
const replaceChildren = (
  data: DataContext,
  table: MembershipTableName,
  parent: Readonly<Record<string, string>>,
  keys: readonly string[],
  rows: readonly Row[]
): void => {
  const store = createStore(data, MEMBERSHIP_TABLE[table]);
  const keyOf = (row: Row): string =>
    keys.map((name) => String(row[name])).join("\u0000");
  const stored = new Map(
    store
      .list({
        where: Object.keys(parent)
          .map((column) => `${column} = ?`)
          .join(" AND "),
        params: Object.values(parent),
      })
      .map((row) => [keyOf(row), row])
  );
  const wanted = new Set(rows.map(keyOf));
  for (const [key, row] of stored)
    if (!wanted.has(key))
      store.remove(row["id"] as string, row["version"] as number);
  for (const row of rows) {
    const kept = stored.get(keyOf(row));
    if (kept === undefined) store.insert({ ...row, ...parent });
    else store.update(kept["id"] as string, kept["version"] as number, row);
  }
};

export type { ListingSpec, TableChange, TableRecordSpec };
export {
  flagClause,
  listing,
  nameOf,
  pageOf,
  rangeClause,
  replaceChildren,
  tableRecord,
};

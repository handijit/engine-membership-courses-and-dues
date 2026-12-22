import { createStore, mergeRecords } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { Row, TableDefinition } from "@handijitcom/data";
import { omit } from "@handijitcom/engine-membership-courses-and-dues";

import { MEMBERSHIP_TABLE, MEMBERSHIP_TABLES } from "./schema";
import type { MembershipTableName } from "./schema";

/** A package's face that moves what it keeps about a merged card (ORTAK section 17). */
type SubjectMover = {
  readonly moveSubject: (type: string, from: string, to: string) => unknown;
};

/** A ledger package's face that moves an account's entries to the account that stays. */
type AccountMover = {
  readonly movePartyAccount: (from: never, to: never) => unknown;
};

/** What a merge of two cards moves. */
type CardMovers = {
  /** Every package with a `moveSubject`, the follow-ups among them. */
  readonly subjects: readonly SubjectMover[];
  /** The packages that keep money by account. */
  readonly accounts: readonly AccountMover[];
};

/** Moves every package's rows of one card's record (`party.contact`, `party.account`, the engine's own). */
type CardMove = (type: string, from: string, to: string) => void;

/**
 * The one place a merge calls the packages from. The movers are read on every call: the party
 * store is made first and the packages over it. A package whose tables are in the chain and whose
 * face is missing here fails the merge test (`auditPartyMerge`).
 */
const createCardMove =
  (movers: () => CardMovers): CardMove =>
  (type, from, to) => {
    const { subjects, accounts } = movers();
    if (type === "party.account")
      for (const mover of accounts)
        mover.movePartyAccount(from as never, to as never);
    for (const mover of subjects) mover.moveSubject(type, from, to);
  };

/** A column naming another table's records. */
type Reference = { readonly table: string; readonly column: string };

/** The columns of these tables that name `target`'s records, by their foreign keys. */
const referencesTo = (
  tables: readonly TableDefinition[],
  target: string
): readonly Reference[] =>
  tables.flatMap((table) =>
    Object.entries(table.columns).flatMap(([column, { references }]) =>
      references === target ? [{ table: table.name, column }] : []
    )
  );

/** The engine's own mover: its rows name the record that stays, each in the journal. */
const moveReferences = (
  data: DataContext,
  references: readonly Reference[],
  from: string,
  to: string
): void => {
  for (const { table, column } of references) {
    const rows = data.db
      .prepare(`SELECT id FROM ${table} WHERE ${column} = ?`)
      .all(from) as { id: string }[];
    for (const { id } of rows) {
      data.db
        .prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`)
        .run(to, id);
      data.journal.append({
        table,
        rowId: id,
        op: "update",
        version: null,
        changes: { [column]: [from, to] },
        reason: null,
      });
    }
  }
};

type StoredRow = Row & { readonly id: string; readonly version: number };

/**
 * The tables where a person stands once per subject: the columns that, with the person, may
 * hold one live row. The two rows of a merged pair are made one, the kept person's staying.
 */
const ONE_PER_PERSON = {
  person: [],
  pickup: ["on_date"],
  invitation: ["subject_type", "subject_id"],
  match_player: ["match_id"],
  meeting_attendee: ["meeting_id", "unit_object_id"],
} as const satisfies Partial<Record<MembershipTableName, readonly string[]>>;

/** What the row that stays takes from the one that goes: only what it does not know. */
const filled = (kept: Row, gone: Row): Row =>
  Object.fromEntries(
    Object.entries(gone).filter(
      ([column, value]) =>
        value !== null && value !== "" && (kept[column] ?? "") === ""
    )
  );

/** The sector's own fields a person's row keeps. */
const fieldsOf = (row: Row): Row =>
  JSON.parse(row["fields_json"] as string) as Row;

/** One row of two: what stays says all it can, and what named the other names it. */
const joinRows = (
  data: DataContext,
  table: MembershipTableName,
  kept: StoredRow,
  gone: StoredRow,
  patch: Row
): void => {
  const definition = MEMBERSHIP_TABLE[table];
  if (Object.keys(patch).length > 0)
    createStore(data, definition).update(kept.id, kept.version, patch);
  mergeRecords(data, {
    table: definition,
    fromId: gone.id,
    toId: kept.id,
    references: referencesTo(MEMBERSHIP_TABLES, definition.name),
  });
};

/** Both people's stays are one person's now: those in one group that touch become one stay. */
const joinMemberships = (data: DataContext, from: string, to: string): void => {
  const store = createStore(data, MEMBERSHIP_TABLE.group_member);
  const of = (contact: string, more = ""): StoredRow[] =>
    store.list({
      where: `contact_id = ?${more}`,
      params: [contact],
      orderBy: "starts_on",
    }) as StoredRow[];
  for (const { id, version } of of(from))
    store.update(id, version, { contact_id: to });
  const LAST = "9999-12-31";
  const endOf = (row: StoredRow): string => (row["ends_on"] as string) ?? LAST;
  const last = new Map<string, StoredRow>();
  for (const row of of(to, " AND makeup = 0")) {
    const group = row["group_id"] as string;
    const before = last.get(group);
    if (before === undefined || (row["starts_on"] as string) > endOf(before)) {
      last.set(group, row);
      continue;
    }
    const end = endOf(before) > endOf(row) ? endOf(before) : endOf(row);
    joinRows(data, "group_member", before, row, {
      ends_on: end === LAST ? null : end,
    });
    last.set(group, store.get(before.id) as StoredRow);
  }
};

/** The engine's rows of two people who are one: joined where one is enough, the rest moved. */
const mergePeople = (data: DataContext, from: string, to: string): void => {
  for (const [table, subject] of Object.entries(ONE_PER_PERSON) as [
    keyof typeof ONE_PER_PERSON,
    readonly string[],
  ][]) {
    const store = createStore(data, MEMBERSHIP_TABLE[table]);
    const of = (contact: string): StoredRow[] =>
      store.list({
        where: "contact_id = ?",
        params: [contact],
      }) as StoredRow[];
    const kept = of(to);
    for (const gone of of(from)) {
      const twin = kept.find((row) =>
        subject.every((column) => row[column] === gone[column])
      );
      if (twin === undefined) continue;
      const patch = omit(filled(twin, gone), "fields_json");
      joinRows(data, table, twin, gone, {
        ...patch,
        ...(table === "person"
          ? {
              fields_json: {
                ...filled({}, fieldsOf(gone)),
                ...filled({}, fieldsOf(twin)),
              },
            }
          : {}),
      });
    }
  }
  joinMemberships(data, from, to);
  moveReferences(
    data,
    referencesTo(MEMBERSHIP_TABLES, "party_contact"),
    from,
    to
  );
};

export type { CardMove, CardMovers };
export {
  createCardMove,
  mergePeople,
  moveReferences,
  ONE_PER_PERSON,
  referencesTo,
};

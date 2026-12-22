import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";

import { MEMBERSHIP_TABLE } from "./schema";
import type { MembershipTableName } from "./schema";

/**
 * Takes a row of the engine's own ledgers back: its twin is written and each names the other, so
 * neither counts and both stay to be read.
 */
const takeBackRow = (
  data: DataContext,
  table: MembershipTableName,
  id: string
): void => {
  const definition = MEMBERSHIP_TABLE[table];
  const store = createStore(data, definition);
  const row = store.require(id) as Readonly<Record<string, unknown>>;
  const twin = store.insert({
    ...Object.fromEntries(
      Object.keys(definition.columns).map((column) => [column, row[column]])
    ),
    reversed_by: id,
  });
  store.link(id, "reversed_by", twin["id"] as string);
};

export { takeBackRow };

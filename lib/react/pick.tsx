import { DataTable, SearchField, TableCheckbox } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { DRAWN_ROWS, RowCount, useDrawn } from "./kit";

/** A list longer than this is searched. */
const SEARCHED = 20;

/** Rows of a preview each taken in or left out, all of them in at first. */
const PickTable = <Item,>({
  label,
  rows,
  keyOf,
  nameOf,
  left,
  onChange,
  columns,
  emptyMessage,
  searchLabel = "Ad",
}: {
  readonly label: string;
  readonly rows: readonly Item[];
  readonly keyOf: (row: Item) => string;
  /** What a row is found by. */
  readonly nameOf: (row: Item) => string;
  /** The keys left out. */
  readonly left: ReadonlySet<string>;
  readonly onChange: (left: ReadonlySet<string>) => void;
  readonly columns: readonly DataTableColumn<Item>[];
  readonly emptyMessage: string;
  /** What the search looks in, when a row is found by more than a name. */
  readonly searchLabel?: string;
}): ReactElement => {
  const [search, setSearch] = useState("");
  const { drawn, more } = useDrawn(search);
  const found = rows.filter((row) =>
    nameOf(row).toLocaleLowerCase("tr").includes(search.toLocaleLowerCase("tr"))
  );
  const isAll = left.size === 0 && rows.length > 0;
  return (
    <div className="hd-membership-stack">
      {rows.length > SEARCHED && (
        <SearchField
          label={`${searchLabel} ara`}
          placeholder={searchLabel}
          query={search}
          onQueryChange={setSearch}
        />
      )}
      <DataTable<Item>
        label={label}
        rows={found.slice(0, drawn)}
        getRowKey={keyOf}
        emptyMessage={emptyMessage}
        columns={[
          {
            key: "pick",
            title: "Seç",
            label: (
              <TableCheckbox
                label="Hepsini seç"
                checked={isAll}
                disabled={rows.length === 0}
                isIndeterminate={!isAll && left.size < rows.length}
                onChange={() =>
                  onChange(isAll ? new Set(rows.map(keyOf)) : new Set())
                }
              />
            ),
            isAlwaysVisible: true,
            render: (row) => (
              <TableCheckbox
                label={`${nameOf(row)} seçili`}
                checked={!left.has(keyOf(row))}
                onChange={() => {
                  const next = new Set(left);
                  if (!next.delete(keyOf(row))) next.add(keyOf(row));
                  onChange(next);
                }}
              />
            ),
          },
          ...columns,
        ]}
      />
      {found.length > DRAWN_ROWS && (
        <RowCount
          drawn={Math.min(drawn, found.length)}
          total={found.length}
          onMore={more}
        />
      )}
      {found.slice(drawn).some((row) => !left.has(keyOf(row))) && (
        <p className="hd-membership-note">Görünmeyenler de seçili.</p>
      )}
    </div>
  );
};

export { PickTable };

import { LIST_ROWS, ListCount } from "@handijitcom/app-kit/program-react";
import {
  DataTable,
  formatNumber,
  SearchField,
  TableCheckbox,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useDrawn } from "./kit";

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
  const isIn = (row: Item): boolean => !left.has(keyOf(row));
  // The box over the column is about what the search found, drawn or not; the rest stays as it is.
  const isAll = found.length > 0 && found.every(isIn);
  const all = (): void => {
    const next = new Set(left);
    for (const row of found)
      if (isAll) next.add(keyOf(row));
      else next.delete(keyOf(row));
    onChange(next);
  };
  const seen = found.slice(0, drawn);
  const chosen = rows.filter(isIn).length;
  const unseen = chosen - seen.filter(isIn).length;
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
        rows={seen}
        getRowKey={keyOf}
        emptyMessage={emptyMessage}
        columns={[
          {
            key: "pick",
            title: "Seç",
            label: (
              <TableCheckbox
                label={
                  search === "" ? "Hepsini seç" : "Bulunanların hepsini seç"
                }
                checked={isAll}
                disabled={found.length === 0}
                isIndeterminate={!isAll && found.some(isIn)}
                onChange={all}
              />
            ),
            isAlwaysVisible: true,
            render: (row) => (
              <TableCheckbox
                label={`${nameOf(row)} seçili`}
                checked={isIn(row)}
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
      {found.length > LIST_ROWS && (
        <ListCount
          list={{
            data: { rows: seen, total: found.length },
            ...(seen.length < found.length ? { more } : {}),
          }}
        />
      )}
      {rows.length > SEARCHED && (
        <p className="hd-membership-note">
          {`${formatNumber(chosen)} kayıt seçili${unseen === 0 ? "" : `, ${formatNumber(unseen)} tanesi şu an listede görünmüyor`}.`}
        </p>
      )}
    </div>
  );
};

export { PickTable };

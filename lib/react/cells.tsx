import { useProgramRecordCells } from "@handijitcom/app-kit/program-react";
import { RecordLink } from "@handijitcom/ui";
import type { DataTableColumn, DataTableReadOnlyReason } from "@handijitcom/ui";

import { useState } from "react";

import { useEngine } from "./kit";
import type { Row } from "./kit";

type RecordColumnOptions<Item = Row> = {
  /** Opens a row: what it is called is the link to it. */
  readonly onOpen?: ((row: Item) => void) | undefined;
  /** A press on a row does something else than open it (an expense is taken back): no link then. */
  readonly isAct?: boolean;
  /** Why no cell is edited (issued invoices, what the till holds). */
  readonly closed?: DataTableReadOnlyReason;
  /** Whether a row's cell of the record's field is open; every one is without it. */
  readonly isOpen?: (row: Item, field: string) => boolean;
  /** A cell was saved: the rows are read again. `saved` is the record as it is now. */
  readonly onChanged: (saved: Readonly<Record<string, unknown>>) => void;
};

type CardRow = Readonly<Record<string, unknown>> & { readonly id: string };

/** Any record, for a table over none: the hook of the cells is always called. */
const ANY_RECORD = "contact";

/**
 * A table's columns as the record says them (TASARIM section 6): what is typed by hand is edited
 * in its cell, checked and saved as the record's form is; the rest says why it is not, and what a
 * row is called opens it.
 */
const useRecordColumns = (
  record: string | undefined,
  columns: readonly DataTableColumn<Row>[],
  { closed, isAct = false, isOpen, onChanged, onOpen }: RecordColumnOptions
): DataTableColumn<Row>[] => {
  const { recordOf } = useEngine();
  const cells = useProgramRecordCells<Row>(record ?? ANY_RECORD, { onChanged });
  const fields = record === undefined ? {} : (recordOf(record)?.fields ?? {});
  const named = columns.find(({ isAlwaysVisible }) => isAlwaysVisible === true);
  return columns.map((column) => {
    if (column.srLabel !== undefined) return column;
    if (column === named && onOpen !== undefined && !isAct)
      return {
        ...column,
        readOnly: "page",
        render: (row, index) => {
          const said = column.render?.(row, index);
          return typeof said === "string" && said !== "" ? (
            <RecordLink onOpen={() => onOpen(row)}>{said}</RecordLink>
          ) : (
            said
          );
        },
      };
    if (column.edit !== undefined || column.readOnly !== undefined)
      return column;
    if (closed !== undefined) return { ...column, readOnly: closed };
    // What the list answers beside the record's fields is worked out by the engine.
    if (!(column.key in fields)) return { ...column, readOnly: "computed" };
    const { edit, readOnly } = cells(column.key);
    if (edit === undefined) return { ...column, readOnly };
    return {
      ...column,
      edit: {
        draw: (slot) =>
          isOpen?.(slot.row, column.key) === false
            ? slot.render(slot.row)
            : edit.draw(slot),
      },
    };
  });
};

/** What a cell over another record's card needs of the table's row. */
type CardCell<Item> = {
  /** The card the value stands on; null for a row that has none. */
  readonly of: (row: Item) => string | null;
  /** The value as the table shows it. */
  readonly value: (row: Item) => unknown;
};

/**
 * Cells over another record's field (the phone in a group's table, a flat's land share in the
 * roll): checked and saved as that record's own form does, unless it was changed there meanwhile.
 */
const useCardCells = (
  record: string,
  onChanged: () => void
): (<Item extends object>(
  field: string,
  cell: CardCell<Item>
) => Pick<DataTableColumn<Item>, "edit">) => {
  const cells = useProgramRecordCells<CardRow>(record, { onChanged });
  // One card row for each of the table's: a cell keeps what it saved for as long as its row lives.
  const [known] = useState(() => new WeakMap<object, Map<string, CardRow>>());
  const cardOf = <Item extends object>(
    row: Item,
    field: string,
    { of, value }: CardCell<Item>
  ): CardRow | null => {
    const id = of(row);
    if (id === null) return null;
    const cards = known.get(row) ?? new Map<string, CardRow>();
    known.set(row, cards);
    const card = cards.get(field) ?? { id, [field]: value(row) };
    cards.set(field, card);
    return card;
  };
  return (field, cell) => {
    const { edit } = cells(field);
    if (edit === undefined)
      throw new Error(`"${record}.${field}" is not edited in a cell`);
    return {
      edit: {
        draw: ({ isTabStop, headingId, label, render, row }) => {
          const card = cardOf(row, field, cell);
          return card === null
            ? render(row)
            : edit.draw({
                isTabStop,
                headingId,
                label,
                row: card,
                render: () => render(row),
              });
        },
      },
    };
  };
};

export type { RecordColumnOptions };
export { useCardCells, useRecordColumns };

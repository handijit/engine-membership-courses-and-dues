import {
  carryMapping,
  detectHeaderRow,
  headersOf,
  suggestMapping,
  toHeaderMapping,
} from "@handijitcom/data";
import type { ColumnMapping, ImportField, WireCell } from "@handijitcom/data";
import { createImportProfiles } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";

type Cells = readonly (readonly WireCell[])[];

/** A file's columns told apart, before its rows are read. */
type SheetColumns = {
  /** The place of the row the headers are in. */
  readonly header: number;
  readonly headers: readonly string[];
  readonly mapping: ColumnMapping;
  /** The columns of last time fit this file: nothing is left to ask. */
  readonly isRemembered: boolean;
};

type SheetFiles = {
  /** The columns as given; else those used last for the sender, else what the headers say. */
  readonly columns: (
    sender: string,
    rows: Cells,
    fields: readonly ImportField[],
    given?: ColumnMapping
  ) => SheetColumns;
  readonly remember: (
    sender: string,
    columns: Pick<SheetColumns, "headers" | "mapping">
  ) => void;
};

/** Rows looked at for the headers: a file may write a name and dates above them. */
const SAMPLE_ROWS = 40;

/** Files of one kind that come again and again from the same senders, each with columns of its own. */
const createSheetFiles = (
  data: DataContext,
  {
    kind,
    isMapped,
  }: {
    readonly kind: string;
    /** Whether the columns say enough to read a row. */
    readonly isMapped: (mapping: ColumnMapping) => boolean;
  }
): SheetFiles => {
  const profiles = createImportProfiles(data);
  const profileOf = (sender: string) =>
    profiles.list(kind).find(({ name }) => name === sender);
  return {
    columns: (sender, rows, fields, given) => {
      const sample = rows
        .slice(0, SAMPLE_ROWS)
        .map((row) => row.map((cell) => (cell === null ? "" : String(cell))));
      const header = detectHeaderRow(sample, fields);
      const headers = headersOf(sample, header);
      const kept = profileOf(sender)?.settings.mapping;
      const mapping =
        given ??
        (kept === undefined
          ? suggestMapping(headers, fields)
          : carryMapping(kept, headers, fields));
      return {
        header,
        headers,
        mapping,
        isRemembered:
          given === undefined && kept !== undefined && isMapped(mapping),
      };
    },
    remember: (sender, { headers, mapping }) => {
      const known = profileOf(sender);
      const settings = {
        format: "sheet" as const,
        sheet: null,
        headerRow: null,
        delimiter: null,
        fixedWidth: null,
        mapping: toHeaderMapping(mapping, headers),
      };
      if (known === undefined) profiles.save({ kind, name: sender, settings });
      else profiles.update(known.id, known.version, { settings });
    },
  };
};

export type { Cells, SheetColumns };
export { createSheetFiles };

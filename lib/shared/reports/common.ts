import { countedMovementSql, takesBackSql } from "@handijitcom/domain-treasury";
import type { ReportColumn, ReportFilter } from "@handijitcom/report";

import type { ProgramFace } from "../program";

/** What the reports are written with: the program's words, and today where a report asks it. */
type ReportWords = {
  /** Whose reports they are: what it has decides which of them it shows. */
  readonly face: Pick<
    ProgramFace,
    "certificateKinds" | "hasRights" | "isModuleOn" | "menu" | "records"
  >;
  readonly term: (key: string) => string;
  readonly today: () => string;
  /** Works out the next days of the maintenance plans (`plans.settle`), before a report reads them. */
  readonly settlePlans: () => unknown;
  /** Which event a row of the journal is, as SQL: data's `journalEventSql`, which only the data process has. */
  readonly journalEvent: string;
  /**
   * The journal's older rows, which data packs out of its table (`packedEntries`): those of these
   * tables written from one instant until another, as a JSON list of `[seq, at, table, op, row, reason]`.
   */
  readonly journalPacked: (asked: {
    readonly tables: readonly string[];
    readonly from: string;
    readonly until: string;
    readonly without: readonly string[];
  }) => string;
};

/**
 * The movements a day or a period counts (`t`), each with the one it takes back (`o`): money taken
 * back later came in on its own day and went out on that one. `MONEY_KIND` and `MONEY_ITEM` are
 * what it was, for either; the sign of its amount says which way it went.
 */
const MONEY_ROWS = `treasury_movement t LEFT JOIN treasury_movement o ON o.id = ${takesBackSql("t")}`;
const MONEY_KIND = "COALESCE(o.kind, t.kind)";
const MONEY_ITEM = "COALESCE(o.category_id, t.category_id)";
const COUNTED = `t.deleted_at IS NULL AND ${countedMovementSql("t")}`;

/** Money of an item (`t`) that stands now, whatever the day: one taken back since is not of it. */
const LIVE_MONEY = `t.kind IN ('income', 'expense') AND t.deleted_at IS NULL AND t.reversal_of IS NULL AND t.reversed_by IS NULL
  AND NOT EXISTS (SELECT 1 FROM treasury_movement k WHERE k.kind = 'adjustment'
    AND k.document_ref_type = 'treasury.movement' AND k.document_ref_id = t.id)`;

const lower = (text: string): string => text.toLocaleLowerCase("tr");

/** The phone of a contact as it is dialled here: "0532 700 10 01"; one from abroad as it is. */
const phoneOf = (contact: string): string => {
  const at = (from: number, size: number): string =>
    `substr(${contact}.phone_e164, ${String(from)}, ${String(size)})`;
  return `CASE WHEN ${contact}.phone_e164 LIKE '+90__________'
    THEN '0' || ${at(4, 3)} || ' ' || ${at(7, 3)} || ' ' || ${at(10, 2)} || ' ' || ${at(12, 2)}
    ELSE COALESCE(${contact}.phone_e164, '') END`;
};

/** Amounts: whole and summed under the table. */
const money = (key: string, label: string): ReportColumn => ({
  key,
  label,
  kind: "money",
  total: "sum",
  sort: true,
});
const count = (key: string, label: string): ReportColumn => ({
  key,
  label,
  kind: "integer",
  total: "sum",
  sort: true,
});
/** The days asked about; a report of years of rows opens with this month. */
const during = (column = "date", label = "Tarih"): ReportFilter => ({
  key: "period",
  label,
  type: "dateRange",
  column,
  default: "month",
});
const byName: ReportFilter = {
  key: "search",
  label: "Ara",
  type: "search",
  column: "search",
};
/** A code as its label, in SQL. */
const labelled = (
  column: string,
  values: readonly { readonly value: string; readonly label: string }[]
): string =>
  `CASE ${column} ${values
    .map(
      ({ value, label }) =>
        `WHEN '${value}' THEN '${label.replaceAll("'", "''")}'`
    )
    .join(" ")} ELSE COALESCE(${column}, '') END`;

export type { ReportWords };
export {
  phoneOf,
  byName,
  count,
  COUNTED,
  during,
  labelled,
  LIVE_MONEY,
  lower,
  money,
  MONEY_ITEM,
  MONEY_KIND,
  MONEY_ROWS,
};

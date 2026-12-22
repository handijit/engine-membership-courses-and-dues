import type { ReportColumn, ReportFilter } from "@handijitcom/report";

/** What the reports are written with: the program's words, and today where a report asks it. */
type ReportWords = {
  readonly term: (key: string) => string;
  readonly today: () => string;
};

/** Money of an item (`t`) that was not taken back since. */
const LIVE_MONEY = `t.kind IN ('income', 'expense') AND t.deleted_at IS NULL AND t.reversal_of IS NULL AND t.reversed_by IS NULL
  AND NOT EXISTS (SELECT 1 FROM treasury_movement k WHERE k.kind = 'adjustment'
    AND k.document_ref_type = 'treasury.movement' AND k.document_ref_id = t.id)`;

const lower = (text: string): string => text.toLocaleLowerCase("tr");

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
export { byName, count, during, labelled, LIVE_MONEY, lower, money };

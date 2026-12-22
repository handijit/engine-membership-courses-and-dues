import type { ReportColumn, ReportFilter } from "@handijitcom/report";

/** What the reports are written with: the program's words, and today where a report asks it. */
type ReportWords = {
  readonly term: (key: string) => string;
  readonly today: () => string;
};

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
const optionsOf = (
  values: readonly { readonly value: string; readonly label: unknown }[],
  term: ReportWords["term"]
): { value: string; label: string }[] =>
  values.map(({ value, label }) => ({
    value,
    label:
      typeof label === "string"
        ? label
        : term((label as { term: string }).term),
  }));
/** A code as its label, in SQL. */
const labelled = (
  column: string,
  values: readonly { readonly value: string; readonly label: unknown }[],
  term: ReportWords["term"]
): string =>
  `CASE ${column} ${optionsOf(values, term)
    .map(
      ({ value, label }) =>
        `WHEN '${value}' THEN '${label.replaceAll("'", "''")}'`
    )
    .join(" ")} ELSE COALESCE(${column}, '') END`;

export type { ReportWords };
export { byName, count, during, labelled, lower, money, optionsOf };

// A past day's report is the report of a file that knows nothing of the days after it.
import { membershipReports } from "@handijitcom/engine-membership-courses-and-dues";
import type { ReportDefinition } from "@handijitcom/report";

import type { Club } from "./club";

/** Reports that ask for a day and still show what is there now, each with why. */
const SHOWS_NOW: Readonly<Record<string, string>> = {
  "attendance-money": "the period is the month of the marks, not a day",
  "lead-conversion": "the leads of a month, whenever they enrolled",
  certificates: "the period picks by the giving; one cancelled says so",
  resolutions: "the period picks by the meeting, not a day",
  faults: "the period picks by the opening, not a day",
  "equipment-held": "the period picks by the giving, not a day",
  "match-budget": "what is spent on a match is that match's, whenever paid",
  "rights-left": "the day is the rights' last day",
  journal: "a line names its record as it is called now",
};
/** Money or a debt taken back later: the owner is asked on which day it is shown. */
const MONEY_TAKEN_BACK: ReadonlySet<string> = new Set([
  "debtors",
  "payments",
  "income-and-expense",
  "charges-and-payments",
  "expense-shares",
]);

const isDated = ({ filters = [] }: ReportDefinition): boolean =>
  filters.some(({ type }) => type === "date" || type === "dateRange");
const REPORTS = membershipReports({
  settlePlans: () => 0,
  term: (key) => key,
  today: () => "2026-12-22",
}).filter((report) => isDated(report) && !(report.id in SHOWS_NOW));
const DATED = REPORTS.filter(({ id }) => !MONEY_TAKEN_BACK.has(id));
/** Who owed what: a day gone by keeps it as long as no debt is taken back. */
const DEBTORS = REPORTS.filter(({ id }) => id === "debtors");
const FIRST_DAY = "2026-01-01";

type Readings = Readonly<Record<string, readonly string[]>>;

/** Every row of the reports as it reads on `day`, by the report's id. */
const reportsOn = (
  { call }: Pick<Club, "call">,
  day: string,
  reports = DATED
): Readings =>
  Object.fromEntries(
    reports.map(({ filters = [], id }) => [
      id,
      call<{ rows: { values: object }[] }>("dashboard.report.page", {
        id,
        request: {
          filters: Object.fromEntries(
            filters
              .filter(({ type }) => type === "date" || type === "dateRange")
              .map(({ key, type }): [string, unknown] => [
                key,
                type === "date" ? day : { from: FIRST_DAY, to: day },
              ])
          ),
          limit: 500,
          grouping: null,
        },
      })
        .rows.map(({ values }) => JSON.stringify(values))
        .sort(),
    ])
  );

export { DATED, DEBTORS, reportsOn };

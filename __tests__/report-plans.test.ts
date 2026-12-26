// What a report reads as it opens, in a book of any size: `scale.test.ts` says how long it takes, and
// runs only when asked for. Guards: the handover added a till's balance up from its whole history,
// the budget read every collection, the journal looked up each row it sorted.
import { journalEventSql } from "@handijitcom/data/sqlite";
import { membershipReports } from "@handijitcom/engine-membership-courses-and-dues";
import { initialValues } from "@handijitcom/report";
import type { ReportDefinition } from "@handijitcom/report";
import { expect, it } from "vitest";

import { openClub, TODAY } from "./support/club";
import { WHOLE } from "./support/programs";

const REPORTS = membershipReports({
  face: WHOLE,
  today: () => TODAY,
  settlePlans: () => 0,
  journalEvent: journalEventSql(),
  journalPacked: () => "[]",
});

/** The steps SQLite takes for a report as it opens. */
const planOf = (id: string): string => {
  const report = REPORTS.find((each) => each.id === id) as ReportDefinition;
  const { source } = report;
  const { sql, params = [] } =
    typeof source === "string"
      ? { sql: source }
      : source(initialValues(report, TODAY));
  return openClub()
    .engine()
    .data.db.prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .all(...(params as string[]))
    .map((step) => (step as { detail: string }).detail)
    .join("\n");
};

it("the handover takes a till's balance as the treasury keeps it", () => {
  expect(planOf("building-handover")).not.toMatch(
    /treasury_movement_account_idx/
  );
});

it("the budget reads the money of its items alone", () => {
  const plan = planOf("budget");
  expect(plan).toContain("SEARCH t USING INDEX treasury_movement_category_idx");
  expect(plan).not.toContain("SCAN t\n");
});

it("what was charged and collected is added up from the index of days", () => {
  const plan = planOf("charges-and-payments");
  expect(plan).toContain("party_movement_day_idx");
  expect(plan).toContain("party_movement_reversal_idx");
  expect(plan).not.toMatch(/SCAN [mo]$/m);
});

it("the journal finds its rows in the index alone", () => {
  expect(planOf("journal")).toContain(
    "SEARCH data_journal USING COVERING INDEX data_journal_time_idx"
  );
});

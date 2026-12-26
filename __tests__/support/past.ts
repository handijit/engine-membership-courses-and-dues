// A past day's report is the report of a file that knows nothing of the days after it.
import { journalEventSql, packJournal } from "@handijitcom/data/sqlite";
import { membershipReports } from "@handijitcom/engine-membership-courses-and-dues";
import { expect } from "vitest";
import type { ReportDefinition } from "@handijitcom/report";

import type { Club } from "./club";
import { WHOLE } from "./programs";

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

const isDated = ({ filters = [] }: ReportDefinition): boolean =>
  filters.some(({ type }) => type === "date" || type === "dateRange");
const EVERY = membershipReports({
  settlePlans: () => 0,
  journalEvent: journalEventSql(),
  journalPacked: () => "[]",
  face: WHOLE,
  today: () => "2026-12-22",
}).filter(isDated);
const DATED = EVERY.filter(({ id }) => !(id in SHOWS_NOW));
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

/** Every entry of the journal so far packed out of its table, as a program at rest does with old ones. */
const pack = ({ engine, read }: Pick<Club, "engine" | "read">): void => {
  const { data, db } = engine();
  db.transaction(() => {
    // The newest block is never packed: what fills it is of no table a report knows.
    for (let index = 0; index < 2_000; index += 1)
      data.journal.event({ type: "test.filler", table: "test", rowId: "0" });
  });
  packJournal(db.raw, db.transaction, { before: "9999-12-31", limit: 1_000 });
  expect(
    read(
      "SELECT COUNT(*) AS count FROM data_journal WHERE table_name <> 'test'"
    )
  ).toEqual([{ count: 0 }]);
};

/** The days read as they did when each was over, and all the same once the journal is packed away. */
const expectSame = (
  club: Pick<Club, "call" | "engine" | "read">,
  said: readonly { readonly day: string; readonly reports: Readings }[]
): void => {
  for (const { day, reports } of said)
    expect(reportsOn(club, day), day).toEqual(reports);
  const now = said.map(({ day }) => reportsOn(club, day, EVERY));
  pack(club);
  for (const [index, { day }] of said.entries())
    expect(reportsOn(club, day, EVERY), day).toEqual(now[index]);
};

export { DATED, expectSame, pack, reportsOn };

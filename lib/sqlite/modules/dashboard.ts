import { journalEventSql } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";
import {
  activePeople,
  CONTACT,
  membershipReports,
  REPORT_GROUPS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { reportOutput } from "@handijitcom/report/print";
import {
  createReportOperations,
  registerReportFunctions,
} from "@handijitcom/report/sqlite";

import { DUE_BY } from "../account";
import { nothing } from "../input";
import type { MembershipWorld } from "../world";

/** `dashboard`: Bugün's figures and Raporlar, each report as a page, a printout and an Excel file. */
const dashboardModule = ({
  clock,
  db,
  definition,
  hooks,
  operations,
  outputs,
  program,
  record,
  services: { assets, party, tasks },
}: MembershipWorld): OperationTable => {
  registerReportFunctions(db.raw);
  const reports = createReportOperations({
    db: db.raw,
    // Built when asked: the words are those of the kind chosen at the first start.
    definitions: () =>
      membershipReports({
        term: program.term,
        today: clock.today,
        settlePlans: assets.plans.settle,
        journalEvent: journalEventSql(),
      }),
    groups: REPORT_GROUPS,
    isModuleOn: program.isModuleOn,
    today: clock.today,
    now: clock.now,
  });
  outputs.register(reportOutput(reports));
  return operationTable(operations, "dashboard", {
    ...reports.operations,
    /** The boxes of Bugün and what waits there, from every module that has something waiting. */
    "dashboard.tiles": operation({
      input: nothing,
      run: () => {
        const today = clock.today();
        const count = (sql: string): number =>
          (db.raw.prepare(sql).get() as { count: number }).count;
        return {
          day: today,
          people: record(CONTACT.id).list({
            search: "",
            filters: activePeople(definition.roles),
            sort: { field: "name", direction: "asc" },
            offset: 0,
            limit: 1,
          }).total,
          groups: count(
            "SELECT COUNT(*) AS count FROM membership_group WHERE deleted_at IS NULL AND status = 'open'"
          ),
          receivables: party.ledger.receivables({ today, dueBy: DUE_BY }),
          tasks: tasks.listTasks({
            status: "open",
            dueBefore: addDays(today, 1),
            offset: 0,
            limit: 1,
          }).total,
          waiting: hooks.waiting.flatMap((source) => source()),
        };
      },
    }),
  });
};

export { dashboardModule };

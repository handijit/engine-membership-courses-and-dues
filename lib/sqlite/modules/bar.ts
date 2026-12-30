import {
  activePeople,
  CONTACT,
  DUE,
  DUE_BY,
  ENROLLMENT,
  FAULT,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { BarFigureId } from "@handijitcom/engine-membership-courses-and-dues";
import type { RecordService } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { AttendanceBook } from "../attendance-book";
import type { Handover } from "../handover";
import { nothing } from "../input";
import type { MembershipWorld } from "../world";

/** `dashboard.bar`: the figures under every page, each what the list it opens says. */
const barModule = (
  world: MembershipWorld,
  {
    book,
    handover,
  }: { readonly book: AttendanceBook; readonly handover: Handover }
): OperationTable => {
  const { clock, data, definition, operations, program, record, services } =
    world;
  const { party, treasury } = services;
  const first = { search: "", offset: 0, limit: 1 };
  const count = (
    id: string,
    filters: Parameters<RecordService["list"]>[0]["filters"]
  ) =>
    record(id).list({
      ...first,
      filters,
      sort: { field: "", direction: "asc" },
    }).total;
  const held = (kind: "cash" | "bank"): number =>
    treasury
      .listAccounts({ kind })
      .reduce((sum, { balance }) => sum + balance, 0);
  const read: Readonly<Record<BarFigureId, () => number>> = {
    active: () => count(CONTACT.id, activePeople(definition.roles)),
    ending: () => count(ENROLLMENT.id, { ending: true }),
    lessons: () => book.sessions({ ...first, view: "today" }).total,
    arrived: () => handover.day({ ...first, view: "arrived" }).total,
    absent: () => handover.day({ ...first, view: "absent" }).total,
    faults: () => count(FAULT.id, { status: ["open"] }),
    receivable: () =>
      party.ledger.receivables({ today: clock.today(), dueBy: DUE_BY }).amount,
    overdue: () =>
      (
        data.db
          .prepare(
            `SELECT COALESCE(SUM(${DUE.open}), 0) AS late FROM ${DUE.from} JOIN party_account a ON a.id = o.account_id
             WHERE o.side = 'debit' AND a.deleted_at IS NULL AND ${DUE.day} < ?`
          )
          .get(clock.today()) as { late: number }
      ).late,
    cash: () => held("cash"),
    bank: () => held("bank"),
  };
  return operationTable(operations, "dashboard", {
    "dashboard.bar": operation({
      input: nothing,
      run: () =>
        Object.fromEntries(
          program.face().bar.map((id) => [id, read[id]()])
        ) as Readonly<Record<string, number>>,
    }),
  });
};

export { barModule };

import {
  activePeople,
  BAR_FIGURES,
  defineMembershipProgram,
  MENU_ITEMS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { BarFigureId } from "@handijitcom/engine-membership-courses-and-dues";
import { describe, expect, it } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import { openClub, TODAY } from "../support/club";
import type { Club } from "../support/club";

const ALL = Object.keys(BAR_FIGURES) as BarFigureId[];
type Figures = Readonly<Partial<Record<BarFigureId, number>>>;
type Listed = { readonly total: number };

/** What the list a figure opens says of itself. */
const listed = (club: Club): Readonly<Record<BarFigureId, () => number>> => {
  const total = (channel: string, input: Record<string, unknown>): number =>
    club.call<Listed>(channel, { search: "", offset: 0, limit: 500, ...input })
      .total;
  const debts = (tab: string, column: string): number =>
    club
      .page("party.account", { filters: { [tab]: true }, limit: 500 })
      .rows.reduce((sum, row) => sum + Number(row[column]), 0);
  const held = (kind: string): number =>
    club
      .page("treasury.account", { limit: 100 })
      .rows.filter((row) => row["kind"] === kind)
      .reduce((sum, row) => sum + Number(row["balance"]), 0);
  return {
    active: () =>
      club.page("party.contact", { filters: activePeople(PROGRAM.roles) })
        .total,
    ending: () =>
      club.page("enrollment.enrollment", { filters: { ending: true } }).total,
    lessons: () => total("attendance.sessions", { view: "today" }),
    arrived: () => total("handover.day", { view: "arrived" }),
    absent: () => total("handover.day", { view: "absent" }),
    faults: () =>
      club.page("facility.request", { filters: { status: ["open"] } }).total,
    receivable: () => debts("debtor", "balance"),
    overdue: () => debts("overdue", "late_amount"),
    cash: () => held("cash"),
    bank: () => held("bank"),
  };
};

/** Every kind of business with each figure whose page it has. */
const everyFigure = {
  ...PROGRAM,
  forKind: (kind: string | null) => {
    const face = PROGRAM.forKind(kind);
    return {
      ...face,
      bar: ALL.filter((id) => face.menu.includes(BAR_FIGURES[id].item)),
    };
  },
};

describe("the figures under every page", () => {
  it.each(["course", "site"])(
    "say what the list each opens says: %s",
    (kind) => {
      const club = openClub({
        program: everyFigure,
        sector: { sample: SAMPLE },
      });
      club.call("core.setup.apply", { kind });
      club.call("sample.load");
      const said = club.call<Figures>("dashboard.bar");
      const lists = listed(club);
      expect(Object.keys(said)).toEqual(everyFigure.forKind(kind).bar);
      expect(Object.keys(said)).toEqual(
        expect.arrayContaining(kind === "site" ? ["faults"] : ["lessons"])
      );
      for (const [id, figure] of Object.entries(said))
        expect([id, figure]).toEqual([id, lists[id as BarFigureId]()]);
    }
  );

  it("follow a debt to the day it is put off to, as its lists and its account do", () => {
    const club = openClub({ program: everyFigure });
    club.call("core.setup.apply", { kind: "course" });
    const account = club.accountOf(club.person("Ada").id);
    const debt = club.owe(account, 25_000, "2026-12-01", "2026-12-18");
    const said = () => {
      const lists = listed(club);
      const [state, row] = [
        club.call<{ overdue: number }>("party.account.state", { account }),
        club.get("party.account", account),
      ];
      const total = (filter: string): number =>
        club.page("party.account", { filters: { [filter]: true } }).total;
      const { overdue } = club.call<Figures>("dashboard.bar");
      expect(overdue).toBe(lists.overdue());
      expect(state.overdue).toBe(overdue);
      expect(row["late_amount"]).toBe(overdue);
      return {
        overdue,
        due: row["due_amount"],
        isDue: row["is_due"],
        lists: [total("due"), total("overdue")],
      };
    };
    const late = { overdue: 25_000, due: 25_000, isDue: true, lists: [1, 1] };
    const none = { overdue: 0, due: 0, isDue: false, lists: [0, 0] };
    expect(said()).toEqual(late);
    club.call("billing.setDue", { movement: debt, dueOn: "2027-03-01" });
    expect(said()).toEqual(none);
    // Within the week it is due, and not late yet.
    club.call("billing.setDue", { movement: debt, dueOn: "2026-12-24" });
    expect(said()).toEqual({ ...late, overdue: 0, lists: [1, 0] });
    // Of a debt due in parts each part has its own day, and what is paid is off the first.
    club.engine().services.party.ledger.setDue({
      movementId: debt as never,
      parts: [
        { dueOn: "2026-12-10", amount: 10_000 as never },
        { dueOn: "2027-03-01", amount: 15_000 as never },
      ],
    });
    const part = { ...late, overdue: 10_000, due: 10_000 };
    expect(said()).toEqual(part);
    club.pay(account, 4_000, TODAY);
    expect(said()).toEqual({ ...part, overdue: 6_000, due: 6_000 });
    club.pay(account, 6_000, TODAY);
    expect(said()).toEqual(none);
    // Money paid ahead is nothing that falls due.
    club.pay(account, 20_000, TODAY);
    expect(said()).toEqual(none);
  });

  it("has none whose page the business does not have", () => {
    const club = openClub({
      program: defineMembershipProgram({
        id: "test",
        name: "Test",
        glyph: "program-frame",
        menu: MENU_ITEMS.filter((item) => item !== "requests"),
        bar: ["faults", "cash"],
      }),
    });
    expect(Object.keys(club.call("dashboard.bar"))).toEqual(["cash"]);
  });
});

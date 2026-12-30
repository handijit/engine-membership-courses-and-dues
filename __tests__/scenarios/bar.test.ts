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
import { openClub } from "../support/club";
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

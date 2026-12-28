// A month begun in its middle is asked for by its days, whole or not at all, as it was agreed.
import { duesOf } from "@handijitcom/engine-membership-courses-and-dues";
import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";
import { SITE } from "../support/programs";

type Enrolled = { enrollment: string; contact: string; account: string };
type Run = {
  readonly token: string;
  readonly lines: readonly {
    readonly name: string;
    readonly amount: number;
    readonly isGroupless: boolean;
  }[];
  readonly skipped: readonly { readonly name: string }[];
};

const monthly = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("catalog.service", {
    name: "Aidat",
    kind: "membership",
    price: 310_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "monthly",
    ...values,
  });
const runOf = (club: Club, month: string): Run =>
  club.call("billing.run.preview", { month });
const linesOf = (club: Club, { enrollment }: Enrolled): readonly number[] =>
  club
    .call<{ lines: { amount: number }[] }>("enrollment.detail", { enrollment })
    .lines.map(({ amount }) => amount);

describe("the month an enrolment begins in", () => {
  it("comes to its days, the whole month or nothing", () => {
    const ask = {
      period: "monthly",
      amount: 310_000,
      startsOn: "2026-12-22",
      endsOn: null,
      month: "2026-12",
    } as const;
    expect(duesOf(ask)?.amount).toBe(100_000);
    expect(duesOf({ ...ask, first: "days" })?.amount).toBe(100_000);
    expect(duesOf({ ...ask, first: "whole" })).toMatchObject({
      amount: 310_000,
      usedDays: 31,
    });
    expect(duesOf({ ...ask, first: "none" })).toBeNull();
    // Only the month it began in: the next one, and one begun on its first day, are whole anyway.
    for (const first of ["whole", "none"] as const) {
      expect(duesOf({ ...ask, first, month: "2027-01" })?.amount).toBe(310_000);
      expect(duesOf({ ...ask, first, startsOn: "2026-12-01" })?.amount).toBe(
        310_000
      );
    }
  });

  it("is shown by each choice before it is saved, where there is one", () => {
    const club = openClub();
    const { id } = monthly(club);
    const see = (startsOn: string, firstMonth = "days") =>
      club.call<{ first: unknown; firstMonth: unknown }>(
        "catalog.price.preview",
        { service: id, startsOn, firstMonth }
      );
    const choices = { label: "Aralık 2026", days: 100_000, whole: 310_000 };
    expect(see(TODAY)).toMatchObject({
      first: { amount: 100_000 },
      firstMonth: choices,
    });
    expect(see(TODAY, "whole")).toMatchObject({
      first: { amount: 310_000 },
      firstMonth: choices,
    });
    expect(see(TODAY, "none")).toMatchObject({
      first: null,
      firstMonth: choices,
    });
    expect(see("2027-01-01").firstMonth).toBeNull();
    const once = monthly(club, { name: "Forma", billing_period: "once" });
    expect(
      club.call("catalog.price.preview", { service: once.id, startsOn: TODAY })
    ).toMatchObject({ firstMonth: null });
  });

  it("is written as agreed, never again by the month's run, and stays so over a freeze", () => {
    const club = openClub();
    const { id: service } = monthly(club);
    const enrol = (name: string, firstMonth?: string): Enrolled =>
      club.call("enrollment.wizard.submit", {
        person: { name },
        service,
        startsOn: TODAY,
        firstMonth,
      });
    const [ada, ece, ali] = [
      enrol("Ada"),
      enrol("Ece", "whole"),
      enrol("Ali", "none"),
    ] as const;
    expect([ada, ece, ali].map((one) => linesOf(club, one))).toEqual([
      [100_000],
      [310_000],
      [],
    ]);
    const december = runOf(club, "2026-12");
    expect(december.lines).toEqual([]);
    expect(december.skipped).toMatchObject([{ name: "Ali" }]);
    const january = runOf(club, "2027-01");
    expect(january.skipped).toEqual([]);
    expect(january.lines.map(({ amount }) => amount)).toEqual([
      310_000, 310_000, 310_000,
    ]);
    // Ten days off the whole month's fee, not the rest of it with them.
    club.call("enrollment.freeze", {
      enrollment: ece.enrollment,
      startsOn: TODAY,
      endsOn: "2026-12-31",
      reason: "Tatil",
      isSure: true,
    });
    expect(linesOf(club, ece)).toEqual([310_000, -100_000]);
  });

  it("is agreed for the flats too, and held until the month's run writes it", () => {
    const club = openClub({ program: SITE });
    const dues = monthly(club, { kind: "dues" });
    const flat = (name: string, owner: string): string => {
      const { id } = club.add("units.unit", { name, kind: "apartment" });
      club.call("units.owner.change", {
        unit: id,
        role: "owner",
        contact: club.person(owner).id,
        on: "2026-01-01",
      });
      return id;
    };
    const start = (unit: string, firstMonth?: string): void => {
      club.call("enrollment.units.enroll", {
        service: dues.id,
        units: [unit],
        startsOn: TODAY,
        firstMonth,
      });
    };
    start(flat("1", "Ada"));
    start(flat("2", "Ece"), "whole");
    start(flat("3", "Ali"), "none");
    const { lines, skipped } = runOf(club, "2026-12");
    expect(lines.map(({ name, amount }) => [name, amount])).toEqual([
      ["Ada", 100_000],
      ["Ece", 310_000],
    ]);
    expect(skipped).toMatchObject([{ name: "Ali" }]);
  });
});

it("says who is in no group any more, and still asks them for the month", () => {
  const club = openClub();
  const { id: service } = monthly(club);
  const group = club.add("program.group", { name: "Papatyalar", service });
  const enrol = (name: string): Enrolled =>
    club.call("enrollment.wizard.submit", {
      person: { name },
      service,
      group: group.id,
      startsOn: "2026-12-01",
      isSure: true,
    });
  enrol("Ece");
  const { contact } = enrol("Kaan");
  // One who never had a group is not told of it.
  club.call("enrollment.wizard.submit", {
    person: { name: "Üye" },
    service,
    startsOn: "2026-12-01",
  });
  club.call("program.member.move", {
    contact,
    from: group.id,
    to: null,
    on: TODAY,
    reason: "",
  });
  expect(
    runOf(club, "2027-01").lines.map(({ name, isGroupless }) => [
      name,
      isGroupless,
    ])
  ).toEqual([
    ["Ece", false],
    ["Kaan", true],
    ["Üye", false],
  ]);
});

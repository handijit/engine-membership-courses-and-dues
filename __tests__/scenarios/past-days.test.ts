// A day that is over stays as it was: whatever is written after it, a report asked for it says what it said.
import { addDays } from "@handijitcom/date";
import { expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";
import { DATED, DEBTORS, reportsOn } from "../support/past";

type Enrolled = { enrollment: string; contact: string; account: string };

/** A club whose days follow one another, each with what happens on it. */
const openDays = () => {
  let day = TODAY;
  const club = openClub({ now: () => Date.parse(`${day}T09:00:00+03:00`) });
  const { add, call } = club;
  const item = club.page("catalog.revenue-item").rows[0]?.id;
  const early = add("catalog.discount", {
    name: "Erken kayıt",
    rate_pct2: 1000,
    when: "manual",
    order_no: 1,
    active: true,
    joins: true,
  });
  const service = add("catalog.service", {
    name: "Pilates",
    kind: "entitlement_pack",
    price: 800_000,
    revenue_item: item,
    billing_period: "once",
    entitlement_unit: "session",
    entitlement_amount: 8,
    expires_after_days: 60,
    freeze_allowance_days: 60,
    freeze_allowance_count: 5,
  });
  const enrol = (name: string, values: Record<string, unknown> = {}) =>
    call<Enrolled>("enrollment.wizard.submit", {
      person: { name },
      service: service.id,
      startsOn: day,
      isSure: true,
      ...values,
    });
  return {
    club,
    early,
    enrol,
    service,
    today: () => day,
    next: () => {
      day = addDays(day, 1);
    },
  };
};
const cancel = (club: Club, enrollment: string, on: string): void => {
  club.call("enrollment.cancel", {
    enrollment,
    on,
    reason: "Taşındı",
    payout: "credit_left",
  });
};
const enter = (club: Club): string =>
  club.call<{ pass: string }>("gate.enter", { code: "K1" }).pass;

it("every dated report of a day gone by reads as it read when the day was over", () => {
  const { club, early, enrol, next, today } = openDays();
  const { call } = club;
  const people = new Map<string, Enrolled>();
  const of = (name: string): Enrolled => people.get(name) as Enrolled;
  const fuel = (
    club
      .page("treasury.category")
      .rows.find(({ name }) => name === "Elektrik, su, doğal gaz") as Row
  ).id;
  const budget = (amount: number): void => {
    call("allocation.budget.save", {
      year: "2026",
      items: [{ id: fuel, amount }],
    });
  };
  let pass = "";
  const days: readonly (() => void)[] = [
    () => {
      people.set("Ada", enrol("Ada", { discounts: [early.id] }));
      people.set("Can", enrol("Can", { endsOn: addDays(TODAY, 1) }));
      club.change(
        "party.contact",
        club.get("party.contact", of("Ada").contact),
        {
          card_no: "K1",
        }
      );
      pass = enter(club);
      budget(120_000);
    },
    () => {
      people.set("Ece", enrol("Ece", { discounts: [early.id] }));
      call("gate.pass.reverse", { pass, reason: "Yanlış kart" });
      budget(240_000);
    },
    // Can ran out the day before, and goes on from now.
    () => cancel(club, of("Ada").enrollment, today()),
    () => {
      call("enrollment.extend", {
        enrollment: of("Can").enrollment,
        days: 30,
        amount: 0,
        reason: "Devam ediyor",
      });
      call("enrollment.takeBack", { enrollments: [of("Ece").enrollment] });
    },
    () => {
      call("enrollment.cancel.reverse", {
        enrollment: of("Ada").enrollment,
        reason: "Vazgeçti",
      });
      enter(club);
    },
    () => {
      call("enrollment.freeze", {
        enrollment: of("Can").enrollment,
        startsOn: today(),
        endsOn: addDays(today(), 10),
        reason: "Tatil",
      });
      cancel(club, of("Ada").enrollment, today());
    },
    () => people.set("Naz", enrol("Naz")),
  ];
  const said = days.map((happens) => {
    happens();
    const day = today();
    next();
    return { day, reports: reportsOn(club, day) };
  });

  // Each report that this scene is about changed from one day to another.
  for (const id of [
    "active-members",
    "joined-and-left",
    "refunds",
    "discounts",
    "gate-entries",
    "budget",
  ]) {
    expect(DATED.map((report) => report.id)).toContain(id);
    expect(
      new Set(said.map(({ reports }) => JSON.stringify(reports[id]))).size,
      id
    ).toBeGreaterThan(1);
  }
  for (const { day, reports } of said)
    expect(reportsOn(club, day), day).toEqual(reports);
});

it("who owed what on a day gone by is not changed by what is owed and paid after it", () => {
  const { club, enrol, next, today } = openDays();
  const people = new Map<string, Enrolled>();
  const of = (name: string): string => (people.get(name) as Enrolled).account;
  const pay = (name: string, amount: number): void => {
    club.call("billing.collect", {
      account: of(name),
      amount,
      method: "cash",
    });
  };
  const days: readonly (() => void)[] = [
    () => people.set("Ada", enrol("Ada")),
    () => people.set("Can", enrol("Can", { endsOn: addDays(TODAY, 1) })),
    () => pay("Ada", 300_000),
    () => pay("Ada", 500_000),
    () =>
      club.call("enrollment.extend", {
        enrollment: (people.get("Can") as Enrolled).enrollment,
        days: 30,
        amount: 90_000,
        reason: "Uzattı",
      }),
    () => pay("Can", 850_000),
  ];
  const said = days.map((happens) => {
    happens();
    const day = today();
    next();
    return { day, owed: reportsOn(club, day, DEBTORS) };
  });
  // Every day differs from the one before it: each of them was seen.
  expect(new Set(said.map(({ owed }) => JSON.stringify(owed))).size).toBe(
    days.length
  );
  for (const { day, owed } of said)
    expect(reportsOn(club, day, DEBTORS), day).toEqual(owed);
});

it("what is written for an earlier day counts from that day", () => {
  const { club, enrol, next, today } = openDays();
  const first = today();
  const people = (day: string): unknown[] =>
    club
      .call<{ rows: { values: Record<string, unknown> }[] }>(
        "dashboard.report.page",
        { id: "active-members", request: { filters: { on: day } } }
      )
      .rows.map(({ values }) => values["people"]);
  const ada = enrol("Ada");
  next();
  next();
  const can = enrol("Can", { startsOn: first });
  expect(people(first)).toEqual([2]);
  // Taken back before the day was asked for with it in: it never stood there.
  club.call("enrollment.takeBack", { enrollments: [can.enrollment] });
  expect(people(first)).toEqual([1]);
  cancel(club, ada.enrollment, addDays(first, 1));
  expect(people(first)).toEqual([1]);
  expect(people(addDays(first, 1))).toEqual([]);
});

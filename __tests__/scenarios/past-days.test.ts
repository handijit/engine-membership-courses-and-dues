// A day that is over stays as it was: whatever is written after it, a report asked for it says what it said.
import { addDays } from "@handijitcom/date";
import { expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";
import { DATED, reportsOn } from "../support/past";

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

it("a debt taken back is taken off on that day, and stays on the day it was written", () => {
  const { club, enrol, next, today } = openDays();
  const { add, call, person } = club;
  const flat = add("units.unit", {
    name: "1",
    parent: add("units.unit", { name: "A Blok", kind: "block" }).id,
    kind: "apartment",
    land_share: 10,
  });
  call("units.owner.change", {
    unit: flat.id,
    role: "owner",
    contact: person("Bora").id,
    on: "2026-01-01",
  });
  const item = club.page("catalog.revenue-item").rows[0]?.id;
  const key = club
    .page("allocation.key")
    .rows.find(({ name }) => name === "Arsa payına göre")?.id;
  let ada = "";
  let book = "";
  let slip = "";
  let runs: readonly string[] = [];
  const charge = (amount: number): string =>
    call<{ id: string }>("billing.charge", {
      account: ada,
      item,
      amount,
      dueOn: today(),
      description: "Kitap",
    }).id;
  const takeOff = (accrual: string): void => {
    call("billing.charge.reverse", { accrual, reason: "Alınmadı" });
  };
  const days: readonly (() => void)[] = [
    () => {
      ada = enrol("Ada").account;
    },
    () => {
      book = charge(50_000);
      // Put right on the day it was written: it is on neither.
      slip = charge(70_000);
      takeOff(slip);
    },
    () => {
      const expense = add("treasury.expense", {
        date: today(),
        category: club
          .page("treasury.category")
          .rows.find(({ name }) => name === "Kira")?.id,
        amount: 30_000,
        account: club
          .engine()
          .services.treasury.accountFor({ method: "wire_transfer" }).id,
      }).id;
      const asked = { expenses: [expense], key, payer: "owner" };
      const { token } = call<{ token: string }>(
        "allocation.run.preview",
        asked
      );
      ({ runs } = call<{ runs: string[] }>("allocation.run.post", {
        ...asked,
        token,
        dueOn: today(),
      }));
    },
    () =>
      call("billing.collect", { account: ada, amount: 1_000, method: "cash" }),
    () => takeOff(book),
    () => call("allocation.run.reverse", { runs, reason: "Yanlış" }),
  ];
  const said = days.map((happens) => {
    happens();
    const day = today();
    next();
    return { day, reports: reportsOn(club, day) };
  });
  const read = (id: string, column: string): readonly unknown[] =>
    said.map(({ reports }) =>
      (reports[id] ?? []).reduce(
        (sum, row) =>
          sum + Number((JSON.parse(row) as Record<string, number>)[column]),
        0
      )
    );
  expect(read("charges-and-payments", "charged")).toEqual([
    800_000, 850_000, 880_000, 880_000, 830_000, 800_000,
  ]);
  expect(read("income-and-expense", "income")).toEqual([
    800_000, 850_000, 880_000, 880_000, 830_000, 800_000,
  ]);
  expect(read("expense-shares", "amount")).toEqual([
    0, 0, 30_000, 30_000, 30_000, 0,
  ]);
  expect(JSON.stringify(said)).not.toContain("70000");
  for (const { day, reports } of said)
    expect(reportsOn(club, day), day).toEqual(reports);
});

it.each([
  ["open", false],
  ["closed", true],
])(
  "money taken back later came in on its own day and goes out on that one, the till's day %s",
  (_, isClosed) => {
    const { club, enrol, next, today } = openDays();
    const { add, call } = club;
    const close = (): void => {
      if (!isClosed) return;
      const { tills } = call<{
        tills: readonly {
          summary: { session: { id: string }; expected: number };
        }[];
      }>("treasury.session.read", {});
      call("treasury.session.close", {
        counts: tills.map(({ summary }) => ({
          sessionId: summary.session.id,
          counted: summary.expected,
          comparisons: [],
          note: null,
        })),
      });
    };
    const rent = club
      .page("treasury.category")
      .rows.find(({ name }) => name === "Kira")?.id;
    let ada = "";
    let payment = "";
    let expense = "";
    const pay = (amount: number): string =>
      call<{ movement: string }>("billing.collect", {
        account: ada,
        amount,
        method: "cash",
      }).movement;
    const takeBack = (id: string): void => {
      call("billing.collect.reverse", { movement: id, reason: "Yanlış" });
    };
    const days: readonly (() => void)[] = [
      () => {
        ada = enrol("Ada").account;
        call("allocation.budget.save", {
          year: "2026",
          items: [{ id: rent, amount: 120_000 }],
        });
      },
      () => {
        payment = pay(200_000);
        // Put right at once: it is on no day.
        takeBack(pay(70_000));
      },
      () => {
        expense = add("treasury.expense", {
          date: today(),
          category: rent,
          amount: 30_000,
          account: club.page("treasury.account").rows[0]?.id,
        }).id;
      },
      () => {
        pay(50_000);
      },
      () => takeBack(payment),
      () => call("treasury.expense.reverse", { expense, reason: "Yanlış" }),
    ];
    const said = days.map((happens) => {
      happens();
      close();
      const day = today();
      next();
      return { day, reports: reportsOn(club, day) };
    });
    const read = (id: string, column: string): readonly number[] =>
      said.map(({ reports }) =>
        (reports[id] ?? []).reduce(
          (sum, row) =>
            sum + Number((JSON.parse(row) as Record<string, number>)[column]),
          0
        )
      );
    const paid = [0, 200_000, 200_000, 250_000, 50_000, 50_000];
    const spent = [0, 0, 30_000, 30_000, 30_000, 0];
    expect(read("payments", "amount")).toEqual(paid);
    const months = read("charges-and-payments", "collected");
    const refunded = read("charges-and-payments", "refunded");
    expect(months.map((sum, at) => sum - Number(refunded[at]))).toEqual(paid);
    expect(read("income-and-expense", "expense")).toEqual(spent);
    expect(read("budget", "actual")).toEqual(spent);
    expect(JSON.stringify(said)).not.toContain("70000");
    for (const { day, reports } of said)
      expect(reportsOn(club, day), day).toEqual(reports);
  }
);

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

it("the statement of an account shows what was taken back on both days", () => {
  const { club, next, today } = openDays();
  const { call } = club;
  const account = club.accountOf(club.person("Ada").id);
  const first = today();
  const owe = (amount: number): void => {
    call("party.openingDebt", { account, amount, on: first });
  };
  owe(5_000);
  const { id: book } = call<{ id: string }>("billing.charge", {
    account,
    item: club.page("catalog.revenue-item").rows[0]?.id,
    amount: 7_000,
    dueOn: addDays(first, 6),
    description: "Kitap",
  });
  next();
  call("billing.charge.reverse", { accrual: book, reason: "Alınmadı" });
  owe(3_000);
  const { rows } = call<{
    rows: { date: string; label: string; debit: number; credit: number }[];
  }>("party.account.statement", { account });
  const day = addDays(first, 1);
  expect(
    rows
      .map(({ date, label, debit, credit }) => [date, label, debit - credit])
      .toSorted()
  ).toEqual(
    [
      [first, "Devir", 5_000],
      [first, "Kitap · son ödeme 28.12.2026", 7_000],
      [day, "Devir", -2_000],
      [day, "Geri alındı: Kitap", -7_000],
    ].toSorted()
  );
  // The debt from before is as old as it was.
  expect(
    call<{ debts: unknown[] }>("party.account.state", { account }).debts
  ).toMatchObject([{ date: first, dueOn: first, open: 3_000 }]);
});

it("a month's dues taken back and written again are each on its own day, due as before", () => {
  const { club, next, today } = openDays();
  const { call } = club;
  const service = club.add("catalog.service", {
    name: "Aylık",
    kind: "membership",
    price: 100_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "monthly",
  });
  const { account } = call<Enrolled>("enrollment.wizard.submit", {
    person: { name: "Ada" },
    service: service.id,
    startsOn: today(),
    isSure: true,
  });
  const month = "2027-01";
  const post = (): void => {
    const { token } = call<{ token: string }>("billing.run.preview", { month });
    call("billing.run.post", { month, token, dueOn: "2027-01-05" });
  };
  const days: readonly (() => void)[] = [
    post,
    () => call("billing.collect", { account, amount: 1_000, method: "cash" }),
    () => call("billing.run.reverse", { month, on: TODAY, reason: "Yanlış" }),
    post,
  ];
  // Paid dues stay: the payment closes the debt of the enrolment's own month first.
  const said = days.map((happens) => {
    happens();
    const day = today();
    next();
    return { day, reports: reportsOn(club, day) };
  });
  const charged = said.map(({ reports }) =>
    (reports["income-and-expense"] ?? []).reduce(
      (sum, row) => sum + (JSON.parse(row) as { income: number }).income,
      0
    )
  );
  const [before, , without] = charged as [number, number, number, number];
  expect(charged).toEqual([before, before, before - 100_000, before]);
  expect(without).toBeGreaterThan(0);
  for (const { day, reports } of said)
    expect(reportsOn(club, day), day).toEqual(reports);
  expect(
    call<{ debts: { dueOn: string }[] }>("party.account.state", {
      account,
    }).debts.map(({ dueOn }) => dueOn)
  ).toContain("2027-01-05");
});

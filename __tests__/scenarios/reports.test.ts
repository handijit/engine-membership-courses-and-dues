import { journalEventSql } from "@handijitcom/data/sqlite";
import { membershipReports } from "@handijitcom/engine-membership-courses-and-dues";
import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import { pack } from "../support/past";
import { WHOLE } from "../support/programs";
import type { Club, Row } from "../support/club";

type Enrolled = { enrollment: string; contact: string; account: string };
type Values = Record<string, unknown>;

const rows = (club: Club, id: string, filters: Values = {}): Values[] =>
  club
    .call<{ rows: { values: Values }[] }>("dashboard.report.page", {
      id,
      request: { filters },
    })
    .rows.map(({ values }) => values);
const itemOf = (club: Club): unknown =>
  club.page("catalog.revenue-item").rows[0]?.id;
const service = (club: Club, values: Values = {}): Row =>
  club.add("catalog.service", {
    name: "Pilates",
    kind: "entitlement_pack",
    price: 800_000,
    revenue_item: itemOf(club),
    billing_period: "once",
    entitlement_unit: "session",
    entitlement_amount: 8,
    expires_after_days: 60,
    ...values,
  });
const enrol = (club: Club, name: string, values: Values): Enrolled =>
  club.call("enrollment.wizard.submit", {
    person: { name },
    startsOn: "2026-12-10",
    isSure: true,
    ...values,
  });

describe("the reports", () => {
  it("open one by one, empty and by every grouping", () => {
    const club = openClub();
    const listed = club
      .call<{ reports: { id: string }[] }[]>("dashboard.report.list")
      .flatMap(({ reports }) => reports.map(({ id }) => id));
    const written = membershipReports({
      settlePlans: () => 0,
      journalEvent: journalEventSql(),
      journalPacked: () => "[]",
      face: WHOLE,
      today: () => TODAY,
    });
    expect(listed.toSorted()).toEqual(written.map(({ id }) => id).toSorted());
    for (const { id, groupings = [] } of written)
      for (const grouping of [null, ...groupings.map(({ key }) => key)])
        expect(
          club.call("dashboard.report.page", {
            id,
            request: {
              grouping,
              filters: {},
            },
          })
        ).toMatchObject({ rows: expect.any(Array) as unknown });
  });

  it("say who joined, froze, came, left and what it was worth", () => {
    const club = openClub();
    const early = club.add("catalog.discount", {
      name: "Erken kayıt",
      rate_pct2: 1000,
      when: "manual",
      order_no: 1,
      active: true,
      joins: true,
    });
    const teacher = club.add("staff.employee", {
      name: "Deniz Ak",
      title: "Eğitmen",
    });
    const pilates = service(club, {
      freeze_allowance_days: 30,
      freeze_allowance_count: 2,
    });
    const group = club.add("program.group", {
      name: "Sabah",
      service: pilates.id,
      instructor: teacher.id,
    });
    const given = { service: pilates.id, group: group.id };
    const ada = enrol(club, "Ada", { ...given, discounts: [early.id] });
    const can = enrol(club, "Can", given);
    club.call("billing.collect", {
      account: ada.account,
      amount: 720_000,
      method: "cash",
    });
    const { id: lesson } = club.call<{ id: string }>("schedule.session.save", {
      group: group.id,
      startsAt: "2026-12-21T09:00",
      duration: 60,
    });
    for (const [contact, status] of [
      [ada.contact, "present"],
      [can.contact, "absent"],
    ])
      club.call("attendance.mark", { session: lesson, contact, status });
    club.call("enrollment.freeze", {
      enrollment: ada.enrollment,
      startsOn: "2026-12-23",
      endsOn: "2026-12-29",
      reason: "Tatil",
    });

    expect(rows(club, "active-members")).toEqual([
      expect.objectContaining({
        service: "Pilates",
        people: 2,
        enrollments: 2,
      }),
    ]);
    expect(rows(club, "active-members", { on: "2026-12-01" })).toEqual([]);
    expect(rows(club, "discounts")).toMatchObject([
      { name: "Ada", discount: "Erken kayıt", amount: 80_000 },
    ]);
    expect(rows(club, "rights-left")).toMatchObject([
      { name: "Can", remaining: 7, until: "2027-02-07" },
      { name: "Ada", remaining: 7, until: "2027-02-14" },
    ]);
    expect(rows(club, "rights-left", { until: "2027-02-10" })).toHaveLength(1);
    expect(rows(club, "frozen")).toMatchObject([
      { name: "Ada", days: 7, reason: "Tatil" },
    ]);
    expect(rows(club, "attendance")).toMatchObject([
      { name: "Can", lessons: 1, absent: 1, present: 0 },
      { name: "Ada", lessons: 1, absent: 0, present: 1 },
    ]);
    expect(rows(club, "payments")).toMatchObject([
      { name: "Ada", method: "Nakit", amount: 720_000 },
    ]);

    club.call("enrollment.cancel", {
      enrollment: can.enrollment,
      on: TODAY,
      reason: "Taşındı",
      payout: "cash",
    });
    expect(
      rows(club, "joined-and-left").map(({ name, what, reason }) => [
        name,
        what,
        reason,
      ])
    ).toEqual([
      ["Can", "İptal etti", "Taşındı"],
      ["Ada", "Kaydoldu", ""],
      ["Can", "Kaydoldu", ""],
    ]);
    expect(rows(club, "active-members")).toMatchObject([{ people: 1 }]);
    expect(rows(club, "active-members", { on: "2026-12-21" })).toMatchObject([
      { people: 2 },
    ]);
    const [refund] = rows(club, "refunds");
    expect(refund).toMatchObject({
      name: "Can",
      contract: 800_000,
      paid: 0,
      refunded: 0,
    });
    const [month] = rows(club, "charges-and-payments");
    expect(month).toMatchObject({
      month: "2026-12-01",
      collected: 720_000,
      refunded: 0,
    });
    // What is owed is what was charged less what was taken off and paid.
    const owed = rows(club, "debtors").reduce(
      (sum, row) => sum + Number(row["balance"]),
      0
    );
    expect(
      Number(month?.["charged"]) -
        Number(month?.["taken_off"]) -
        Number(month?.["collected"])
    ).toBe(owed);
  });

  it("weigh the income against the expense, one taken back in neither", () => {
    const club = openClub();
    enrol(club, "Ada", { service: service(club).id });
    const kira = club
      .page("treasury.category")
      .rows.find(({ name }) => name === "Kira") as Row;
    const bank = club.add("treasury.account", { name: "Ziraat", kind: "bank" });
    const spend = (amount: number): Row =>
      club.add("treasury.expense", {
        date: TODAY,
        category: kira.id,
        amount,
        account: bank.id,
      });
    spend(100_000);
    const wrong = spend(5_000);
    club.call("treasury.expense.reverse", {
      expense: wrong.id,
      reason: "Yanlış",
    });
    const totals = rows(club, "income-and-expense").map((row) => [
      row["side"],
      row["income"],
      row["received"],
      row["expense"],
    ]);
    expect(totals).toHaveLength(2);
    expect(totals).toContainEqual(["Gelir", 800_000, 0, 0]);
    expect(totals).toContainEqual(["Gider", 0, 0, 100_000]);
  });

  it("say what was taken of each item, and what closed no debt yet", () => {
    const club = openClub();
    const { account } = enrol(club, "Ada", { service: service(club).id });
    const taken = () =>
      Object.fromEntries(
        rows(club, "income-and-expense").flatMap((row) =>
          row["received"] === 0 ? [] : [[row["item"], row["received"]]]
        )
      );
    const { movement } = club.call<{ movement: string }>("billing.collect", {
      account,
      amount: 1_000_000,
      method: "cash",
    });
    const item = club.page("catalog.revenue-item").rows[0]?.["name"] as string;
    expect(taken()).toEqual({
      [item]: 800_000,
      "Borca sayılmamış ödeme": 200_000,
    });
    // An earlier debt takes its part of what was left over.
    club.call("party.openingDebt", { account, amount: 50_000, on: TODAY });
    expect(taken()).toEqual({
      [item]: 800_000,
      "Önceki borç": 50_000,
      "Borca sayılmamış ödeme": 150_000,
    });
    club.call("billing.collect.reverse", { movement, reason: "Yanlış" });
    expect(taken()).toEqual({});
  });

  it("add each flat's dues and its late compensation", () => {
    const club = openClub();
    const rule = club.add("catalog.late-rule", {
      name: "KMK 20",
      rate_pct2: 500,
      grace_days: 0,
    });
    const item = club.page("catalog.revenue-item").rows[0] as Row;
    club.change("catalog.revenue-item", item, { late_rule: rule.id });
    const flat = club.add("units.unit", { name: "A-3", kind: "apartment" });
    const dues = service(club, {
      name: "Aidat",
      kind: "dues",
      price: 100_000,
      billing_period: "monthly",
      entitlement_unit: null,
      entitlement_amount: null,
      expires_after_days: null,
    });
    club.call("units.owner.change", {
      unit: flat.id,
      role: "owner",
      contact: club.person("Ece").id,
      on: "2026-01-01",
    });
    club.call("enrollment.units.enroll", {
      service: dues.id,
      startsOn: "2026-11-01",
    });
    const run = { month: "2026-11" };
    const { token } = club.call<{ token: string }>("billing.run.preview", run);
    club.call("billing.run.post", { ...run, token, dueOn: "2026-11-22" });
    const late = club.call<{ base: string }[]>("billing.late.preview", {
      on: TODAY,
    });
    club.call("billing.late.apply", {
      on: TODAY,
      bases: late.map(({ base }) => base),
    });
    expect(rows(club, "unit-debts")).toMatchObject([
      {
        code: "A-3",
        holder: "Ece",
        lines: 2,
        owed: 105_000,
        late: 5_000,
        overdue: 100_000,
      },
    ]);
    // Another flat owes a shared cost alone: it is in the report, as on its own page.
    const other = club.add("units.unit", { name: "A-4", kind: "apartment" });
    club.call("units.owner.change", {
      unit: other.id,
      role: "owner",
      contact: club.person("Can").id,
      on: "2026-01-01",
    });
    const account = club
      .page("party.account")
      .rows.find(
        ({ contact_name: name, kind }) => name === "Can" && kind === "unit"
      );
    club.call("billing.charge", {
      account: account?.id,
      item: item.id,
      amount: 2_488,
      dueOn: TODAY,
      description: "Asansör",
    });
    expect(rows(club, "unit-debts")).toHaveLength(2);
    expect(
      rows(club, "unit-debts").reduce(
        (sum, { owed }) => sum + (owed as number),
        0
      )
    ).toBe(
      club
        .page("units.unit")
        .rows.reduce((sum, { owed }) => sum + (owed as number), 0)
    );
  });

  it("count the leads won and lost, and list the ones who wait", () => {
    const club = openClub();
    const lead = (name: string): Row =>
      club.add("leads.opportunity", {
        name,
        phone: "0532 111 22 34",
        source: "referral",
      });
    lead("Ada");
    club.call("leads.advance", {
      lead: lead("Can").id,
      stage: "lost",
      lostReason: "price",
    });
    expect(rows(club, "lead-conversion")).toMatchObject([
      { asked: 2, enrolled: 0, lost: 1 },
    ]);
    const group = club.add("program.group", { name: "Sabah" });
    club.add("leads.queue", {
      contact: club.person("Ece", { phone: "0532 111 22 33" }).id,
      group: group.id,
      requested_on: TODAY,
    });
    expect(rows(club, "waiting-list")).toMatchObject([
      { name: "Ece", place: "Sabah", status: "Sırada" },
    ]);
  });

  it("tell what was done, by the words of the business", () => {
    const club = openClub();
    const ada = club.person("Ada");
    club.change("party.contact", ada, { name: "Ada Su" });
    const log = rows(club, "journal", { record: "Üye" });
    expect(log.map(({ action, name }) => [action, name])).toEqual([
      ["Değişti", "Ada Su"],
      ["Eklendi", "Ada Su"],
    ]);
    expect(JSON.stringify(rows(club, "journal"))).not.toContain("party_");
  });

  // Guard: every payment also said the account changed, for its matching with the debt it paid.
  it("tell no matching of a payment, and still tell the account's own changes", () => {
    const club = openClub();
    const family = club.add("party.account", {
      name: "Su",
      kind: "family",
      contact: club.person("Ada").id,
    });
    const told = () =>
      rows(club, "journal")
        .filter(({ record, name }) => record === "Aile" && name !== "")
        .map(({ action }) => action);
    club.owe(family.id, 120_000, "2026-12-01");
    const before = told();
    expect(before).toContain("Eklendi");
    club.pay(family.id, 120_000, "2026-12-22");
    expect(
      club.read(
        "SELECT 1 FROM data_journal WHERE changes LIKE '%party.account.settled%'"
      )
    ).toHaveLength(1);
    expect(told()).toEqual(before);
    club.change("party.account", family, { name: "Kaya" });
    expect(told().slice(0, -before.length)).toEqual(["Değişti"]);
  });

  // Guard: a program at rest packs what is older than 90 days, and the report lost those days.
  it("tell the entries packed away as well, and still no matching of a payment", () => {
    const club = openClub();
    const family = club.add("party.account", {
      name: "Su",
      kind: "family",
      contact: club.person("Ada").id,
    });
    club.owe(family.id, 120_000, "2026-12-01");
    club.pay(family.id, 120_000, "2026-12-22");
    const told = (from: string, to: string) =>
      rows(club, "journal", { period: { from, to } });
    const [today, before] = [
      told(TODAY, TODAY),
      told("2026-01-01", "2026-01-31"),
    ];
    expect(today.length).toBeGreaterThan(0);
    expect(before).toEqual([]);
    pack(club);
    expect(told(TODAY, TODAY)).toEqual(today);
    expect(told("2026-01-01", "2026-01-31")).toEqual([]);
  });
});

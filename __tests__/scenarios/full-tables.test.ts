// What a list says without opening the record: whom, what, how much, what is paid and what is left.
import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";
import { SITE } from "../support/programs";

type Enrolled = { enrollment: string; contact: string; account: string };

const itemOf = (club: Club): unknown =>
  club.page("catalog.revenue-item").rows[0]?.id;
const service = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("catalog.service", {
    name: "Yüzme",
    kind: "membership",
    price: 310_000,
    revenue_item: itemOf(club),
    billing_period: "monthly",
    ...values,
  });
const collect = (club: Club, account: string, amount: number): void => {
  club.call("billing.collect", { account, amount, method: "cash" });
};

describe("the lists say it all", () => {
  it("an enrolment's fee, what was paid of it, what is left and whom to call", () => {
    const club = openClub();
    const mother = club.person("Ayşe Kaya", { phone: "0532 700 10 01" });
    const enrolled = club.call<Enrolled>("enrollment.wizard.submit", {
      person: { name: "Ece" },
      guardian: { id: mother.id },
      service: service(club).id,
      startsOn: "2026-12-01",
    });
    const line = (): Row => club.page("enrollment.enrollment").rows[0] as Row;
    expect(line()).toMatchObject({
      net_amount: 310_000,
      paid: 0,
      owed: 310_000,
      phone: mother["phone"],
    });
    collect(club, enrolled.account, 100_000);
    expect(line()).toMatchObject({ paid: 100_000, owed: 210_000 });
    // What a freeze takes off is no money: the days it stands for are neither paid nor owed.
    club.call("enrollment.freeze", {
      enrollment: enrolled.enrollment,
      startsOn: "2026-12-22",
      endsOn: "2026-12-31",
      reason: "Tatil",
      isSure: true,
    });
    expect(line()).toMatchObject({ paid: 100_000, owed: 110_000 });
    expect(club.get("party.contact", enrolled.contact)).toMatchObject({
      services: "Yüzme",
      last_payment: TODAY,
      owed: 110_000,
    });
  });

  it("an instalment plan's by its plan", () => {
    const club = openClub();
    const { account } = club.call<Enrolled>("enrollment.wizard.submit", {
      person: { name: "Ali" },
      service: service(club, {
        kind: "term_course",
        billing_period: "installments",
        price: 400_000,
      }).id,
      startsOn: TODAY,
      endsOn: "2027-06-30",
      installments: 2,
    });
    collect(club, account, 250_000);
    expect(club.page("enrollment.enrollment").rows[0]).toMatchObject({
      paid: 250_000,
      owed: 150_000,
    });
  });

  it("a flat's dues, who lives there with their phone and when it last paid", () => {
    const club = openClub({ program: SITE });
    const unit = club.add("units.unit", { name: "1", kind: "apartment" });
    const hold = (role: string, name: string, phone: string): string => {
      const { id } = club.person(name, { phone });
      club.call("units.owner.change", {
        unit: unit.id,
        role,
        contact: id,
        on: "2026-01-01",
      });
      return id;
    };
    const flat = (): Row => club.get("units.unit", unit.id);
    expect(flat()).toMatchObject({ occupant: null, phone: null, dues: null });
    const owner = hold("owner", "Ada", "0532 700 10 01");
    expect(flat()).toMatchObject({ occupant: "Ada", occupant_contact: owner });
    const tenant = hold("tenant", "Ece", "0532 700 10 02");
    const dues = service(club, { name: "Aidat", kind: "dues", price: 150_000 });
    club.call("enrollment.units.enroll", {
      service: dues.id,
      units: null,
      startsOn: TODAY,
    });
    const [held] = club
      .call<{ account: string; role: string }[]>("units.history", {
        unit: unit.id,
      })
      .filter(({ role }) => role === "tenant");
    collect(club, held?.account ?? "", 5_000);
    expect(flat()).toMatchObject({
      owner: "Ada",
      occupant: "Ece",
      occupant_contact: tenant,
      phone: club.get("party.contact", tenant)["phone"],
      dues: 150_000,
      last_payment: TODAY,
    });
    // A flat written as empty has its owner, and nobody living there to call.
    const empty = club.add("units.unit", {
      name: "2",
      kind: "apartment",
      people_count: 0,
    });
    club.call("units.owner.change", {
      unit: empty.id,
      role: "owner",
      contact: owner,
      on: "2026-01-01",
    });
    expect(club.get("units.unit", empty.id)).toMatchObject({
      owner: "Ada",
      occupant: null,
      phone: null,
    });
  });

  it("an invoice by what it is for", () => {
    const club = openClub();
    const { account } = club.call<Enrolled>("enrollment.wizard.submit", {
      person: { name: "Ada", phone: "0532 700 10 01" },
      service: service(club).id,
      startsOn: "2026-12-01",
    });
    const lines = club.call<{ accrual: string }[]>("billing.invoice.lines", {
      account,
    });
    const { id } = club.call<{ id: string }>("billing.invoice.draft", {
      account,
      accruals: lines.map(({ accrual }) => accrual),
    });
    const said = { about: "Yüzme · Aralık 2026", party_name: "Ada" };
    expect(club.page("billing.invoice").rows).toMatchObject([said]);
    expect(club.get("billing.invoice", id)).toMatchObject(said);
    expect(club.get("billing.invoice", id)["phone"]).not.toBeNull();
    expect(
      club.refusal(
        "billing.invoice:get",
        "01a2be72-602b-7788-b6fb-23e6ef87a9a0"
      )
    ).toBeDefined();
  });

  it("a sponsor's contract by what was paid of it, and a coach by the branches", () => {
    const club = openClub();
    const contract = club.add("contracts.contract", {
      partner: "Yıldız Un",
      subject: "Forma",
      starts_on: "2026-01-01",
      ends_on: "2027-06-30",
      amount: 1_000_000,
      warn_days: 30,
    });
    club.call("contracts.accrue", {
      contract: contract.id,
      amount: 600_000,
      dueOn: TODAY,
      months: 1,
    });
    collect(club, String(contract["account"]), 200_000);
    expect(club.page("contracts.contract").rows).toMatchObject([
      { paid: 200_000, owed: 400_000 },
    ]);
    const swim = club.add("staff.skill", { name: "Yüzme" });
    club.add("staff.employee", {
      name: "Can",
      title: "Antrenör",
      skills: [swim.id],
    });
    club.add("staff.employee", { name: "Efe", title: "Büro" });
    expect(
      club
        .page("staff.employee")
        .rows.map(({ name, skill_names: names }) => [name, names])
    ).toEqual([
      ["Can", "Yüzme"],
      ["Efe", null],
    ]);
  });
});

it("a flat's receipt, invoice and reminder say the flat, the phone and what it is for", () => {
  const club = openClub({ program: SITE });
  const unit = club.add("units.unit", { name: "B 12", kind: "apartment" });
  const { id: owner } = club.person("Ada", { phone: "0532 700 10 01" });
  club.call("units.owner.change", {
    unit: unit.id,
    role: "owner",
    contact: owner,
    on: "2026-01-01",
  });
  const [held] = club.call<{ account: string }[]>("units.history", {
    unit: unit.id,
  });
  const account = held?.account ?? "";
  const written = club.call<{ id: string }>("billing.charge", {
    account,
    item: itemOf(club),
    amount: 60_000,
    dueOn: "2026-12-01",
    description: "Kasım aidatı",
  });
  const { movement } = club.call<{ movement: string }>("billing.collect", {
    account,
    amount: 20_000,
    method: "cash",
  });
  const paper = (output: string, record: string, params = {}): string =>
    club.call<{ html: string }>("outputs.render", { output, record, params })
      .html;
  const PHONE = /532 ?700 ?10 ?01/;
  const receipt = paper("payment", movement);
  expect(receipt).toContain("Kasım aidatı · B 12");
  expect(receipt).toMatch(PHONE);
  const { id } = club.call<{ id: string }>("billing.invoice.draft", {
    account,
    accruals: [written.id],
  });
  const invoice = paper("invoice", id);
  expect(invoice).toContain("Kasım aidatı · B 12");
  expect(invoice).toMatch(PHONE);
  const letter = paper("letter", account, { kind: "payment-reminder" });
  expect(letter).toMatch(/B 12 · .*532 700 10 01/);
});

it("a family is one line of the debts, with each child's part, found by a child's name", () => {
  const club = openClub();
  const mother = club.person("Ayşe Kaya");
  const enrol = (name: string): Enrolled =>
    club.call("enrollment.wizard.submit", {
      person: { name },
      guardian: { id: mother.id },
      service: service(club, { name: `${name} dersi`, price: 1_250_000 }).id,
      startsOn: "2026-12-01",
    });
  const [kaan] = [enrol("Kaan"), enrol("Ece")] as const;
  const family = {
    kind: "family",
    balance: 2_500_000,
    shares: [
      // She takes part herself, and owes nothing of her own.
      { name: "Ayşe Kaya", amount: 0 },
      { name: "Ece", amount: 1_250_000 },
      { name: "Kaan", amount: 1_250_000 },
    ],
  };
  expect(club.page("party.account").rows).toMatchObject([family]);
  expect(club.page("party.account", { search: "kaan" }).rows).toMatchObject([
    family,
  ]);
  // What stands on a child's own account is asked for there: it is a line of its own.
  club.owe(club.accountOf(kaan.contact), 5_000, TODAY);
  expect(
    club
      .page("party.account")
      .rows.map(({ kind }) => kind)
      .toSorted()
  ).toEqual(["family", "person"]);
});

it("asks about a count that is a thousand lira off", () => {
  const club = openClub();
  const { account } = club.call<Enrolled>("enrollment.wizard.submit", {
    person: { name: "Ada" },
    service: service(club).id,
    startsOn: "2026-12-01",
  });
  collect(club, account, 10_000);
  const { tills } = club.call<{
    tills: [{ summary: { session: { id: string }; expected: number } }];
  }>("treasury.session.read", {});
  const { session, expected } = tills[0].summary;
  const count = (more: object = {}) =>
    club.answer("treasury.session.close", {
      counts: [
        {
          sessionId: session.id,
          counted: expected + 150_000,
          note: "Fazla çıktı",
          ...more,
        },
      ],
    });
  expect(count()).toMatchObject({
    ok: false,
    details: { accept: "large_difference" },
  });
  expect(count({ accept: ["large_difference"] })).toMatchObject({ ok: true });
});

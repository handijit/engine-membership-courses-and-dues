import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Enrolled = { enrollment: string; contact: string; account: string };
type State = {
  readonly balance: number;
  readonly offered: number;
  readonly shares: readonly { name: string; amount: number }[];
};
type Line = {
  readonly amount: number;
  readonly open: number;
  readonly takenOff: number;
};

const itemOf = (club: Club): string =>
  club.page("catalog.revenue-item").rows[0]?.id as string;
const service = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("catalog.service", {
    name: "Kurs",
    kind: "term_course",
    price: 1_200_000,
    revenue_item: itemOf(club),
    billing_period: "installments",
    ...values,
  });
/** Elif and Ece of one mother, each with a course of their own on the family's account. */
const openFamily = () => {
  const club = openClub();
  const mother = club.person("Ayşe Kaya");
  const enrol = (name: string, price: number): Enrolled =>
    club.call("enrollment.wizard.submit", {
      person: { name },
      guardian: { id: mother.id },
      service: service(club, { name, price }).id,
      startsOn: TODAY,
      installments: 2,
    });
  const [elif, ece] = [enrol("Elif", 400_000), enrol("Ece", 720_000)];
  const { account } = ece;
  const linesOf = ({ enrollment }: Enrolled): readonly Line[] =>
    club.call<{ lines: readonly Line[] }>("enrollment.detail", { enrollment })
      .lines;
  const owed = (contact: string): unknown =>
    club.get("party.contact", contact)["owed"];
  const collect = (amount: number, contact: string | null = null) =>
    club.call<{ movement: string }>("billing.collect", {
      account,
      amount,
      method: "cash",
      contact,
    });
  return { club, mother, elif, ece, account, linesOf, owed, collect };
};

describe("whose a debt of the family's account is", () => {
  it("closes with the money taken for a child their debts first, then the family's", () => {
    const { club, elif, ece, account, linesOf, collect } = openFamily();
    expect(elif.account).toBe(account);
    const state = (contact: string | null): State =>
      club.call("party.account.state", { account, contact });
    expect(state(null)).toMatchObject({
      balance: 1_120_000,
      offered: 560_000,
      shares: [
        { name: "Elif", amount: 200_000 },
        { name: "Ece", amount: 360_000 },
      ],
    });
    expect(state(ece.contact)).toMatchObject({ offered: 360_000 });
    collect(360_000, ece.contact);
    expect(linesOf(ece).map(({ open }) => open)).toEqual([0, 360_000]);
    expect(linesOf(elif).map(({ open }) => open)).toEqual([200_000, 200_000]);
    // More than theirs goes on to the oldest of the account.
    collect(460_000, ece.contact);
    expect(linesOf(ece).map(({ open }) => open)).toEqual([0, 0]);
    expect(linesOf(elif).map(({ open }) => open)).toEqual([100_000, 200_000]);
    // Said for nobody, the oldest day's closes first.
    collect(100_000);
    expect(linesOf(elif).map(({ open }) => open)).toEqual([0, 200_000]);
  });

  it("writes what is charged by hand on the family's account, for the child", () => {
    const { club, mother, elif, ece, account, owed, collect } = openFamily();
    const { id } = club.call<{ id: string }>("billing.charge", {
      account,
      contact: elif.contact,
      item: itemOf(club),
      amount: 150_000,
      dueOn: TODAY,
      description: "Kitap",
    });
    expect([mother.id, elif.contact, ece.contact].map(owed)).toEqual([
      1_270_000, 550_000, 720_000,
    ]);
    const accounts = club.call<
      readonly { kind: string; own: { balance: number } | null }[]
    >("party.accounts", { contact: elif.contact });
    expect(accounts.map(({ kind, own }) => [kind, own?.balance])).toEqual([
      ["person", undefined],
      ["family", 550_000],
    ]);
    collect(1_270_000, elif.contact);
    expect([mother.id, elif.contact, ece.contact].map(owed)).toEqual([0, 0, 0]);
    expect(
      club.page("party.contact", { filters: { debtor: true } }).total
    ).toBe(0);
    expect(
      club.why("billing.charge.reverse", { accrual: id, reason: "Yanlış" })
    ).toBe("");
  });

  it("says on the receipt and in the statement whose each debt is", () => {
    const { club, ece, account, collect } = openFamily();
    const { movement } = collect(360_000, ece.contact);
    const receipt = club.call<{ html: string }>("outputs.render", {
      output: "payment",
      record: movement,
    }).html;
    expect(receipt).toContain("Ece: Ece");
    expect(receipt).not.toContain("Elif: ");
    // Five debts closed at once: four by name, the rest counted.
    for (const text of ["Kitap", "Defter", "Gezi"])
      club.call("billing.charge", {
        account,
        item: itemOf(club),
        amount: 1_000,
        dueOn: "2027-01-05",
        description: text,
      });
    const all = collect(763_000);
    expect(
      club.call<{ html: string }>("outputs.render", {
        output: "payment",
        record: all.movement,
      }).html
    ).toContain("2 borç daha");
    const statement = club.call<{ html: string }>("outputs.render", {
      output: "account-statement",
      record: account,
    }).html;
    // Under "Kişi", with no number: a charge has no document of its own.
    expect(statement).toContain("<th>Kişi</th>");
    for (const name of ["Elif", "Ece"])
      expect(statement).toMatch(
        new RegExp(
          `<td>Borç</td><td[^>]*></td><td[^>]*>${name}</td><td>${name} 1\\. taksit</td>`,
          "u"
        )
      );
    expect(statement).toMatch(
      /<td>Tahsilat<\/td><td[^>]*>TH-2026-000001<\/td><td[^>]*><\/td><td>Nakit<\/td>/u
    );
  });

  it("says in the lists what of the debt is due and what is late", () => {
    const { club, account } = openFamily();
    club.call("party.openingDebt", {
      account,
      amount: 5_000,
      on: "2026-10-01",
    });
    expect(club.get("party.account", account)).toMatchObject({
      balance: 1_125_000,
      due_amount: 565_000,
      late_amount: 5_000,
    });
  });

  it("takes money that came yesterday, and none of tomorrow", () => {
    const { club, account } = openFamily();
    const pay = { account, amount: 1_000, method: "cash" };
    const { movement } = club.call<{ movement: string }>("billing.collect", {
      ...pay,
      on: "2026-12-20",
    });
    expect(club.call("billing.payment.detail", { movement })).toMatchObject({
      date: "2026-12-20",
    });
    expect(club.why("billing.collect", { ...pay, on: "2027-01-02" })).toContain(
      "bugünden sonra olamaz"
    );
  });

  it("follows the child whose card is made one with another", () => {
    const { club, elif, account, owed } = openFamily();
    const twin = club.person("Elif Kaya");
    club.call("billing.charge", {
      account,
      contact: elif.contact,
      item: itemOf(club),
      amount: 150_000,
      dueOn: TODAY,
    });
    club.call("party.duplicates.merge", {
      keep: twin.id,
      merge: elif.contact,
      version: club
        .call<readonly { id: string; version: number }[]>(
          "party.duplicates.find",
          { name: "Elif" }
        )
        .find(({ id }) => id === elif.contact)?.version,
    });
    expect(owed(twin.id)).toBe(550_000);
  });

  it("counts a late charge with whom its debt is of", () => {
    let now = Date.parse(`${TODAY}T09:00:00Z`);
    const club = openClub({ now: () => now });
    const mother = club.person("Ayşe");
    const child = club.person("Can");
    const family = club.add("party.account", {
      name: "Kaya",
      kind: "family",
      contact: mother.id,
      members: [child.id],
    });
    const rule = club.add("catalog.late-rule", {
      name: "Aylık %5",
      rate_pct2: 500,
    });
    const item = club.add("catalog.revenue-item", {
      name: "Kitap",
      late_rule: rule.id,
    });
    club.call("billing.charge", {
      account: family.id,
      contact: child.id,
      item: item.id,
      amount: 100_000,
      dueOn: TODAY,
    });
    now = Date.parse("2027-01-21T09:00:00Z");
    const on = "2027-01-21";
    const late = club.call<readonly { base: string; amount: number }[]>(
      "billing.late.preview",
      { on }
    );
    expect(late).toHaveLength(1);
    club.call("billing.late.apply", {
      on,
      bases: late.map(({ base }) => base),
    });
    expect(club.get("party.contact", child.id)["owed"]).toBe(
      100_000 + (late[0]?.amount as number)
    );
  });
});

describe("leaving an enrolment nothing says the end of", () => {
  it("asks how much was used, and makes up no days (nobody owes it all on the first day)", () => {
    const club = openClub();
    const { enrollment } = club.call<Enrolled>("enrollment.wizard.submit", {
      person: { name: "Ada" },
      service: service(club).id,
      startsOn: TODAY,
      installments: 7,
    });
    const given = { enrollment, on: TODAY, reason: "", payout: "cash" };
    expect(club.why("enrollment.cancel", given)).toContain("bitişi yok");
    expect(
      club.why("enrollment.cancel", { ...given, usedAmount: 1_200_001 })
    ).toContain("ücretten çok olamaz");
    expect(
      club.call("enrollment.cancel.preview", {
        enrollment,
        on: TODAY,
        usedAmount: 100_000,
      })
    ).toMatchObject({ basis: "amount", earned: 100_000, owed: 100_000 });
    club.call("enrollment.cancel", { ...given, usedAmount: 0 });
    const { lines, refund } = club.call<{
      lines: readonly Line[];
      refund: Row;
    }>("enrollment.detail", { enrollment });
    // Nobody paid them: they were taken off.
    const debts = lines.filter(({ amount }) => amount > 0);
    expect(debts).toHaveLength(7);
    for (const { amount, open, takenOff } of debts)
      expect([open, takenOff]).toEqual([0, amount]);
    expect(refund["reason"]).toBe("Neden yazılmadı");
  });
});

describe("the price before it is saved", () => {
  const preview = (club: Club, input: object) =>
    club.call<Record<string, unknown>>("catalog.price.preview", input);

  it("says what the first days of dues come to, as they are then written", () => {
    const club = openClub();
    const { id } = service(club, { billing_period: "monthly", price: 90_000 });
    const seen = preview(club, { service: id, startsOn: "2026-12-28" });
    expect(seen).toMatchObject({
      billing: "monthly",
      most: 1,
      needsEnd: false,
      first: {
        label: "Aralık 2026",
        amount: 11_613,
        usedDays: 4,
        periodDays: 31,
      },
    });
    const { enrollment } = club.call<Enrolled>("enrollment.wizard.submit", {
      person: { name: "Burak" },
      service: id,
      startsOn: "2026-12-28",
    });
    expect(club.call("enrollment.detail", { enrollment })).toMatchObject({
      lines: [{ amount: 11_613 }],
    });
  });

  it("asks for the last day where nothing says it, and offers the last instalment's", () => {
    const club = openClub();
    const of = (values: object, more: object = {}) =>
      preview(club, { service: service(club, values as never).id, ...more });
    expect(
      of({ name: "A" }, { installments: 3, firstDueOn: TODAY })
    ).toMatchObject({ needsEnd: true, suggestedEnd: "2027-02-22" });
    expect(of({ name: "B" })).toMatchObject({
      needsEnd: true,
      suggestedEnd: null,
    });
    expect(of({ name: "C" }, { endsOn: "2027-06-01" })).toMatchObject({
      needsEnd: false,
    });
    expect(of({ name: "D", duration_days: 90 })).toMatchObject({
      needsEnd: false,
    });
    expect(of({ name: "E", kind: "one_time" })).toMatchObject({
      needsEnd: false,
    });
    expect(
      of({
        name: "F",
        kind: "entitlement_pack",
        entitlement_unit: "session",
        entitlement_amount: 10,
      })
    ).toMatchObject({ needsEnd: false });
  });

  it("takes the price agreed by word and what is paid at once", () => {
    const club = openClub();
    const { id } = service(club);
    const given = {
      service: id,
      agreed: 1_050_000,
      downPayment: 200_000,
      installments: 2,
      firstDueOn: "2027-01-22",
    };
    const plan = [
      { dueOn: TODAY, amount: 200_000 },
      { dueOn: "2027-01-22", amount: 425_000 },
      { dueOn: "2027-02-22", amount: 425_000 },
    ];
    expect(preview(club, given)).toMatchObject({
      list: 1_200_000,
      net: 1_050_000,
      plan,
    });
    const { enrollment } = club.call<Enrolled>("enrollment.wizard.submit", {
      person: { name: "Ada" },
      startsOn: TODAY,
      ...given,
    });
    expect(club.call("enrollment.detail", { enrollment })).toMatchObject({
      row: { net_amount: 1_050_000 },
      lines: plan,
    });
    expect(
      club.why("catalog.price.preview", { ...given, downPayment: 1_050_000 })
    ).toContain("ücretten az");
    const monthly = service(club, { name: "Aylık", billing_period: "monthly" });
    expect(
      club.why("catalog.price.preview", {
        service: monthly.id,
        downPayment: 1,
      })
    ).toContain("peşinat yok");
  });
});

describe("the month's dues", () => {
  it("marks who is gone while the enrolment runs, and makes nobody late before they came", () => {
    const club = openClub();
    const { id } = service(club, { billing_period: "monthly", price: 90_000 });
    const enrol = (name: string) =>
      club.call<Enrolled>("enrollment.wizard.submit", {
        person: { name },
        service: id,
        startsOn: "2026-12-20",
        isFirstCharged: false,
      });
    const [ada, burak] = [enrol("Ada"), enrol("Burak")];
    club.change("party.contact", club.get("party.contact", burak.contact), {
      status: "passive",
    });
    const run = club.call<{
      token: string;
      lines: readonly { enrollment: string; isLeft: boolean }[];
    }>("billing.run.preview", { month: "2026-12" });
    expect(run.lines.map(({ isLeft }) => isLeft)).toEqual([false, true]);
    club.call("billing.run.post", {
      month: "2026-12",
      token: run.token,
      dueOn: "2026-12-05",
      exclude: [burak.enrollment],
    });
    expect(
      club.call("enrollment.detail", { enrollment: ada.enrollment })
    ).toMatchObject({ lines: [{ dueOn: "2026-12-20" }] });
  });
});

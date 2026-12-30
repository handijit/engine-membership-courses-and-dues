import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Detail = {
  readonly row: Row;
  readonly lines: readonly {
    id: string;
    label: string;
    dueOn: string;
    amount: number;
    open: number;
    isUnused: boolean;
  }[];
  readonly rights: readonly { granted: number; remaining: number }[];
  readonly freezes: readonly { id: string; days: number }[];
  readonly discounts: readonly { name: string; amount: number }[];
  readonly refund: Record<string, unknown> | null;
};
type Preview = {
  readonly basis: string;
  readonly used: number;
  readonly total: number;
  readonly contract: number;
  readonly counted: readonly { from: string; to: string }[];
  readonly paid: number;
  readonly nonRefundable: number;
  readonly earned: number;
  readonly deduction: number;
  readonly kept: number;
  readonly refund: number;
  readonly owed: number;
  readonly payBy: string | null;
};
type Enrolled = { enrollment: string; contact: string; account: string };

const service = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("catalog.service", {
    name: "İngilizce A1",
    kind: "term_course",
    price: 1_001_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "installments",
    ...values,
  });
const discount = (club: Club, values: Record<string, unknown>): Row =>
  club.add("catalog.discount", { active: true, joins: true, ...values });
const enrol = (club: Club, values: Record<string, unknown>): Enrolled =>
  club.call("enrollment.wizard.submit", {
    person: { name: "Elif Kaya" },
    startsOn: TODAY,
    ...values,
  });
/** An enrolment of a service made with the given columns, its fee paid in money when asked. */
const enrolled = (
  club: Club,
  values: Record<string, unknown>,
  { paid = 0, ...given }: Record<string, unknown> & { paid?: number } = {}
): Enrolled => {
  const made = enrol(club, { service: service(club, values).id, ...given });
  if (paid > 0) club.pay(made.account, paid, TODAY);
  return made;
};
const cancel = (club: Club, enrollment: string, values = {}): Preview =>
  club.call("enrollment.cancel", {
    enrollment,
    on: TODAY,
    reason: "Taşındı",
    payout: "cash",
    // Asked for only where nothing says when it ends.
    usedAmount: 0,
    ...values,
  });
const preview = (club: Club, enrollment: string, on = TODAY): Preview =>
  club.call("enrollment.cancel.preview", { enrollment, on });
const cashIn = (club: Club): number =>
  (
    club
      .engine()
      .data.db.prepare(
        "SELECT COALESCE(SUM(amount), 0) AS n FROM treasury_movement"
      )
      .get() as { n: number }
  ).n;
const detail = (club: Club, enrollment: string): Detail =>
  club.call("enrollment.detail", { enrollment });
const balance = (club: Club, account: string): number =>
  club.call<{ balance: number }>("party.account.state", { account }).balance;

it("the payment plan says the day an instalment was put off to", () => {
  const club = openClub();
  const made = enrolled(club, { kind: "term_course", price: 100_000 });
  const line = () =>
    club.call<{ lines: { movement: string; dueOn: string }[] }>(
      "enrollment.detail",
      { enrollment: made.enrollment }
    ).lines[0];
  club.call("billing.setDue", {
    movement: line()?.movement,
    dueOn: "2027-03-01",
  });
  expect(line()?.dueOn).toBe("2027-03-01");
});

describe("the wizard", () => {
  it("S01: a sibling and a cash discount, four instalments, the family's account", () => {
    const club = openClub();
    discount(club, {
      name: "Kardeş",
      rate_pct2: 1000,
      when: "sibling",
      order_no: 1,
    });
    discount(club, {
      name: "Erken kayıt",
      rate_pct2: 500,
      when: "manual",
      order_no: 2,
    });
    const early = club
      .page("catalog.discount")
      .rows.find(({ name }) => name === "Erken kayıt") as Row;
    const course = service(club);
    const guardian = { name: "Ayşe Kaya", phone: "0532 111 22 33" };
    const first = enrol(club, { guardian, service: course.id });
    expect(detail(club, first.enrollment).row["net_amount"]).toBe(1_001_000);
    const mother = club.page("party.contact", { search: "Ayşe" })
      .rows[0] as Row;
    const second = enrol(club, {
      person: { name: "Can Kaya", birthDate: "2015-04-01" },
      guardian: { id: mother.id },
      service: course.id,
      discounts: [early.id],
      installments: 4,
      firstDueOn: "2027-01-05",
    });
    expect(second.account).toBe(first.account);
    const { row, lines, discounts } = detail(club, second.enrollment);
    expect(row["net_amount"]).toBe(855_855);
    expect(row).toMatchObject({
      number: "K00002",
      contract_no: "S00002",
      state: "active",
    });
    expect(discounts.map(({ amount }) => amount)).toEqual([100_100, 45_045]);
    expect(lines.map(({ amount, dueOn }) => [amount, dueOn])).toEqual([
      [213_963, "2027-01-05"],
      [213_964, "2027-02-05"],
      [213_964, "2027-03-05"],
      [213_964, "2027-04-05"],
    ]);
    expect(balance(club, first.account)).toBe(1_001_000 + 855_855);
    club.call("enrollment.takeBack", { enrollments: [second.enrollment] });
    expect(balance(club, first.account)).toBe(1_001_000);
    expect(club.page("enrollment.enrollment").total).toBe(1);
    // The guardian the wizard wrote is who pays, and none of those paid for.
    const [family] = club.page("party.account", {
      search: "Can Kaya",
      filters: { kind: ["family"] },
    }).rows;
    expect(family).toMatchObject({
      id: first.account,
      name: "Ayşe Kaya ailesi",
    });
    expect(family?.["learners"]).toContain("Can Kaya");
    expect(family?.["learners"]).not.toContain("Ayşe");
  });
  it("counts late only the instalment whose day has passed, wherever the debt is said", () => {
    let now = Date.parse("2026-12-01T09:00:00Z");
    const club = openClub({ now: () => now });
    const { account, contact } = enrol(club, {
      service: service(club, { price: 1_150_000 }).id,
      startsOn: "2026-12-01",
      installments: 4,
      firstDueOn: "2026-12-20",
    });
    now = Date.parse(`${TODAY}T09:00:00Z`);
    const late = { balance: 1_150_000, overdue: 287_500 };
    // Bugün, the account's page, the list of people and the report.
    const today = () =>
      club.call<{ rows: Row[] }>("party.account.debtors", { overdue: true })
        .rows;
    expect(today()).toMatchObject([
      { balance: 1_150_000, overdueAmount: 287_500, overdueDays: 2 },
    ]);
    expect(club.call("party.account.state", { account })).toMatchObject(late);
    expect(
      club.page("party.contact", { filters: { debtor: true } }).rows
    ).toMatchObject([late]);
    expect(club.get("party.contact", contact)).toMatchObject(late);
    expect(
      club.call("dashboard.report.page", {
        id: "debtors",
        request: { limit: 50, filters: {} },
      })
    ).toMatchObject({
      rows: [{ values: { not_due: 862_500, late_1: 287_500 } }],
    });
    club.pay(account, 287_500, TODAY);
    expect(today()).toEqual([]);
  });
  it("writes a child on the family's account, and one without a guardian on their own", () => {
    const club = openClub();
    const { id } = service(club);
    const alone = enrol(club, { service: id });
    expect(alone.account).toBe(club.accountOf(alone.contact));
    const again = enrol(club, {
      service: id,
      person: { id: alone.contact },
      guardian: { name: "Ayşe Kaya" },
    });
    expect(again.account).not.toBe(alone.account);
    // The child is in the family now: the next enrolment needs no guardian said.
    const third = enrol(club, { service: id, person: { id: alone.contact } });
    expect(third.account).toBe(again.account);
    enrol(club, {
      service: id,
      person: { id: alone.contact },
      guardian: {
        id: club.page("party.contact", { search: "Ayşe" }).rows[0]?.id,
      },
    });
    expect(club.call("party.bonds", { contact: alone.contact })).toHaveLength(
      1
    );
    expect(
      club.why("enrollment.wizard.submit", {
        person: { id: alone.contact },
        guardian: { id: alone.contact },
        service: id,
        startsOn: TODAY,
      })
    ).toContain("Kişi kendi velisi olamaz.");
  });

  it("gives the rights, puts the person in the group and ends with the group's period", () => {
    const club = openClub();
    const period = club.add("program.period", {
      name: "2026 Güz",
      kind: "term",
      starts_on: "2026-09-01",
      ends_on: "2027-01-31",
    });
    const group = club.add("program.group", {
      name: "A1 Akşam",
      kind: "course",
      period: period.id,
      capacity: 1,
    });
    const { id } = service(club, {
      entitlement_unit: "session",
      entitlement_amount: 8,
      expires_after_days: 60,
    });
    const first = enrol(club, { service: id, group: group.id });
    const { row, rights } = detail(club, first.enrollment);
    expect(row).toMatchObject({
      ends_on: "2027-01-31",
      remaining: 8,
      group_name: "A1 Akşam",
    });
    expect(rights[0]).toMatchObject({ effectiveExpiresOn: "2027-02-19" });
    expect(
      club.why("enrollment.wizard.submit", {
        person: { name: "Can" },
        service: id,
        group: group.id,
        startsOn: TODAY,
      })
    ).toContain("A1 Akşam: yer yok.");
    enrol(club, {
      person: { name: "Can" },
      service: id,
      group: group.id,
      isSure: true,
    });
    // Who is in the group already stays as they were.
    enrol(club, {
      person: { id: first.contact },
      service: id,
      group: group.id,
    });
    expect(
      club.call("program.group.members", { group: group.id })
    ).toHaveLength(2);
    const late = enrol(club, {
      person: { name: "Ece" },
      service: id,
      group: group.id,
      startsOn: "2027-02-10",
      isSure: true,
    });
    expect(detail(club, late.enrollment).row).toMatchObject({
      ends_on: null,
      state: "waiting",
    });
  });

  it("charges monthly dues for the days left of the first month, or leaves them to the run", () => {
    const club = openClub();
    const monthly = service(club, {
      billing_period: "monthly",
      price: 310_000,
    });
    const now = enrol(club, { service: monthly.id });
    expect(detail(club, now.enrollment).lines).toMatchObject([
      { label: "İngilizce A1 · Aralık 2026", amount: 100_000, dueOn: TODAY },
    ]);
    const later = enrol(club, { service: monthly.id, startsOn: "2027-01-01" });
    expect(detail(club, later.enrollment).lines).toMatchObject([
      { amount: 310_000, dueOn: "2027-01-01" },
    ]);
    const run = enrol(club, { service: monthly.id, isFirstCharged: false });
    expect(detail(club, run.enrollment).lines).toEqual([]);
    const free = enrol(club, {
      service: service(club, {
        name: "Burs",
        billing_period: "monthly",
        price: 0,
      }).id,
    });
    expect(detail(club, free.enrollment)).toMatchObject({
      lines: [],
      hasPlan: false,
    });
  });

  it("does not give away more than half of an advertised fee without a word (MEB md. 54)", () => {
    const club = openClub();
    const half = discount(club, {
      name: "Burs",
      rate_pct2: 6000,
      when: "manual",
      order_no: 1,
    });
    const course = service(club, { refund_regime: "meb" });
    const given = {
      person: { name: "Elif" },
      service: course.id,
      startsOn: TODAY,
      discounts: [half.id],
    };
    // The screen asks about it only where the rule stands.
    const isTight = (of: string): boolean =>
      club.call<{ isTight: boolean }>("catalog.price.preview", {
        service: of,
        discounts: [half.id],
      }).isTight;
    expect(isTight(course.id)).toBe(true);
    expect(isTight(service(club, { name: "Kulüp" }).id)).toBe(false);
    expect(club.refusal("enrollment.wizard.submit", given)).toBe("BLOCKED");
    expect(
      enrol(club, { ...given, isSure: true, hasContract: false })
    ).toBeDefined();
    expect(club.page("enrollment.enrollment").rows[0]).toMatchObject({
      contract_no: null,
    });
    // A course whose lessons were never planned is counted by its days.
    const group = club.add("program.group", { name: "A1", kind: "course" });
    const { enrollment } = enrol(club, {
      service: course.id,
      group: group.id,
      endsOn: "2027-01-20",
    });
    expect(preview(club, enrollment).basis).toBe("days");
  });

  it("is taken back whole while nothing of it is paid or used", () => {
    const club = openClub();
    const group = club.add("program.group", { name: "A1", kind: "course" });
    const monthly = service(club, {
      billing_period: "monthly",
      entitlement_unit: "session",
      entitlement_amount: 4,
    });
    const { enrollment, account, contact } = enrol(club, {
      service: monthly.id,
      group: group.id,
    });
    club.call("enrollment.takeBack", { enrollments: [enrollment] });
    expect(balance(club, account)).toBe(0);
    expect(club.call("program.member.groups", { contact })).toEqual([]);
    expect(club.page("enrollment.enrollment").total).toBe(0);
    const paid = enrol(club, { service: monthly.id, person: { id: contact } });
    club.pay(account, 100, TODAY);
    expect(
      club.why("enrollment.takeBack", { enrollments: [paid.enrollment] })
    ).toContain("iptal edin");
  });

  it("leaves nothing that holds a person written down by mistake", () => {
    const club = openClub();
    const group = club.add("program.group", { name: "A1", kind: "course" });
    const { enrollment, contact, account } = enrolled(
      club,
      { name: "Aylık", price: 100_000, billing_period: "monthly" },
      { group: group.id }
    );
    const { movement } = club.call<{ movement: string }>("billing.collect", {
      account,
      amount: 10_000,
      method: "cash",
    });
    const remove = () => ({
      id: contact,
      version: club.get("party.contact", contact).version,
    });
    expect(club.why("party.contact:remove", remove())).toContain("silinmez");
    club.call("billing.collect.reverse", { movement, reason: "" });
    club.call("enrollment.takeBack", { enrollments: [enrollment] });
    club.call("party.contact:remove", remove());
    expect(club.page("party.contact").total).toBe(0);
  });

  it("is sold in no more instalments than the service allows", () => {
    const club = openClub();
    const why = (values: object, installments: number): string =>
      club.why("enrollment.wizard.submit", {
        person: { name: "Elif Kaya" },
        startsOn: TODAY,
        service: service(club, { name: JSON.stringify(values), ...values }).id,
        installments,
      });
    expect(why({ billing_period: "once" }, 2)).toContain(
      "Bu hizmette taksit yok."
    );
    expect(why({ max_installments: 3 }, 4)).toContain(
      "Bu hizmette en çok 3 taksit olur."
    );
  });

  it("refuses days that end before they begin", () => {
    const club = openClub();
    expect(
      club.why("enrollment.wizard.submit", {
        person: { name: "Elif" },
        service: service(club).id,
        startsOn: TODAY,
        endsOn: "2026-12-01",
      })
    ).toContain("Bitiş başlangıçtan önce olamaz.");
  });
});

describe("an enrolment carried over", () => {
  it("brings the rights left and writes no debt", () => {
    const club = openClub();
    const pack = service(club, {
      entitlement_unit: "session",
      entitlement_amount: 10,
      kind: "entitlement_pack",
    });
    const person = club.person("Deniz Ak");
    const row = club.add("enrollment.enrollment", {
      contact: person.id,
      service: pack.id,
      starts_on: "2026-11-01",
      ends_on: "2027-03-01",
      remaining: 3,
    });
    expect(row).toMatchObject({
      remaining: 3,
      net_amount: 1_001_000,
      state: "active",
      account: club.accountOf(person.id),
    });
    expect(detail(club, row.id).lines).toEqual([]);
    const plain = club.add("enrollment.enrollment", {
      contact: person.id,
      service: pack.id,
      starts_on: "2026-11-01",
      net_amount: 500_000,
    });
    expect(plain).toMatchObject({ remaining: null, net_amount: 500_000 });
    expect(
      club.change("enrollment.enrollment", plain, {
        ends_on: "2026-12-01",
        net_amount: 450_000,
      })
    ).toMatchObject({
      state: "ended",
      net_amount: 450_000,
    });
    expect(
      club.why("enrollment.enrollment:save", {
        id: row.id,
        version: row.version,
        remaining: 9,
      })
    ).toContain("sonradan değişmez");
    club.call("enrollment.enrollment:remove", {
      id: row.id,
      version: row.version,
    });
    expect(club.refusal("enrollment.detail", { enrollment: row.id })).toBe(
      "NOT_FOUND"
    );
    expect(
      club.why("party.contact:remove", {
        id: person.id,
        version: person.version,
      })
    ).toContain("Kaydı olan kişi silinmez; durumunu “Ayrıldı” yapın.");
  });

  it("keeps an enrolment that owes, and refuses rights a service does not give", () => {
    const club = openClub();
    const { enrollment } = enrolled(club, {});
    const { version } = detail(club, enrollment).row;
    expect(
      club.refusal("enrollment.enrollment:remove", { id: enrollment, version })
    ).toBe("CONFLICT");
    expect(
      club.why("enrollment.addEntitlement", { enrollment, units: 2 })
    ).toContain("Bu hizmet ders ya da giriş hakkı vermiyor.");
  });

  it("is found by the person, the state and the last day", () => {
    const club = openClub();
    const { id } = service(club);
    enrol(club, { service: id, endsOn: "2027-01-10" });
    enrol(club, {
      service: id,
      person: { name: "Can Demir" },
      startsOn: "2027-02-01",
    });
    const total = (query: Record<string, unknown>): number =>
      club.page("enrollment.enrollment", query).total;
    expect(total({ search: "demir" })).toBe(1);
    expect(total({ filters: { state: ["waiting"] } })).toBe(1);
    expect(total({ filters: { state: [] } })).toBe(2);
    expect(total({ filters: { "ends-on": { to: "2027-01-31" } } })).toBe(1);
  });
});

describe("freezing", () => {
  const MEMBERSHIP = {
    name: "Aylık üyelik",
    kind: "membership",
    billing_period: "monthly",
    price: 310_000,
    duration_days: 90,
    freeze_allowance_days: 15,
    freeze_allowance_count: 1,
    entitlement_unit: "entry",
    entitlement_amount: 12,
  };

  it("puts the end off, and takes the frozen days off dues already charged", () => {
    const club = openClub();
    const { enrollment, account } = enrolled(club, MEMBERSHIP, {
      startsOn: "2026-12-01",
    });
    expect(balance(club, account)).toBe(310_000);
    club.call("enrollment.freeze", {
      enrollment,
      startsOn: TODAY,
      endsOn: "2026-12-31",
      reason: "Ameliyat",
    });
    const frozen = detail(club, enrollment);
    expect(frozen.row).toMatchObject({
      state: "frozen",
      ends_on: "2027-03-10",
    });
    expect(frozen.lines).toMatchObject([
      { amount: 310_000 },
      { amount: -100_000, label: "Dondurulan günler · Aralık 2026" },
    ]);
    expect(balance(club, account)).toBe(210_000);
    // Back earlier: the days not frozen are owed again and the end comes nearer.
    club.call("enrollment.freeze.end", {
      enrollment,
      freeze: frozen.freezes[0]?.id,
      endsOn: "2026-12-26",
    });
    expect(balance(club, account)).toBe(260_000);
    expect(detail(club, enrollment).row["ends_on"]).toBe("2027-03-05");
    club.call("enrollment.freeze.cancel", {
      enrollment,
      freeze: frozen.freezes[0]?.id,
      reason: "Vazgeçti",
    });
    expect(balance(club, account)).toBe(310_000);
    expect(detail(club, enrollment).row).toMatchObject({
      state: "active",
      ends_on: "2027-02-28",
    });
  });

  it("goes over the allowance only when the user says so", () => {
    const club = openClub();
    const { enrollment } = enrolled(club, MEMBERSHIP);
    const freeze = {
      enrollment,
      startsOn: "2027-01-01",
      endsOn: "2027-01-31",
      reason: "Askerlik",
    };
    expect(club.refusal("enrollment.freeze", freeze)).toBe("BLOCKED");
    club.call("enrollment.freeze", { ...freeze, isSure: true });
    expect(detail(club, enrollment).freezes).toMatchObject([{ days: 31 }]);
    expect(
      club.why("enrollment.freeze", { ...freeze, startsOn: "2026-12-01" })
    ).toContain("Dondurma, kaydın günleri içinde başlar.");
    expect(
      club.refusal("enrollment.freeze.end", {
        enrollment,
        freeze: "yok",
        endsOn: TODAY,
      })
    ).toBe("NOT_FOUND");
  });

  it("leaves a plan's instalments as they are", () => {
    const club = openClub();
    const { enrollment, account } = enrolled(club, {}, { installments: 2 });
    club.call("enrollment.freeze", {
      enrollment,
      startsOn: TODAY,
      endsOn: "2026-12-31",
      reason: "Tatil",
    });
    expect(balance(club, account)).toBe(1_001_000);
    expect(detail(club, enrollment).row["ends_on"]).toBeNull();
  });
});

describe("extending", () => {
  it("adds days and rights, charged or free", () => {
    const club = openClub();
    const { enrollment, account } = enrolled(club, {
      name: "10 ders",
      billing_period: "once",
      kind: "entitlement_pack",
      entitlement_unit: "session",
      entitlement_amount: 10,
      duration_days: 30,
      price: 100_000,
    });
    club.call("enrollment.extend", {
      enrollment,
      days: 10,
      reason: "Kar tatili",
    });
    club.call("enrollment.addEntitlement", {
      enrollment,
      units: 2,
      amount: 20_000,
    });
    const { row, rights } = detail(club, enrollment);
    expect(row).toMatchObject({ remaining: 12, ends_on: "2027-01-30" });
    expect(
      rights.map((each) => (each as unknown as Row)["effectiveExpiresOn"])
    ).toEqual(["2027-01-30", "2027-01-30"]);
    expect(balance(club, account)).toBe(120_000);
    const events = (): readonly { id: string; kind: string }[] =>
      club.call<{ events: { id: string; kind: string }[] }>(
        "enrollment.detail",
        { enrollment }
      ).events;
    expect(
      events()
        .map(({ kind }) => kind)
        .sort()
    ).toEqual(["add_rights", "extend", "join"]);
    for (const { id, kind } of events())
      if (kind === "join")
        expect(
          club.refusal("enrollment.extra.reverse", { event: id, reason: "x" })
        ).toBe("WRONG_STATUS");
      else
        club.call("enrollment.extra.reverse", { event: id, reason: "Yanlış" });
    expect(balance(club, account)).toBe(100_000);
    expect(detail(club, enrollment).row).toMatchObject({
      remaining: 10,
      ends_on: "2027-01-20",
    });
    const open = enrolled(club, { name: "Süresiz" });
    expect(
      club.why("enrollment.extend", {
        enrollment: open.enrollment,
        days: 1,
        reason: "x",
      })
    ).toContain("Bitişi olmayan kayıt uzatılmaz.");
  });
});

describe("leaving", () => {
  const COURSE = {
    name: "16 ders",
    price: 1_600_000,
    billing_period: "installments",
    refund_regime: "meb",
    entitlement_unit: "session",
    entitlement_amount: 16,
  };
  const use = (club: Club, enrollment: string, amount: number): void => {
    club.engine().services.entitlements.ledger.consume({
      owner: { type: "membership.enrollment", id: enrollment },
      amount,
      sourceType: "scheduling.session",
      sourceId: enrollment,
      on: TODAY,
    });
  };

  it("S04 (MEB md. 56/4): a tenth and the lessons taken stay, the rest is paid from the till", () => {
    const club = openClub();
    const { enrollment, account } = enrolled(club, COURSE, { paid: 1_600_000 });
    use(club, enrollment, 10);
    expect(preview(club, enrollment)).toMatchObject({
      basis: "rights",
      nonRefundable: 160_000,
      earned: 1_000_000,
      refund: 440_000,
      payBy: "2027-01-22",
    });
    cancel(club, enrollment);
    expect(balance(club, account)).toBe(0);
    expect(cashIn(club)).toBe(1_160_000);
    expect(detail(club, enrollment)).toMatchObject({
      row: { state: "cancelled", remaining: 0 },
      refund: { refund_amount: 440_000, payout: "cash" },
    });
    expect(
      club.refusal("enrollment.cancel", {
        enrollment,
        on: TODAY,
        reason: "x",
        payout: "cash",
      })
    ).toBe("ALREADY_REFUNDED");
    expect(
      club.why("enrollment.cancel.preview", { enrollment, on: TODAY })
    ).toContain("Bu kayıt iptal edilmiş.");
    club.call("enrollment.cancel.reverse", {
      enrollment,
      reason: "Yanlış kişi",
    });
    expect(balance(club, account)).toBe(0);
    expect(cashIn(club)).toBe(1_600_000);
    expect(detail(club, enrollment)).toMatchObject({
      row: { state: "active", remaining: 6 },
      refund: null,
    });
    // It may be cancelled again, the money left on the account this time.
    cancel(club, enrollment, { payout: "credit_left" });
    expect(balance(club, account)).toBe(-440_000);
    club.call("enrollment.cancel.reverse", { enrollment, reason: "Kaldı" });
    expect(
      club.why("enrollment.cancel.reverse", { enrollment, reason: "x" })
    ).toContain("Bu kayıt iptal edilmemiş.");
  });

  describe("ends the stays in groups the enrolment brought", () => {
    type Stay = { groupName: string; from: string; to: string | null };
    const NEXT = "2027-01-01";
    const open = () => {
      const club = openClub();
      const [a, b] = ["A", "B"].map((name) =>
        club.add("program.group", { name })
      ) as [Row, Row];
      const stays = (contact: string) =>
        club
          .call<Stay[]>("program.member.groups", { contact })
          .map(({ groupName, from, to }) => [groupName, from, to])
          .sort();
      const count = (group: Row) =>
        club.get("program.group", group.id)["members"];
      const move = (contact: string, input: object) =>
        club.call("program.member.move", { contact, on: TODAY, ...input });
      return { club, a, b, stays, count, move };
    };

    it("in the group the child was moved to as well", () => {
      const { club, a, b, stays, count, move } = open();
      const { enrollment, contact } = enrolled(
        club,
        {},
        { group: a.id, startsOn: "2026-12-01" }
      );
      move(contact, { from: a.id, to: b.id });
      expect(count(b)).toBe(1);
      cancel(club, enrollment);
      expect(stays(contact)).toEqual([
        ["A", "2026-12-01", "2026-12-21"],
        ["B", TODAY, TODAY],
      ]);
      club.call("enrollment.cancel.reverse", { enrollment, reason: "Kaldı" });
      expect(stays(contact)).toEqual([
        ["A", "2026-12-01", "2026-12-21"],
        ["B", TODAY, null],
      ]);
      expect(count(b)).toBe(1);
    });

    it("gives back the move that was still to come and the days as they were", () => {
      const { club, a, b, stays, move } = open();
      const { enrollment, contact } = enrolled(
        club,
        {},
        { group: a.id, startsOn: "2026-12-01" }
      );
      move(contact, { from: a.id, to: b.id, on: NEXT });
      const before = stays(contact);
      expect(before).toEqual([
        ["A", "2026-12-01", "2026-12-31"],
        ["B", NEXT, null],
      ]);
      cancel(club, enrollment);
      expect(stays(contact)).toEqual([["A", "2026-12-01", TODAY]]);
      club.call("enrollment.cancel.reverse", { enrollment, reason: "Kaldı" });
      expect(stays(contact)).toEqual(before);
    });

    it("leaves what the user put in its place meanwhile", () => {
      const { club, a, b, stays, move } = open();
      const { enrollment, contact } = enrolled(
        club,
        {},
        { group: a.id, startsOn: "2026-12-01" }
      );
      move(contact, { from: a.id, to: b.id, on: NEXT });
      cancel(club, enrollment);
      move(contact, { to: b.id, on: "2026-12-23" });
      club.call("enrollment.cancel.reverse", { enrollment, reason: "Kaldı" });
      expect(stays(contact)).toEqual([
        ["A", "2026-12-01", "2026-12-31"],
        ["B", "2026-12-23", null],
      ]);
    });

    it("leaves the group they were put back in before the day they were to move", () => {
      const { club, a, b, stays, move } = open();
      const { enrollment, contact } = enrolled(
        club,
        {},
        { group: a.id, startsOn: "2026-12-01" }
      );
      move(contact, { from: a.id, to: b.id, on: NEXT });
      cancel(club, enrollment);
      move(contact, { to: a.id, on: "2026-12-23" });
      club.call("enrollment.cancel.reverse", { enrollment, reason: "Kaldı" });
      expect(stays(contact).filter(([group]) => group === "A")).toEqual([
        ["A", "2026-12-01", TODAY],
        ["A", "2026-12-23", null],
      ]);
    });

    it("of one who was in the group before enrolling, or was put in one after", () => {
      const { club, a, b, count, move } = open();
      const [ada, can] = [club.person("Ada Ak"), club.person("Can Er")];
      move(ada.id, { to: a.id });
      const first = enrolled(club, {}, { person: { id: ada.id }, group: a.id });
      const second = enrolled(club, {}, { person: { id: can.id } });
      move(can.id, { to: b.id });
      expect([count(a), count(b)]).toEqual([1, 1]);
      cancel(club, first.enrollment, { on: "2026-12-22" });
      cancel(club, second.enrollment, { on: "2026-12-22" });
      for (const group of [a, b])
        expect(
          club
            .call<Stay[]>("program.group.members", { group: group.id })
            .map(({ to }) => to)
        ).toEqual([TODAY]);
    });

    it("and a lesson of the new group is taken from the enrolment that came with the child", () => {
      const { club, a, b, move } = open();
      const { contact, enrollment } = enrolled(club, COURSE, {
        group: a.id,
        startsOn: "2026-12-01",
      });
      move(contact, { from: a.id, to: b.id });
      const lesson = club.call<{ id: string }>("schedule.session.save", {
        group: b.id,
        startsAt: `${TODAY}T18:00`,
        duration: 60,
      });
      expect(
        club.call<{ people: unknown[] }>("attendance.list", {
          session: lesson.id,
        }).people
      ).toMatchObject([{ enrollment }]);
    });
  });

  it("MEB md. 56/4: a course's lessons are counted by their minutes", () => {
    const club = openClub();
    const group = club.add("program.group", { name: "A1" });
    const { enrollment } = enrolled(
      club,
      { ...COURSE, entitlement_unit: null, entitlement_amount: null },
      { paid: 1_600_000, group: group.id, startsOn: "2026-12-01" }
    );
    for (const day of ["2026-12-10", "2026-12-17", "2027-01-07", "2027-01-14"])
      club.call("schedule.session.save", {
        group: group.id,
        startsAt: `${day}T18:00`,
        duration: 90,
      });
    expect(preview(club, enrollment)).toMatchObject({
      basis: "lesson_minutes",
      used: 180,
      total: 360,
      refund: 640_000,
    });
  });

  it("MEB md. 56/3: who leaves before the course begins loses a tenth only", () => {
    const club = openClub();
    const { enrollment } = enrolled(club, COURSE, {
      paid: 1_600_000,
      startsOn: "2027-01-10",
    });
    expect(preview(club, enrollment)).toMatchObject({
      used: 0,
      kept: 160_000,
      refund: 1_440_000,
    });
  });

  it("owes what is kept above what was paid, the first instalment still due on its day", () => {
    const club = openClub();
    const { enrollment, account } = enrolled(club, COURSE, {
      installments: 4,
      firstDueOn: "2027-01-05",
    });
    use(club, enrollment, 2);
    expect(cancel(club, enrollment)).toMatchObject({
      kept: 360_000,
      refund: 0,
      owed: 360_000,
    });
    expect(balance(club, account)).toBe(360_000);
    expect(detail(club, enrollment)).toMatchObject({
      refund: { payout: "none" },
    });
    expect(detail(club, enrollment).lines.map(({ open }) => open)).toEqual([
      360_000, 0, 0, 0,
    ]);
  });

  it("Kreş md. 49: a nursery gives back the days after the child left, whole", () => {
    const club = openClub();
    const { enrollment, account } = enrolled(
      club,
      {
        name: "Kreş",
        price: 3_100_000,
        billing_period: "monthly",
        refund_regime: "creche",
      },
      { paid: 3_100_000, startsOn: "2026-12-01" }
    );
    expect(preview(club, enrollment, "2026-12-21")).toMatchObject({
      basis: "days",
      used: 21,
      total: 31,
      deduction: 0,
      refund: 1_000_000,
      payBy: null,
    });
    cancel(club, enrollment, { on: "2026-12-21", payout: "wire_transfer" });
    expect(balance(club, account)).toBe(0);
    expect(cashIn(club)).toBe(2_100_000);
  });

  it("Abonelik md. 16, 25: a member gets the unused days, less the smaller of the two of a commitment", () => {
    const club = openClub();
    const campaign = discount(club, {
      name: "Kampanya",
      rate_pct2: 5000,
      when: "manual",
      order_no: 1,
    });
    const values = {
      name: "100 gün",
      kind: "membership",
      billing_period: "once",
      price: 1_000_000,
      duration_days: 100,
      refund_regime: "subscription",
    };
    const plain = enrolled(club, values, {
      paid: 1_000_000,
      startsOn: "2026-12-13",
    });
    expect(preview(club, plain.enrollment)).toMatchObject({
      used: 10,
      total: 100,
      deduction: 0,
      refund: 900_000,
      payBy: "2027-01-06",
    });
    const committed = enrolled(
      club,
      { ...values, name: "Taahhütlü" },
      {
        paid: 500_000,
        startsOn: "2026-12-13",
        discounts: [campaign.id],
      }
    );
    expect(preview(club, committed.enrollment)).toMatchObject({
      earned: 50_000,
      deduction: 50_000,
      refund: 400_000,
    });
  });

  it("does not count a freeze's credit as money paid", () => {
    const club = openClub();
    const { enrollment, account } = enrolled(
      club,
      {
        name: "Aylık",
        price: 310_000,
        billing_period: "monthly",
        freeze_allowance_days: 30,
      },
      { startsOn: "2026-12-01" }
    );
    club.call("enrollment.freeze", {
      enrollment,
      startsOn: "2026-12-02",
      endsOn: "2026-12-11",
      reason: "Tatil",
    });
    club.pay(account, 210_000, TODAY);
    expect(preview(club, enrollment)).toMatchObject({
      contract: 210_000,
      paid: 210_000,
      used: 12,
      total: 21,
      refund: 90_000,
    });
    // A bill paid before the freeze: its credit is already on the account.
    const early = enrolled(
      club,
      {
        name: "Önce ödeyen",
        price: 310_000,
        billing_period: "monthly",
        freeze_allowance_days: 30,
      },
      {
        person: { name: "Can" },
        startsOn: "2026-12-01",
        paid: 310_000,
      }
    );
    club.call("enrollment.freeze", {
      enrollment: early.enrollment,
      startsOn: "2026-12-02",
      endsOn: "2026-12-11",
      reason: "Tatil",
    });
    expect(balance(club, early.account)).toBe(-100_000);
    cancel(club, early.enrollment);
    expect(balance(club, early.account)).toBe(0);
  });

  it("cancels what was carried over without any money", () => {
    const club = openClub();
    const person = club.person("Deniz");
    const group = club.add("program.group", { name: "A1", kind: "course" });
    const { id: enrollment } = club.add("enrollment.enrollment", {
      contact: person.id,
      service: service(club, { billing_period: "once" }).id,
      starts_on: "2026-12-01",
      group: group.id,
    });
    expect(cancel(club, enrollment)).toMatchObject({
      contract: 0,
      used: 0,
      total: 1,
      refund: 0,
      owed: 0,
    });
    expect(
      club.call("program.member.groups", { contact: person.id })
    ).toMatchObject([{ to: TODAY }]);
    club.call("enrollment.cancel.reverse", { enrollment, reason: "Kaldı" });
    expect(
      club.call("program.member.groups", { contact: person.id })
    ).toMatchObject([{ to: null }]);
    expect(
      club.why("enrollment.cancel", {
        enrollment,
        on: "2026-12-30",
        reason: "x",
        payout: "cash",
      })
    ).toContain("Ayrılış günü bugünden sonra olamaz.");
  });

  it("says which months are counted, and which paid one was of the days after the leaving", () => {
    const club = openClub();
    const { enrollment, account } = enrolled(
      club,
      { name: "Aylık", price: 3_100_000, billing_period: "monthly" },
      { startsOn: "2026-12-01", endsOn: "2027-06-30", paid: 3_100_000 }
    );
    const { token } = club.call<{ token: string }>("billing.run.preview", {
      month: "2027-01",
    });
    club.call("billing.run.post", {
      month: "2027-01",
      token,
      dueOn: "2027-01-10",
    });
    club.pay(account, 3_100_000, TODAY);
    const flags = (): readonly boolean[] =>
      detail(club, enrollment)
        .lines.filter(({ amount }) => amount > 0)
        .map(({ isUnused }) => isUnused);
    expect(flags()).toEqual([false, false]);
    expect(preview(club, enrollment).counted).toEqual([
      { from: "2026-12-01", to: "2026-12-31" },
      { from: "2027-01-01", to: "2027-01-31" },
    ]);
    // What was sold beside the dues is of no month.
    club.call("enrollment.extend", {
      enrollment,
      days: 5,
      amount: 10_000,
      reason: "Uzatma",
    });
    cancel(club, enrollment);
    expect(flags()).toEqual([false, false, true]);
  });

  it("takes who had not begun out of the group, dues of later months whole", () => {
    const club = openClub();
    const group = club.add("program.group", { name: "A1", kind: "course" });
    const { enrollment, account, contact } = enrolled(
      club,
      { name: "Aylık", price: 100_000, billing_period: "monthly" },
      {
        startsOn: "2027-01-01",
        group: group.id,
      }
    );
    expect(cancel(club, enrollment)).toMatchObject({ used: 0, kept: 0 });
    expect(balance(club, account)).toBe(0);
    expect(club.call("program.member.groups", { contact })).toEqual([]);
  });
});

describe("renewing", () => {
  it("writes a new enrolment at today's price with the same plan", () => {
    const club = openClub();
    const course = service(club, { duration_days: 30 });
    const { enrollment, account } = enrol(club, {
      service: course.id,
      installments: 2,
      startsOn: "2026-12-01",
    });
    club.change("catalog.service", club.get("catalog.service", course.id), {
      price: 1_200_000,
    });
    expect(
      club.why("enrollment.renew", {
        enrollments: [enrollment],
        startsOn: "2026-12-30",
      })
    ).toContain("Yeni süre, eskisi bittikten sonra başlar.");
    const [next] = club.call<Enrolled[]>("enrollment.renew", {
      enrollments: [enrollment],
      startsOn: "2026-12-31",
    });
    const made = detail(club, (next as Enrolled).enrollment);
    expect(made.row).toMatchObject({
      net_amount: 1_200_000,
      ends_on: "2027-01-29",
    });
    expect(made.lines).toHaveLength(2);
    expect(balance(club, account)).toBe(2_201_000);
    const carried = club.add("enrollment.enrollment", {
      contact: club.person("Ece").id,
      service: course.id,
      starts_on: "2026-11-01",
    });
    const [plain] = club.call<Enrolled[]>("enrollment.renew", {
      enrollments: [carried.id],
      startsOn: "2027-01-01",
    });
    expect(detail(club, (plain as Enrolled).enrollment).lines).toHaveLength(1);
  });
});

describe("flats", () => {
  it("writes dues to whoever lives there, and the next ones to who comes after", () => {
    const club = openClub();
    const dues = service(club, {
      name: "Aidat",
      kind: "dues",
      billing_period: "monthly",
      price: 150_000,
    });
    const [one, two, empty] = ["1", "2", "3"].map((name) =>
      club.add("units.unit", { kind: "apartment", name })
    );
    const owner = club.person("Malik Bey");
    const tenant = club.person("Kiracı Hanım");
    const hold = (
      unit: Row | undefined,
      role: string,
      contact: string | null,
      on: string
    ): void => {
      club.call("units.owner.change", { unit: unit?.id, role, contact, on });
    };
    hold(one, "owner", owner.id, "2026-01-01");
    hold(two, "owner", owner.id, "2026-01-01");
    hold(two, "tenant", tenant.id, "2026-06-01");
    expect(
      club.call("enrollment.units.enroll", {
        service: dues.id,
        startsOn: "2026-12-01",
      })
    ).toMatchObject({
      added: [expect.any(String), expect.any(String)],
      skipped: 1,
    });
    expect(
      club.call("enrollment.units.enroll", {
        service: dues.id,
        units: [one?.id, empty?.id],
        startsOn: "2026-12-01",
      })
    ).toEqual({
      added: [],
      skipped: 2,
    });
    const rows = (): readonly unknown[] =>
      club
        .page("enrollment.enrollment")
        .rows.map((row) => [row["unit_name"], row["contact_name"]])
        .sort();
    expect(rows()).toEqual([
      ["1", "Malik Bey"],
      ["2", "Kiracı Hanım"],
    ]);
    const asked = (): readonly unknown[] =>
      club
        .call<{
          lines: { unit: string; payer: string; role: string }[];
        }>("billing.run.preview", { month: "2027-01" })
        .lines.map(({ unit, payer, role }) => [unit, payer, role]);
    expect(asked()).toEqual([
      ["1", "Malik Bey", "owner"],
      ["2", "Kiracı Hanım", "tenant"],
    ]);
    hold(two, "tenant", null, "2026-12-20");
    expect(asked()).toEqual([
      ["1", "Malik Bey", "owner"],
      ["2", "Malik Bey", "owner"],
    ]);
    expect(rows()).toEqual([
      ["1", "Malik Bey"],
      ["2", "Malik Bey"],
    ]);
    hold(empty, "owner", owner.id, "2027-05-01");
    expect(
      club.why("units.unit:remove", {
        id: one?.id,
        version: club.get("units.unit", one?.id as string).version,
      })
    ).toContain("Aidat kaydı olan yer silinmez.");
  });
});

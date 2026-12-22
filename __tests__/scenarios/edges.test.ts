import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Enrolled = { enrollment: string; contact: string; account: string };
type Values = Record<string, unknown>;
type Run = {
  token: string;
  lines: { name: string; amount: number; total: number; usage: unknown[] }[];
};
type Preview = {
  basis: string;
  used: number;
  total: number;
  contract: number;
  refund: number;
};

const itemOf = (club: Club): Row =>
  club.page("catalog.revenue-item").rows[0] as Row;
const taxed = (club: Club): void => {
  club.change("catalog.revenue-item", itemOf(club), { vat_pct2: 1000 });
  const { version } = club.call<Row>("core.company.get");
  club.call("core.company.save", {
    version,
    name: "Mavi",
    legal_name: "Mavi Kurs Ltd. Şti.",
    tax_number: "1234567890",
    tax_office: "Kadıköy",
    address: "Moda Cad. 1",
    district: "Kadıköy",
    city: "İstanbul",
  });
};
const service = (club: Club, values: Values = {}): Row =>
  club.add("catalog.service", {
    name: "Pilates",
    kind: "membership",
    price: 310_000,
    revenue_item: itemOf(club).id,
    billing_period: "once",
    ...values,
  });
const enrol = (club: Club, of: Row, name: string, values: Values = {}) =>
  club.call<Enrolled>("enrollment.wizard.submit", {
    person: { name },
    service: of.id,
    startsOn: "2026-12-01",
    isSure: true,
    ...values,
  });
const lesson = (club: Club, group: Row, startsAt: string): string =>
  club.call<{ id: string }>("schedule.session.save", {
    group: group.id,
    startsAt,
    duration: 60,
  }).id;
const run = (club: Club, month: string): Run =>
  club.call("billing.run.preview", { month });
const post = (club: Club, month: string): void => {
  club.call("billing.run.post", {
    month,
    token: run(club, month).token,
    dueOn: `${month}-05`,
  });
};
const cancel = (club: Club, { enrollment }: Enrolled): void => {
  club.call("enrollment.cancel", {
    enrollment,
    on: TODAY,
    reason: "Taşındı",
    payout: "credit_left",
  });
};
const preview = (club: Club, { enrollment }: Enrolled, on = TODAY): Preview =>
  club.call("enrollment.cancel.preview", { enrollment, on });
const balance = (club: Club, account: string): number =>
  club.call<{ balance: number }>("party.account.state", { account }).balance;
const paper = (club: Club, output: string, record: string): string =>
  club
    .call<{ html: string }>("outputs.render", { output, record })
    .html.replace(/<style>.*?<\/style>/gs, "")
    .replace(/<[^>]+>/g, "\n")
    .replaceAll("&#39;", "'")
    .replace(/\n\s*/g, "\n");

describe("lessons", () => {
  it("names three of those not marked, keeps a mark's note, and lets a guest say no", () => {
    const club = openClub();
    const of = service(club);
    const group = club.add("program.group", { name: "A1", service: of.id });
    const people = ["Ada", "Can", "Ece", "Naz"].map((name) =>
      enrol(club, of, name, { group: group.id })
    );
    const held = lesson(club, group, "2026-12-21T18:00");
    const why = club.why("attendance.close", { session: held });
    expect(why).toContain("4 kişi işaretlenmedi: Ada, Can, Ece…");
    club.call("attendance.mark", {
      session: held,
      contact: people[0]?.contact,
      status: "excused",
      note: "Raporlu",
    });
    expect(
      club.read("SELECT note FROM scheduling_attendance WHERE note <> ''")
    ).toEqual([{ note: "Raporlu" }]);
    const next = lesson(club, group, "2026-12-29T18:00");
    const guest = { session: next, contact: club.person("Efe").id };
    club.call("schedule.book", guest);
    club.call("attendance.sayNo", guest);
    expect(
      club.read(
        "SELECT status FROM scheduling_attendance WHERE contact_id = ?",
        guest.contact
      )
    ).toEqual([{ status: "cancelled_on_time" }]);
  });

  it("counts a guest's seat before it gives another", () => {
    const club = openClub();
    const of = service(club);
    const group = club.add("program.group", {
      name: "A1",
      service: of.id,
      capacity: 2,
    });
    enrol(club, of, "Ada", { group: group.id });
    const session = lesson(club, group, "2026-12-29T18:00");
    const book = (name: string): unknown =>
      club.call("schedule.book", { session, contact: club.person(name).id });
    expect(book("Efe")).not.toMatchObject({ status: "waiting" });
    expect(book("Ece")).toMatchObject({ status: "waiting" });
  });

  it("knows a renamed group and says when the teacher is away", () => {
    const club = openClub();
    const teacher = club.add("staff.employee", {
      name: "Deniz Ak",
      title: "Öğretmen",
    });
    const group = club.add("program.group", {
      name: "A1",
      instructor: teacher.id,
    });
    lesson(club, group, "2026-12-28T18:00");
    club.change("program.group", club.get("program.group", group.id), {
      name: "A1 Akşam",
    });
    lesson(club, group, "2026-12-29T18:00");
    expect(
      club.read("SELECT name FROM scheduling_resource WHERE kind = 'group'")
    ).toEqual([{ name: "A1 Akşam" }]);
    const [{ id: resourceId }] = club.read(
      "SELECT id FROM scheduling_resource WHERE kind = 'instructor'"
    ) as [{ id: string }];
    club.engine().services.scheduling.availability.save({
      resourceId,
      date: "2026-12-30",
      available: false,
    });
    expect(
      club.call("schedule.series.preview", {
        group: group.id,
        from: "2026-12-30",
        until: "2026-12-30",
        slots: [{ weekday: 3, startsAt: "18:00", duration: 60 }],
      })
    ).toMatchObject({ clashes: [{ text: "Deniz Ak: çalışma saati dışında" }] });
  });
});

describe("dues", () => {
  it("asks for quarterly dues in the month they begin only", () => {
    const club = openClub();
    const of = service(club, { billing_period: "quarterly" });
    enrol(club, of, "Ada", { startsOn: "2026-11-01", isFirstCharged: false });
    expect(run(club, "2027-01").lines).toEqual([]);
    expect(run(club, "2027-02").lines).toMatchObject([{ total: 310_000 }]);
  });

  it("settles a month's meals once", () => {
    const club = openClub();
    const of = service(club, {
      billing_period: "monthly",
      absence_credit: 5_000,
    });
    const group = club.add("program.group", { name: "Papatya" });
    const ada = enrol(club, of, "Ada", {
      group: group.id,
      isFirstCharged: false,
    });
    club.call("attendance.mark", {
      session: lesson(club, group, "2026-12-21T09:00"),
      contact: ada.contact,
      status: "excused",
    });
    expect(run(club, "2027-01").lines).toMatchObject([
      { total: 305_000, usage: [{ units: 1 }] },
    ]);
    post(club, "2027-01");
    // Its dues alone go back: the meal is not given a second time.
    const [dues] = club.read(
      "SELECT id FROM billingschedule_accrual WHERE accrual_key LIKE 'dues:%'"
    ) as [{ id: string }];
    club.engine().services.billingSchedule.reverseAccrual(dues.id, "Yanlış");
    expect(run(club, "2027-01").lines).toMatchObject([
      { total: 310_000, usage: [] },
    ]);
  });

  it("gives a month back whole when a freeze finds it past the end", () => {
    const club = openClub();
    const of = service(club, {
      billing_period: "monthly",
      freeze_allowance_days: 60,
      freeze_allowance_count: 5,
    });
    const ada = enrol(club, of, "Ada", { isFirstCharged: false });
    post(club, "2027-01");
    club.change(
      "enrollment.enrollment",
      club.get("enrollment.enrollment", ada.enrollment),
      { ends_on: "2026-12-26" }
    );
    club.call("enrollment.freeze", {
      enrollment: ada.enrollment,
      startsOn: TODAY,
      endsOn: "2026-12-23",
      reason: "Hasta",
    });
    expect(balance(club, ada.account)).toBe(0);
  });

  it("puts a second change of a late rule's rate in the first one's place", () => {
    const club = openClub();
    const rule = club.add("catalog.late-rule", {
      name: "Aylık %5",
      rate_pct2: 500,
      grace_days: 0,
    });
    club.change("catalog.revenue-item", itemOf(club), { late_rule: rule.id });
    const account = club.accountOf(club.person("Ada").id);
    club.call("billing.charge", {
      account,
      item: itemOf(club).id,
      amount: 100_000,
      dueOn: "2026-11-01",
      description: "Kitap",
    });
    const [line] = club.call<{ base: string }[]>("billing.late.preview", {
      on: TODAY,
    });
    club.call("billing.late.apply", { on: TODAY, bases: [line?.base] });
    const change = (values: Values): Row =>
      club.change(
        "catalog.late-rule",
        club.get("catalog.late-rule", rule.id),
        values
      );
    expect(change({ rate_pct2: 300 })["rate_pct2"]).toBe(300);
    expect(change({ name: "KMK 20" })["rate_pct2"]).toBe(300);
    expect(change({ rate_pct2: 200 })["rate_pct2"]).toBe(200);
  });
});

describe("leaving", () => {
  it("counts only the months that are not over, and what was sold beside is not theirs", () => {
    const club = openClub();
    const of = service(club, {
      billing_period: "monthly",
      entitlement_unit: "session",
      entitlement_amount: 4,
    });
    const ada = enrol(club, of, "Ada", {
      startsOn: "2026-11-16",
      endsOn: "2027-01-10",
      isFirstCharged: false,
    });
    post(club, "2026-11");
    post(club, "2026-12");
    post(club, "2027-01");
    club.change(
      "enrollment.enrollment",
      club.get("enrollment.enrollment", ada.enrollment),
      { ends_on: "2027-01-10" }
    );
    club.call("enrollment.addEntitlement", {
      enrollment: ada.enrollment,
      units: 2,
      amount: 20_000,
    });
    // December whole and ten days of January; November is over.
    expect(preview(club, ada)).toMatchObject({ basis: "days", total: 41 });
  });

  it("gives all back before the first day of what has no days", () => {
    const club = openClub();
    const ada = enrol(club, service(club), "Ada", { startsOn: "2027-01-04" });
    club.pay(ada.account, 310_000, TODAY);
    expect(preview(club, ada)).toMatchObject({
      basis: "days",
      used: 0,
      total: 1,
      refund: 310_000,
    });
    expect(preview(club, ada, "2027-01-04")).toMatchObject({ used: 1 });
  });

  it("works a course out without a group, and leaves the rights that ran out", () => {
    let now = Date.parse("2026-11-02T09:00:00Z");
    const club = openClub({ now: () => now });
    const of = service(club, {
      refund_regime: "meb",
      entitlement_unit: "session",
      entitlement_amount: 4,
      expires_after_days: 30,
      duration_days: 120,
    });
    const ada = enrol(club, of, "Ada", { startsOn: "2026-11-02" });
    now = Date.parse(`${TODAY}T09:00:00Z`);
    expect(club.call("enrollment.expire")).toMatchObject({ rights: 1 });
    club.call("enrollment.extend", {
      enrollment: ada.enrollment,
      days: 5,
      reason: "Kar tatili",
    });
    cancel(club, ada);
    club.call("enrollment.cancel.reverse", {
      enrollment: ada.enrollment,
      reason: "Vazgeçti",
    });
    expect(club.get("enrollment.enrollment", ada.enrollment)["state"]).not.toBe(
      "cancelled"
    );
  });

  it("returns an invoice whole when all of it was given back", () => {
    const club = openClub();
    taxed(club);
    const ada = enrol(club, service(club), "Ada", { startsOn: "2027-01-04" });
    const [line] = club.call<{ accrual: string }[]>("billing.invoice.lines", {
      account: ada.account,
    });
    const draft = club.call<Row>("billing.invoice.draft", {
      account: ada.account,
      accruals: [line?.accrual],
    });
    club.call("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    cancel(club, ada);
    const back = club.call<Row>("billing.invoice.return", {
      invoice: draft.id,
    });
    expect(club.get("billing.invoice", back.id)["payable"]).toBe(310_000);
  });
});

describe("money", () => {
  it("takes no expense for a payment, and asks what is spent and from where", () => {
    const club = openClub();
    club.call("treasury.session.read", {});
    const till = club.page("treasury.account").rows[0] as Row;
    const rent = club
      .page("treasury.category", { limit: 100 })
      .rows.find((row) => row["name"] === "Kira") as Row;
    const spend = (values: Values = {}): Row =>
      club.add("treasury.expense", {
        date: TODAY,
        category: rent.id,
        amount: 1_000,
        account: till.id,
        ...values,
      });
    club.pay(club.accountOf(club.person("Ada").id), 5_000, TODAY);
    const { id } = spend();
    expect(
      club.refusal("billing.collect.reverse", { movement: id, reason: "x" })
    ).toBe("NOT_FOUND");
    expect(
      club.why("treasury.transfer", {
        from: till.id,
        to: "yok",
        amount: 100,
        date: TODAY,
      })
    ).toContain("Kasa ya da banka bulunamadı.");
    expect(() => club.get("treasury.category", "yok")).toThrow();
    expect(() =>
      club.change("treasury.category", rent, { kind: "income" })
    ).toThrow("sonradan değişmez");
  });

  it("says which rows of a statement it could not read", () => {
    const club = openClub();
    const { id } = club.add("treasury.account", {
      name: "Ziraat",
      kind: "bank",
      opening_balance: 0,
    });
    const file = {
      account: id,
      rows: [
        ["Tarih", "Açıklama", "Tutar"],
        ["21.12.2026", "Hesap işletim ücreti", -100],
        ["dün", "HAVALE", 100],
      ],
    };
    expect(club.call("treasury.statement.read", file)).toMatchObject({
      count: 1,
      issues: [{ row: 3 }],
    });
    club.call("treasury.statement.add", { ...file, fileName: "a.csv" });
    const { rows } = club.call<{ rows: Row[] }>("treasury.statement.lines", {
      account: id,
    });
    const decisions = [{ line: rows[0]?.id, category: "yok" }];
    expect(club.why("treasury.statement.match", { decisions })).toContain(
      "Bir kalem seçin."
    );
  });

  it("writes an invoice's e-document out, and takes its number back", () => {
    const club = openClub();
    taxed(club);
    const person = club.person("Ada Kaya", {
      tax_number: "10000000146",
      address: "Moda Cad. 2",
      district: "Kadıköy",
      city: "İstanbul",
    });
    const account = club.accountOf(person.id);
    const { id: accrual } = club.call<Row>("billing.charge", {
      account,
      item: itemOf(club).id,
      amount: 120_000,
      dueOn: TODAY,
      description: "Aidat",
    });
    const draft = club.call<Row>("billing.invoice.draft", {
      account,
      accruals: [accrual],
    });
    const invoice = draft.id;
    club.call("billing.invoice.issue", { invoice, version: draft.version });
    expect(
      club.call("billing.invoice.eInvoice.check", { invoice })
    ).toBeTruthy();
    expect(
      JSON.stringify(club.call("billing.invoice.eInvoice", { invoice }))
    ).toContain("Invoice");
    expect(
      JSON.stringify(club.call("billing.invoice.eArchive.portal", { invoice }))
    ).toContain("Kaya");
    const lacking = (): number =>
      club.page("billing.invoice", { filters: { "no-e-document": true } })
        .total;
    const record = (number: string, uuid: string): void => {
      club.call("billing.invoice.eDocument", { invoice, number, uuid });
    };
    record("GIB2026000000001", "0f8fad5b-d9cb-469f-a165-70867728950e");
    expect(lacking()).toBe(0);
    record("", "");
    expect(lacking()).toBe(1);
  });
});

describe("a field that was written wrong", () => {
  it("says so in Turkish, whatever the schema left unsaid", () => {
    const club = openClub();
    const why = (values: Values, channel = "enrollment.extend"): string =>
      club.why(channel, { enrollment: "x", reason: "x", days: 1, ...values });
    expect(why({ days: undefined })).toContain("days: Bu alanı doldurun.");
    expect(why({ days: 5_000 })).toContain("days: En çok 3.660 olabilir.");
    expect(why({ days: 0 })).toContain("days: En az 1 olmalı.");
    expect(why({ days: "x" })).toContain("days: Geçerli bir değer girin.");
    expect(why({ reason: "x".repeat(301) })).toContain(
      "reason: En çok 300 karakter yazın."
    );
    const chosen = (count: number): string =>
      why(
        { enrollments: Array.from({ length: count }, () => "x") },
        "enrollment.renew"
      );
    expect(chosen(0)).toContain("enrollments: En az 1 satır seçin.");
    expect(chosen(1_001)).toContain("enrollments: En çok 1.000 satır seçin.");
  });
});

describe("the contract's words", () => {
  it("leave out what is not known", () => {
    const club = openClub();
    const open = enrol(club, service(club), "Ada");
    const text = paper(club, "contract", open.enrollment);
    expect(text).toContain("Yazılı bildirim yeterlidir.");
    expect(text).toContain("Süresiz");
    const course = service(club, { refund_regime: "meb", name: "A1" });
    expect(
      paper(club, "contract", enrol(club, course, "Can").enrollment)
    ).toContain("Süre (ders saati)");
    // One carried over has no number of its own.
    const carried = club.add("enrollment.enrollment", {
      contact: open.contact,
      service: course.id,
      starts_on: "2026-11-01",
    });
    expect(paper(club, "contract", carried.id)).toContain(
      String(carried["number"])
    );
  });

  it("counts what a freeze took off, and names who fetches without a phone", () => {
    const club = openClub({ spec: { roles: ["child", "guardian"] } });
    const of = service(club, {
      refund_regime: "creche",
      billing_period: "monthly",
      freeze_allowance_days: 60,
      freeze_allowance_count: 5,
    });
    const ada = enrol(club, of, "Ada");
    club.call("enrollment.freeze", {
      enrollment: ada.enrollment,
      startsOn: TODAY,
      endsOn: "2026-12-31",
      reason: "Hasta",
    });
    club.call("party.link", {
      contact: ada.contact,
      related: club.person("Hale Demir").id,
      kind: "pickup",
    });
    const text = paper(club, "contract", ada.enrollment);
    expect(text).toContain("Hale Demir");
    // 31 days less the ten that are frozen.
    expect(text).toContain("2.100,00 TL");
  });
});

describe("the people", () => {
  it("keeps an enrolment's price when only its days are written", () => {
    const club = openClub();
    const row = club.add("enrollment.enrollment", {
      contact: club.person("Ada").id,
      service: service(club).id,
      starts_on: "2026-11-01",
      net_amount: 250_000,
    });
    expect(
      club.change("enrollment.enrollment", row, {
        ends_on: "2027-11-01",
        net_amount: null,
      })["net_amount"]
    ).toBe(250_000);
  });

  it("keeps the dues of an emptied flat with who left, and of an owner who sold with the tenant", () => {
    const club = openClub();
    const [one, two] = ["1", "2"].map((name) =>
      club.add("units.unit", { kind: "apartment", name })
    ) as [Row, Row];
    const hold = (
      unit: Row,
      role: string,
      name: string | null,
      on = "2026-01-01"
    ): void => {
      club.call("units.owner.change", {
        unit: unit.id,
        role,
        contact: name === null ? null : club.person(name).id,
        on,
      });
    };
    hold(one, "tenant", "Ada");
    hold(two, "owner", "Can");
    hold(two, "tenant", "Ece");
    club.call("enrollment.units.enroll", {
      service: service(club, { billing_period: "monthly" }).id,
      startsOn: "2026-12-01",
    });
    hold(one, "tenant", null, "2026-12-20");
    hold(two, "owner", "Naz", "2026-12-20");
    expect(
      club
        .page("enrollment.enrollment")
        .rows.map((row) => row["contact_name"])
        .sort()
    ).toEqual(["Ada", "Ece"]);
  });

  it("books a second trial, and takes a lead without a phone or a wish", () => {
    const club = openClub();
    const group = club.add("program.group", { name: "A1" });
    const lead = club.add("leads.opportunity", {
      name: "Can",
      phone: "0532 111 22 33",
      source: "referral",
    });
    const { contact } = club.call<{ contact: string }>("leads.convert", {
      lead: lead.id,
    });
    club.change("party.contact", club.get("party.contact", contact), {
      phone: null,
    });
    for (const day of ["28", "30"])
      expect(
        club.call("leads.trial.book", {
          lead: lead.id,
          session: lesson(club, group, `2026-12-${day}T18:00`),
        })
      ).toMatchObject({ phone: null });
    expect(club.get("leads.opportunity", lead.id)).toMatchObject({
      stage: "trial",
      trial_on: "2026-12-30",
    });
    expect(club.call("leads.convert", { lead: lead.id })).toMatchObject({
      phone: null,
      service: null,
    });
    const wait = club.add("leads.queue", {
      contact: club.person("Ece").id,
      group: group.id,
      requested_on: TODAY,
      priority: 0,
    });
    expect(club.change("leads.queue", wait, { priority: 3 })).toMatchObject({
      priority: 3,
      status: "waiting",
    });
  });

  it("ties no late rule to an income item that was removed", () => {
    const club = openClub({
      spec: {
        presets: {
          lateRules: [{ code: "kmk", name: "Aylık %5", ratePct2: 500 }],
          revenueItems: [
            { code: "dues", name: "Aidat", lateRule: "kmk" },
            { code: "kit", name: "Malzeme" },
          ],
        },
      },
    });
    const { settings } = club.engine();
    const { value, version } = settings.entry("setup.presets");
    settings.save(
      "setup.presets",
      (value as string[]).filter((key) => key !== "revenue_item.rule:dues"),
      version as number
    );
    const { id, version: held } = club
      .page("catalog.revenue-item")
      .rows.find((row) => row["name"] === "Aidat") as Row;
    club.call("catalog.revenue-item:remove", { id, version: held });
    club.restart();
    expect(
      club.page("catalog.revenue-item").rows.map((row) => row["name"])
    ).not.toContain("Aidat");
  });
});

import { addDays } from "@handijitcom/date";
import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Run = {
  readonly token: string;
  readonly lines: readonly {
    readonly enrollment: string;
    readonly name: string;
    readonly amount: number;
    readonly total: number;
    readonly usage: readonly { kind: string; units: number }[];
  }[];
  readonly total: number;
  readonly charged: number;
  readonly frozen: readonly { readonly name: string }[];
};
type Enrolled = { enrollment: string; contact: string; account: string };
type State = {
  readonly balance: number;
  readonly overdue: number;
  readonly debts: readonly {
    movement: string;
    label: string;
    dueOn: string;
    open: number;
  }[];
};
type Late = {
  base: string;
  name: string;
  dueOn: string;
  daysLate: number;
  amount: number;
};

const itemOf = (club: Club, name = "Aidat"): Row =>
  club
    .page("catalog.revenue-item")
    .rows.find((row) => row["name"] === name) as Row;
const monthly = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("catalog.service", {
    name: "Aylık aidat",
    kind: "membership",
    price: 310_000,
    revenue_item: itemOf(club).id,
    billing_period: "monthly",
    ...values,
  });
const enrol = (
  club: Club,
  service: Row,
  name: string,
  values: Record<string, unknown> = {}
): Enrolled =>
  club.call("enrollment.wizard.submit", {
    person: { name },
    service: service.id,
    startsOn: "2026-12-01",
    isFirstCharged: false,
    ...values,
  });
const run = (club: Club, month = "2027-01", values = {}): Run =>
  club.call("billing.run.preview", { month, ...values });
const post = (
  club: Club,
  month = "2027-01",
  values: Record<string, unknown> = {}
): { count: number; total: number } =>
  club.call("billing.run.post", {
    month,
    token: run(club, month).token,
    dueOn: `${month}-05`,
    ...values,
  });
const state = (club: Club, account: string): State =>
  club.call("party.account.state", { account });
const balance = (club: Club, account: string): number =>
  state(club, account).balance;
const collect = (
  club: Club,
  account: string,
  amount: number,
  values: Record<string, unknown> = {}
): { movement: string; number: string } =>
  club.call("billing.collect", { account, amount, method: "cash", ...values });
const charge = (
  club: Club,
  account: string,
  amount: number,
  values: Record<string, unknown> = {}
): string =>
  club.call<{ id: string }>("billing.charge", {
    account,
    item: itemOf(club).id,
    amount,
    dueOn: TODAY,
    description: "Kitap",
    ...values,
  }).id;
const paper = (club: Club, output: string, record: string): string =>
  club.call<{ html: string }>("outputs.render", { output, record }).html;

/** The lines of a printed invoice as the reader sees them, by the heads of their columns. */
const printedLines = (html: string) => {
  const cells = (row: string): string[] =>
    [...row.matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/gs)].map(([, text]) =>
      String(text)
    );
  const table = html.slice(html.indexOf("<table"), html.indexOf("</table>"));
  const [heads = [], ...rows] = table.split("<tr>").slice(1).map(cells);
  const figure = (row: readonly string[], head: string): number => {
    // Without a discount the paper has no column of it.
    if (head === "İskonto" && !heads.includes(head)) return 0;
    expect(heads).toContain(head);
    const [said = "0"] =
      /[\d.]+(?:,\d+)?/.exec(row[heads.indexOf(head)] as string) ?? [];
    return Number(said.replaceAll(".", "").replace(",", "."));
  };
  return rows.map((row) => ({
    quantity: figure(row, "Miktar"),
    unitPrice: figure(row, "Birim fiyat"),
    discount: figure(row, "İskonto"),
    amount: figure(row, "Tutar"),
  }));
};

describe("the month's dues", () => {
  it("S03: 120 enrolments, 10 frozen, 5 from the middle of the month; a second run writes nothing", () => {
    const club = openClub();
    const service = monthly(club, {
      freeze_allowance_days: 90,
      freeze_allowance_count: 2,
    });
    const people = Array.from({ length: 120 }, (_, index) =>
      enrol(club, service, `Üye ${String(index + 1).padStart(3, "0")}`, {
        startsOn: index < 5 ? "2027-01-17" : "2026-12-01",
      })
    );
    for (const { enrollment } of people.slice(110))
      club.call("enrollment.freeze", {
        enrollment,
        startsOn: "2027-01-01",
        endsOn: "2027-01-31",
        reason: "Seyahat",
      });
    const shown = run(club);
    expect(shown.lines).toHaveLength(110);
    expect(shown.frozen).toHaveLength(10);
    // 15 of January's 31 days.
    expect(shown.lines.slice(0, 5).map(({ amount }) => amount)).toEqual(
      Array.from({ length: 5 }, () => 150_000)
    );
    expect(shown.total).toBe(5 * 150_000 + 105 * 310_000);
    expect(post(club)).toEqual({ count: 110, total: shown.total });
    expect(balance(club, (people[0] as Enrolled).account)).toBe(150_000);
    expect(balance(club, (people[119] as Enrolled).account)).toBe(0);
    const again = run(club);
    expect(again).toMatchObject({ lines: [], total: 0, charged: 110 });
    expect(
      club.why("billing.run.post", {
        month: "2027-01",
        token: again.token,
        dueOn: "2027-01-05",
      })
    ).toContain("Yazılacak aidat yok.");
  });

  it("posts what was shown or nothing, without those left out, for the services asked", () => {
    const club = openClub();
    const service = monthly(club);
    const other = monthly(club, { name: "Servis", price: 100_000 });
    const free = monthly(club, { name: "Burslu", price: 0 });
    const ada = enrol(club, service, "Ada");
    const ece = enrol(club, service, "Ece");
    enrol(club, other, "Can");
    enrol(club, free, "Mert");
    expect(run(club).lines).toHaveLength(3);
    expect(run(club, "2027-01", { services: [other.id] }).lines).toHaveLength(
      1
    );
    const { token } = run(club);
    enrol(club, service, "Yeni");
    expect(
      club.refusal("billing.run.post", {
        month: "2027-01",
        token,
        dueOn: "2027-01-05",
      })
    ).toBe("CONFLICT");
    expect(post(club, "2027-01", { exclude: [ece.enrollment] }).count).toBe(3);
    expect(balance(club, ada.account)).toBe(310_000);
    expect(balance(club, ece.account)).toBe(0);
    expect(run(club).lines.map(({ name }) => name)).toEqual(["Ece"]);
  });

  it("takes a run back but for what was paid, and writes it again", () => {
    const club = openClub();
    const service = monthly(club);
    const ada = enrol(club, service, "Ada");
    const ece = enrol(club, service, "Ece");
    post(club);
    collect(club, ada.account, 100_000);
    expect(club.call("billing.run.list")).toEqual([
      { month: "2027-01", on: TODAY, count: 2, total: 620_000, open: 520_000 },
    ]);
    expect(
      club.call("billing.run.reverse", {
        month: "2027-01",
        on: TODAY,
        reason: "Yanlış ay",
      })
    ).toEqual({ reversed: 1, kept: 1 });
    expect(balance(club, ece.account)).toBe(0);
    expect(balance(club, ada.account)).toBe(210_000);
    expect(run(club).lines.map(({ name }) => name)).toEqual(["Ece"]);
    expect(
      club.refusal("billing.run.reverse", {
        month: "2026-10",
        on: TODAY,
        reason: "Yok",
      })
    ).toBe("NOT_FOUND");
  });

  it("settles the meals not eaten and the half days come of the month before", () => {
    const club = openClub();
    const service = monthly(club, {
      absence_credit: 5_000,
      arrival_charge: 20_000,
    });
    const group = club.add("program.group", {
      name: "Papatya",
      service: service.id,
    });
    const ada = enrol(club, service, "Ada", { group: group.id });
    for (const [index, status] of ["excused", "sick", "present"].entries()) {
      const { id } = club.call<{ id: string }>("schedule.session.save", {
        group: group.id,
        startsAt: `2026-12-0${index + 7}T09:00`,
        duration: 60,
      });
      club.call("attendance.mark", {
        session: id,
        contact: ada.contact,
        status,
      });
    }
    const [line] = run(club).lines;
    expect(line).toMatchObject({
      amount: 310_000,
      total: 310_000 - 2 * 5_000 + 20_000,
      usage: [
        { kind: "refund", units: 2 },
        { kind: "charge", units: 1 },
      ],
    });
    expect(post(club).total).toBe(320_000);
    expect(balance(club, ada.account)).toBe(320_000);
    club.call("billing.run.reverse", {
      month: "2027-01",
      on: TODAY,
      reason: "Yanlış",
    });
    expect(balance(club, ada.account)).toBe(0);
    expect(run(club).lines[0]?.total).toBe(320_000);
  });
});

describe("meals not eaten", () => {
  const MEAL = 5_000;
  type Child = Enrolled & { group: string };
  /** A nursery month: a child in a group, absent with leave on the days given. */
  const nursery = (club: Club, values: Record<string, unknown> = {}): Row => {
    const service = monthly(club, { absence_credit: MEAL, ...values });
    return club.add("program.group", {
      name: "Papatya",
      service: service.id,
    });
  };
  const child = (
    club: Club,
    group: Row,
    name: string,
    values: Record<string, unknown> = {}
  ): Child => ({
    ...enrol(club, { ...group, id: group["service"] as string }, name, {
      group: group.id,
      isFirstCharged: true,
      firstDueOn: "2026-12-05",
      ...values,
    }),
    group: group.id,
  });
  const absent = (
    club: Club,
    { contact, group }: Child,
    days: readonly string[]
  ): readonly string[] =>
    days.map((day) => {
      const { id } = club.call<{ id: string }>("schedule.session.save", {
        group,
        startsAt: `${day}T09:00`,
        duration: 60,
        isSure: true,
      });
      club.call("attendance.mark", { session: id, contact, status: "excused" });
      return id;
    });
  const leave = (club: Club, { enrollment }: Child): void => {
    club.call("enrollment.cancel", {
      enrollment,
      on: TODAY,
      reason: "Taşındı",
      payout: "credit_left",
    });
  };
  const missed = (club: Club, { enrollment }: Child): Row[] =>
    club.read(
      `SELECT period, amount, used_days AS days FROM billingschedule_accrual WHERE purpose = 'attendance_refund'
         AND source_id = '${enrollment}' AND reversal_of IS NULL AND reversed_by IS NULL ORDER BY period`
    ) as unknown as Row[];

  const corrections = (club: Club, { enrollment }: Child): unknown[][] =>
    (
      club.read(
        `SELECT CASE source_type WHEN 'membership.half_day' THEN 'charge' ELSE 'refund' END AS kind, side, amount
         FROM billingschedule_accrual WHERE source_type IN ('membership.meal_refund', 'membership.half_day')
           AND source_id = '${enrollment}' AND reversal_of IS NULL AND reversed_by IS NULL ORDER BY created_at, kind`
      ) as unknown as { kind: string; side: string; amount: number }[]
    ).map(({ kind, side, amount }) => [kind, side, amount]);

  it("credits a child who leaves, off what is owed, and takes it back with the cancellation", () => {
    const club = openClub();
    const ada = child(club, nursery(club), "Ada");
    absent(club, ada, ["2026-12-07", "2026-12-08"]);
    const before = balance(club, ada.account);
    const seen = club.call<{ kept: number; absence: unknown }>(
      "enrollment.cancel.preview",
      { enrollment: ada.enrollment, on: TODAY }
    );
    expect(seen.absence).toEqual({ units: 2, amount: 2 * MEAL });
    leave(club, ada);
    expect(missed(club, ada)).toMatchObject([
      { period: "2026-12", days: 2, amount: 2 * MEAL },
    ]);
    expect(balance(club, ada.account)).toBe(seen.kept - 2 * MEAL);
    // The next run finds nothing of theirs.
    expect(run(club).lines).toEqual([]);
    club.call("enrollment.cancel.reverse", {
      enrollment: ada.enrollment,
      reason: "Vazgeçti",
    });
    expect(missed(club, ada)).toEqual([]);
    expect(balance(club, ada.account)).toBe(before);
    // Still here: the run settles the month as it would have.
    expect(run(club).lines).toMatchObject([
      { usage: [{ kind: "refund", units: 2 }] },
    ]);
  });

  it("never gives back more than the business keeps", () => {
    const club = openClub();
    const ada = child(club, nursery(club), "Ada", { isFirstCharged: false });
    absent(club, ada, ["2026-12-07"]);
    leave(club, ada);
    expect(missed(club, ada)).toEqual([]);
    expect(balance(club, ada.account)).toBe(0);
  });

  it("credits who ran out by their own end once, and follows a corrected mark", () => {
    let now = Date.parse(`${TODAY}T09:00:00Z`);
    const club = openClub({ now: () => now });
    const ada = child(club, nursery(club), "Ada", { endsOn: "2026-12-31" });
    const [first] = absent(club, ada, ["2026-12-07", "2026-12-08"]);
    const expire = (): number =>
      club.call<{ absences: number }>("enrollment.expire", {}).absences;
    expect(expire()).toBe(0);
    now = Date.parse("2027-01-04T09:00:00Z");
    const owed = balance(club, ada.account);
    expect(expire()).toBe(1);
    expect(expire()).toBe(0);
    expect(balance(club, ada.account)).toBe(owed - 2 * MEAL);
    club.call("attendance.mark", {
      session: first,
      contact: ada.contact,
      status: "present",
    });
    // At once, by a line of its own: the first one stays as it was written.
    expect(balance(club, ada.account)).toBe(owed - MEAL);
    expect(expire()).toBe(0);
    expect(missed(club, ada)).toMatchObject([{ days: 2, amount: 2 * MEAL }]);
    expect(corrections(club, ada)).toEqual([["refund", "debit", MEAL]]);
    expect(run(club).lines).toEqual([]);
  });

  it("written at night for a card made of two, stops the merge's taking back: it is money", () => {
    let now = Date.parse(`${TODAY}T09:00:00Z`);
    const club = openClub({ now: () => now });
    const service = nursery(club);
    const ada = child(club, service, "Ada", { endsOn: "2026-12-31" });
    const twin = child(club, service, "Ada Ak");
    absent(club, ada, ["2026-12-07"]);
    const merge = (): unknown =>
      club.call("party.duplicates.merge", {
        keep: twin.contact,
        merge: ada.contact,
        version: club.read<{ version: number }>(
          "SELECT version FROM party_contact WHERE id = ?",
          ada.contact
        )[0]?.version,
      });
    const back = { merge: ada.contact };
    merge();
    club.call("enrollment.expire", {});
    expect(club.refusal("party.duplicates.unmerge", back)).toBeUndefined();
    merge();
    now = Date.parse("2027-01-04T09:00:00Z");
    expect(club.call("enrollment.expire", {})).toMatchObject({ absences: 1 });
    expect(club.refusal("party.duplicates.unmerge", back)).toBe("BLOCKED");
  });

  const HALF = 20_000;
  const mark = (
    club: Club,
    { contact }: Child,
    session: string | undefined,
    status: string
  ): void => {
    club.call("attendance.mark", { session, contact, status });
  };

  it("charges the half days of a child who leaves with their meals, and takes both back", () => {
    const club = openClub();
    const ada = child(club, nursery(club, { arrival_charge: HALF }), "Ada");
    const [, came] = absent(club, ada, ["2026-12-07", "2026-12-08"]);
    mark(club, ada, came, "present");
    const before = balance(club, ada.account);
    const seen = club.call<{ kept: number }>("enrollment.cancel.preview", {
      enrollment: ada.enrollment,
      on: TODAY,
    });
    expect(seen).toMatchObject({
      absence: { units: 1, amount: MEAL },
      halfDay: { units: 1, amount: HALF },
    });
    leave(club, ada);
    expect(balance(club, ada.account)).toBe(seen.kept - MEAL + HALF);
    expect(run(club).lines).toEqual([]);
    club.call("enrollment.cancel.reverse", {
      enrollment: ada.enrollment,
      reason: "Vazgeçti",
    });
    expect(balance(club, ada.account)).toBe(before);
  });

  it("writes what a mark corrected after a cancellation changes, both ways, and takes it back", () => {
    const club = openClub();
    const ada = child(club, nursery(club, { arrival_charge: HALF }), "Ada");
    const [first, second] = absent(club, ada, ["2026-12-07", "2026-12-08"]);
    mark(club, ada, second, "present");
    const before = balance(club, ada.account);
    leave(club, ada);
    const left = balance(club, ada.account);
    // One more missed, one fewer come.
    mark(club, ada, second, "excused");
    expect(balance(club, ada.account)).toBe(left - MEAL - HALF);
    expect(missed(club, ada)).toMatchObject([{ days: 1, amount: MEAL }]);
    expect(corrections(club, ada)).toEqual([
      ["refund", "credit", MEAL],
      ["charge", "credit", HALF],
    ]);
    // The same mark again moves nothing.
    mark(club, ada, second, "sick");
    expect(balance(club, ada.account)).toBe(left - MEAL - HALF);
    mark(club, ada, first, "late");
    mark(club, ada, second, "present");
    expect(balance(club, ada.account)).toBe(left + MEAL + HALF);
    club.call("enrollment.cancel.reverse", {
      enrollment: ada.enrollment,
      reason: "Vazgeçti",
    });
    expect(corrections(club, ada)).toEqual([]);
    expect(balance(club, ada.account)).toBe(before);
    expect(run(club).lines).toMatchObject([
      { usage: [{ kind: "charge", units: 2 }] },
    ]);
  });

  it("takes the half day of an arrival back with it, before and after the month is settled", () => {
    let now = Date.parse(`${TODAY}T09:00:00Z`);
    const club = openClub({ now: () => now });
    const ada = child(club, nursery(club, { arrival_charge: HALF }), "Ada", {
      endsOn: TODAY,
    });
    club.call("schedule.session.save", {
      group: ada.group,
      startsAt: `${TODAY}T12:00`,
      duration: 60,
      isSure: true,
    });
    const owed = balance(club, ada.account);
    club.call("handover.arrive", { contact: ada.contact });
    club.call("handover.takeBack", { contact: ada.contact });
    now = Date.parse(`${TODAY}T09:30:00Z`);
    club.call("handover.arrive", { contact: ada.contact });
    club.call("handover.takeBack", { contact: ada.contact });
    now += 86_400_000;
    club.call("enrollment.expire", {});
    expect(corrections(club, ada)).toEqual([]);
    expect(balance(club, ada.account)).toBe(owed);
  });

  it("keeps a correction inside what the cancellation kept", () => {
    const club = openClub();
    const ada = child(club, nursery(club), "Ada", { isFirstCharged: false });
    const [first] = absent(club, ada, ["2026-12-07", "2026-12-08"]);
    mark(club, ada, first, "present");
    leave(club, ada);
    mark(club, ada, first, "excused");
    expect(corrections(club, ada)).toEqual([]);
    expect(balance(club, ada.account)).toBe(0);
  });

  it("settles nothing at the end by a price set in the first hour after it", () => {
    let now = Date.parse(`${TODAY}T09:00:00Z`);
    const club = openClub({ now: () => now });
    const service = monthly(club);
    const group = club.add("program.group", {
      name: "Papatya",
      service: service.id,
    });
    const ada = child(club, group, "Ada", { endsOn: "2026-12-31" });
    absent(club, ada, ["2026-12-07"]);
    now = Date.parse("2026-12-31T21:30:00Z");
    club.change("catalog.service", club.get("catalog.service", service.id), {
      absence_credit: MEAL,
    });
    expect(club.call("enrollment.expire", {})).toMatchObject({ absences: 0 });
  });

  it("charges the half days of who ran out once, and one line again when they go on", () => {
    let now = Date.parse(`${TODAY}T09:00:00Z`);
    const club = openClub({ now: () => now });
    const ada = child(club, nursery(club, { arrival_charge: HALF }), "Ada", {
      endsOn: "2026-12-31",
    });
    const [first, second] = absent(club, ada, ["2026-12-07", "2026-12-08"]);
    mark(club, ada, first, "present");
    const owed = balance(club, ada.account);
    now = Date.parse("2027-01-04T09:00:00Z");
    // Corrected before the night settled the month: the night writes the rest, not all of it again.
    mark(club, ada, second, "present");
    expect(corrections(club, ada)).toEqual([["charge", "debit", HALF]]);
    club.call("enrollment.expire", {});
    club.call("enrollment.expire", {});
    expect(balance(club, ada.account)).toBe(owed + 2 * HALF);
    // They go on: the month is one line again, by the marks it has now.
    club.call("enrollment.extend", {
      enrollment: ada.enrollment,
      days: 60,
      reason: "Devam ediyor",
    });
    mark(club, ada, second, "excused");
    post(club);
    expect(corrections(club, ada)).toEqual([]);
    expect(missed(club, ada)).toMatchObject([{ days: 1, amount: MEAL }]);
  });

  it("puts the account back as it was before a cancellation, however often it is cancelled", () => {
    let now = Date.parse("2026-12-20T09:00:00Z");
    const club = openClub({ now: () => now });
    const ada = child(club, nursery(club, { arrival_charge: HALF }), "Ada");
    const days = ["2026-12-07", "2026-12-08", "2026-12-28", "2026-12-29"];
    const [first, , , last] = absent(club, ada, days);
    // Said ahead of the day: written by January's run, and past the day they leave on.
    now = Date.parse("2026-12-30T09:00:00Z");
    mark(club, ada, last, "present");
    post(club);
    const entries = (): Row[] =>
      club.read(
        `SELECT r.id, r.amount, r.side, r.period, i.open_amount AS open FROM billingschedule_accrual r
           LEFT JOIN party_open_item i ON i.movement_id = r.party_movement_id
         WHERE r.account_id = '${ada.account}' AND r.reversal_of IS NULL AND r.reversed_by IS NULL ORDER BY r.id`
      ) as unknown as Row[];
    const before = { owed: balance(club, ada.account), rows: entries() };
    expect(missed(club, ada)).toMatchObject([{ days: 3, amount: 3 * MEAL }]);
    const cancelled: number[] = [];
    for (const round of [1, 2]) {
      club.call("enrollment.cancel", {
        enrollment: ada.enrollment,
        on: "2026-12-10",
        reason: "Taşındı",
        payout: "credit_left",
      });
      // The run's lines stay; the days after the leaving are taken off by lines of their own.
      expect(missed(club, ada)).toMatchObject([{ days: 3 }]);
      expect(corrections(club, ada).sort()).toEqual([
        ["charge", "credit", HALF],
        ["refund", "debit", MEAL],
      ]);
      cancelled.push(balance(club, ada.account));
      if (round === 2) {
        mark(club, ada, first, "present");
        expect(corrections(club, ada)).toHaveLength(4);
        mark(club, ada, first, "excused");
      }
      club.call("enrollment.cancel.reverse", {
        enrollment: ada.enrollment,
        reason: "Vazgeçti",
      });
      expect({ owed: balance(club, ada.account), rows: entries() }).toEqual(
        before
      );
    }
    expect(cancelled[0]).toBe(cancelled[1]);
  });

  it("does not correct a mark of a closed period", () => {
    const club = openClub();
    const period = club.add("program.period", {
      name: "Güz",
      starts_on: "2026-09-01",
      ends_on: "2026-12-31",
    });
    const service = monthly(club, { absence_credit: MEAL });
    const group = club.add("program.group", {
      name: "Papatya",
      service: service.id,
      period: period.id,
    });
    const ada = child(club, group, "Ada");
    const [first] = absent(club, ada, ["2026-12-07"]);
    leave(club, ada);
    const left = balance(club, ada.account);
    club
      .engine()
      .data.db.prepare(
        `UPDATE membership_period SET closed_at = '${TODAY}T00:00:00.000Z' WHERE id = ?`
      )
      .run(period.id);
    expect(
      club.refusal("attendance.mark", {
        session: first,
        contact: ada.contact,
        status: "present",
      })
    ).toBe("PERIOD_LOCKED");
    expect(balance(club, ada.account)).toBe(left);
  });

  it("settles the month before for one frozen all month and for one charged ahead", () => {
    const club = openClub();
    const group = nursery(club, {
      freeze_allowance_days: 60,
      freeze_allowance_count: 5,
    });
    const ada = child(club, group, "Ada");
    const can = child(club, group, "Can");
    absent(club, can, ["2026-12-07"]);
    club.call("billing.run.post", {
      month: "2027-01",
      token: run(club).token,
      dueOn: "2027-01-05",
      exclude: [ada.enrollment],
    });
    // Marked after January was written for Can: only the difference is asked again.
    absent(club, can, ["2026-12-09"]);
    absent(club, ada, ["2026-12-10"]);
    club.call("enrollment.freeze", {
      enrollment: ada.enrollment,
      startsOn: "2027-01-01",
      endsOn: "2027-01-31",
      reason: "Tatil",
    });
    const next = run(club);
    expect(next).toMatchObject({
      charged: 1,
      frozen: [{ name: "Ada" }],
      lines: [
        { name: "Ada", amount: 0, total: -MEAL },
        { name: "Can", amount: 0, total: -MEAL, usage: [{ units: 2 }] },
      ],
    });
    const owed = balance(club, ada.account);
    club.call("billing.run.post", {
      month: "2027-01",
      token: next.token,
      dueOn: "2027-01-05",
      exclude: [can.enrollment],
    });
    expect(balance(club, ada.account)).toBe(owed - MEAL);
    expect(run(club).lines).toMatchObject([{ name: "Can" }]);
    club.call("billing.run.reverse", {
      month: "2027-01",
      on: TODAY,
      reason: "Yanlış",
    });
    expect(missed(club, ada)).toEqual([]);
    expect(balance(club, ada.account)).toBe(owed);
  });

  it("lists and takes back a run that settled days alone", () => {
    const club = openClub();
    const ada = child(
      club,
      nursery(club, {
        billing_period: "once",
        max_installments: 3,
        arrival_charge: 20_000,
      }),
      "Ada",
      { installments: 3, endsOn: "2027-06-30" }
    );
    absent(club, ada, ["2026-12-07"]);
    const [came] = absent(club, ada, ["2026-12-08"]);
    club.call("attendance.mark", {
      session: came,
      contact: ada.contact,
      status: "present",
    });
    const owed = balance(club, ada.account);
    expect(post(club)).toMatchObject({ count: 1, total: 20_000 - MEAL });
    expect(club.call("billing.run.list")).toMatchObject([
      { month: "2027-01", count: 1, total: 20_000 - MEAL },
    ]);
    expect(balance(club, ada.account)).toBe(owed + 20_000 - MEAL);
    expect(
      club.call("billing.run.reverse", {
        month: "2027-01",
        on: TODAY,
        reason: "Yanlış",
      })
    ).toEqual({ reversed: 1, kept: 0 });
    expect(balance(club, ada.account)).toBe(owed);
  });

  it("keeps the half days of a run that settled days alone once they are paid", () => {
    const club = openClub();
    const ada = child(
      club,
      nursery(club, { billing_period: "once", arrival_charge: HALF }),
      "Ada",
      { endsOn: "2027-06-30" }
    );
    const [came] = absent(club, ada, ["2026-12-08"]);
    mark(club, ada, came, "present");
    post(club);
    collect(club, ada.account, balance(club, ada.account));
    expect(
      club.call("billing.run.reverse", {
        month: "2027-01",
        on: TODAY,
        reason: "Yanlış",
      })
    ).toEqual({ reversed: 0, kept: 1 });
    expect(balance(club, ada.account)).toBe(0);
  });

  it("takes the credit of a month back when its only absence is corrected", () => {
    const club = openClub();
    const ada = child(club, nursery(club), "Ada");
    const [day] = absent(club, ada, ["2026-12-07"]);
    post(club);
    const credited = balance(club, ada.account);
    mark(club, ada, day, "present");
    expect(run(club).lines).toMatchObject([{ usage: [{ units: 0 }] }]);
    post(club);
    expect(missed(club, ada)).toEqual([]);
    expect(balance(club, ada.account)).toBe(credited + MEAL);
    expect(run(club).lines).toEqual([]);
  });

  it("corrects a mark of one who left a course paid at once", () => {
    const club = openClub();
    const ada = child(club, nursery(club, { billing_period: "once" }), "Ada", {
      endsOn: "2027-06-30",
    });
    const [day] = absent(club, ada, ["2026-12-07", "2026-12-08"]);
    leave(club, ada);
    const left = balance(club, ada.account);
    mark(club, ada, day, "present");
    expect(corrections(club, ada)).toEqual([["refund", "debit", MEAL]]);
    expect(balance(club, ada.account)).toBe(left + MEAL);
  });

  it("does not ask a price set after somebody left for the days they were here", () => {
    let now = Date.parse(`${TODAY}T09:00:00Z`);
    const club = openClub({ now: () => now });
    const service = monthly(club);
    const group = club.add("program.group", {
      name: "Papatya",
      service: service.id,
    });
    const ada = child(club, group, "Ada");
    const [day] = absent(club, ada, ["2026-12-07"]);
    leave(club, ada);
    const left = balance(club, ada.account);
    // Half past midnight in Türkiye: the day before still goes on in UTC.
    now = Date.parse("2026-12-22T21:30:00Z");
    club.change("catalog.service", club.get("catalog.service", service.id), {
      arrival_charge: HALF,
    });
    mark(club, ada, day, "present");
    expect(corrections(club, ada)).toEqual([]);
    expect(balance(club, ada.account)).toBe(left);
  });
});

describe("charges by hand and late charges", () => {
  it("writes a charge, puts its day off and takes it back", () => {
    const club = openClub();
    const ada = club.accountOf(club.person("Ada").id);
    const accrual = charge(club, ada, 25_000);
    const [debt] = state(club, ada).debts;
    expect(debt).toMatchObject({ label: "Kitap", dueOn: TODAY, open: 25_000 });
    // Without words it is what the item is called.
    const { id: unnamed } = club.call<{ id: string }>("billing.charge", {
      account: ada,
      item: itemOf(club).id,
      amount: 1_000,
      dueOn: TODAY,
    });
    expect(state(club, ada).debts.map(({ label }) => label)).toContain("Aidat");
    club.call("billing.charge.reverse", { accrual: unnamed, reason: "Fazla" });
    club.call("billing.setDue", {
      movement: debt?.movement,
      dueOn: "2027-02-01",
    });
    expect(state(club, ada).debts[0]?.dueOn).toBe("2027-02-01");
    club.call("billing.charge.reverse", { accrual, reason: "Alınmadı" });
    expect(balance(club, ada)).toBe(0);
    expect(
      club.refusal("billing.charge.reverse", { accrual, reason: "Yine" })
    ).toBe("WRONG_STATUS");
    expect(
      club.refusal("billing.charge.reverse", { accrual: "yok", reason: "Yok" })
    ).toBe("NOT_FOUND");
    expect(
      club.refusal("billing.charge", {
        account: "yok",
        item: itemOf(club).id,
        amount: 1,
        dueOn: TODAY,
        description: "Kitap",
      })
    ).toBe("NOT_FOUND");
  });

  it("puts the amount of an unpaid debt right in its own place", () => {
    const club = openClub();
    const ada = enrol(club, monthly(club), "Ada");
    post(club);
    const january = () =>
      state(club, ada.account).debts.find(({ dueOn }) =>
        dueOn.startsWith("2027-01")
      ) as State["debts"][number] & { accrual: string; isOpenWhole: boolean };
    const wrong = january();
    expect(wrong).toMatchObject({ open: 310_000, isOpenWhole: true });
    club.call("billing.setDue", {
      movement: wrong.movement,
      dueOn: "2027-01-20",
    });
    const same = { accrual: wrong.accrual, amount: 310_000 };
    expect(club.call("billing.charge.change", same)).toEqual({
      id: wrong.accrual,
    });
    club.call("billing.charge.change", { ...same, amount: 290_000 });
    const right = january();
    expect(right).toMatchObject({ open: 290_000, dueOn: "2027-01-20" });
    // The month is written: a second run asks for nothing.
    expect(run(club)).toMatchObject({ lines: [], charged: 1 });
    collect(club, ada.account, 100_000);
    expect(january().isOpenWhole).toBe(false);
    expect(
      club.why("billing.charge.change", { accrual: right.accrual, amount: 1 })
    ).toContain("ödeme alınmış");
  });

  it("leaves an instalment to its enrolment", () => {
    const club = openClub();
    const course = monthly(club, { billing_period: "installments" });
    const ada = enrol(club, course, "Ada");
    const { lines } = club.call<{ lines: { id: string }[] }>(
      "enrollment.detail",
      { enrollment: ada.enrollment }
    );
    expect(
      club.why("billing.charge.reverse", {
        accrual: lines[0]?.id,
        reason: "Yanlış",
      })
    ).toContain("kaydından iptal edin");
  });

  it("S11: five flats 45 days late, the law's monthly %5 by the day (KMK 20)", () => {
    const club = openClub();
    const rule = club.add("catalog.late-rule", {
      name: "KMK 20",
      rate_pct2: 500,
      grace_days: 0,
    });
    const item = itemOf(club);
    club.change("catalog.revenue-item", item, { late_rule: rule.id });
    const accounts = Array.from({ length: 6 }, (_, index) =>
      club.accountOf(club.person(`Daire ${index + 1}`).id)
    );
    const late = addDays(TODAY, -45);
    for (const [index, account] of accounts.entries())
      charge(club, account, 120_000, { dueOn: index === 5 ? TODAY : late });
    const lines = club.call<Late[]>("billing.late.preview", { on: TODAY });
    expect(lines).toHaveLength(5);
    // 1.200,00 × %5 × 45 ÷ 30.
    expect(lines[0]).toMatchObject({ daysLate: 45, amount: 9_000 });
    expect(
      club.call("billing.late.preview", { on: TODAY, accounts: [accounts[1]] })
    ).toHaveLength(1);
    expect(
      club.call("billing.late.apply", {
        on: TODAY,
        bases: lines.map(({ base }) => base),
      })
    ).toEqual({ count: 5, total: 45_000 });
    expect(balance(club, accounts[0] as string)).toBe(129_000);
    const again = { on: TODAY, bases: lines.map(({ base }) => base) };
    expect(club.refusal("billing.late.apply", again)).toBe("INVALID");
    // One taken back is offered again; the rate it was charged at stays its own.
    const { accrual } = club.call<{ accrual: string; amount: number }[]>(
      "billing.invoice.lines",
      { account: accounts[0] }
    )[1] as { accrual: string };
    expect(
      club.why("billing.charge.change", { accrual, amount: 100 })
    ).toContain("Gecikme bedeli elle değişmez");
    club.call("billing.charge.reverse", { accrual, reason: "Af" });
    expect(balance(club, accounts[0] as string)).toBe(120_000);
    expect(club.call("billing.late.preview", { on: TODAY })).toHaveLength(1);
    club.change("catalog.late-rule", rule, { rate_pct2: 300 });
    expect(club.get("catalog.late-rule", rule.id)["rate_pct2"]).toBe(300);
    expect(
      club
        .call<Late[]>("billing.late.preview", { on: addDays(TODAY, 30) })
        .map(({ amount }) => amount)
        .sort((a, b) => a - b)
    ).toEqual(
      [3_600, 3_600, 3_600, 3_600, 12_600, 3_600].sort((a, b) => a - b)
    );
  });
});

it("a late charge counts from the day the debt was put off to", () => {
  const club = openClub();
  const rule = club.add("catalog.late-rule", {
    name: "KMK 20",
    rate_pct2: 500,
    grace_days: 0,
  });
  const item = itemOf(club);
  club.change("catalog.revenue-item", item, { late_rule: rule.id });
  const account = club.accountOf(club.person("Daire 1").id);
  const first = addDays(TODAY, -45);
  charge(club, account, 120_000, { dueOn: first });
  const late = (on: string) =>
    club
      .call<Late[]>("billing.late.preview", { on })
      .map(({ amount, daysLate, dueOn }) => [dueOn, daysLate, amount]);
  expect(late(TODAY)).toEqual([[first, 45, 9_000]]);
  const later = addDays(TODAY, 10);
  const [debt] = state(club, account).debts;
  club.call("billing.setDue", { movement: debt?.movement, dueOn: later });
  expect(late(TODAY)).toEqual([]);
  expect(late(later)).toEqual([]);
  expect(club.refusal("billing.late.apply", { on: TODAY, bases: [] })).toBe(
    "INVALID"
  );
  // 1.200,00 × %5 × 15 ÷ 30, asked for and written the same.
  const on = addDays(later, 15);
  expect(late(on)).toEqual([[later, 15, 3_000]]);
  const [{ base }] = club.call<[Late]>("billing.late.preview", { on });
  expect(club.call("billing.late.apply", { on, bases: [base] })).toEqual({
    count: 1,
    total: 3_000,
  });
  expect(late(on)).toEqual([]);
  expect(balance(club, account)).toBe(123_000);
});

describe("payments", () => {
  it("S01: closes the oldest debt first, prints the receipt and goes back whole", () => {
    const club = openClub();
    const ada = club.accountOf(club.person("Ada Kaya").id);
    for (const [index, dueOn] of [
      "2026-10-05",
      "2026-11-05",
      "2026-12-05",
      "2027-01-05",
    ].entries())
      charge(club, ada, index === 0 ? 213_963 : 213_964, { dueOn });
    const paid = collect(club, ada, 641_892, { method: "card" });
    expect(state(club, ada).debts).toMatchObject([
      { dueOn: "2027-01-05", open: 213_963 },
    ]);
    const receipt = paper(club, "payment", paid.movement);
    expect(receipt).toContain("6.418,92");
    expect(receipt).toContain("Ada Kaya");
    expect(
      club.call("billing.payment.detail", { movement: paid.movement })
    ).toMatchObject({ amount: 641_892, method: "card", isTakenBack: false });
    expect(
      club.call<{ movements: string[] }>("billing.collect.reverse", {
        movement: paid.movement,
        reason: "Kart itirazı",
      }).movements
    ).not.toEqual([]);
    expect(balance(club, ada)).toBe(855_855);
    expect(
      club.call("billing.payment.detail", { movement: paid.movement })
    ).toMatchObject({ isTakenBack: true });
    expect(club.refusal("billing.payment.detail", { movement: "yok" })).toBe(
      "NOT_FOUND"
    );
  });

  it("keeps an advance for the next debt", () => {
    const club = openClub();
    const ada = club.accountOf(club.person("Ada").id);
    collect(club, ada, 50_000);
    expect(balance(club, ada)).toBe(-50_000);
    charge(club, ada, 80_000);
    expect(state(club, ada).debts[0]?.open).toBe(30_000);
  });
});

describe("invoices", () => {
  const company = (club: Club): void => {
    club.change("catalog.revenue-item", itemOf(club), { vat_pct2: 1000 });
    const { version } = club.call<Row>("core.company.get");
    club.call("core.company.save", {
      version,
      name: "Mavi Kurs",
      legal_name: "Mavi Kurs Ltd. Şti.",
      tax_office: "Kadıköy",
      tax_number: "1234567890",
      address: "Moda Cad. 1",
      district: "Kadıköy",
      city: "İstanbul",
    });
  };

  it("says the VAT inside each line as the invoice of them will have it", () => {
    const club = openClub();
    company(club);
    const ada = club.accountOf(club.person("Ada Kaya").id);
    for (const amount of [33_333, 10_001, 7]) charge(club, ada, amount);
    const lines = club.call<{ accrual: string; amount: number; vat: number }[]>(
      "billing.invoice.lines",
      { account: ada }
    );
    const vat = lines.reduce((sum, line) => sum + line.vat, 0);
    expect(vat).toBeGreaterThan(0);
    const { id } = club.call<{ id: string }>("billing.invoice.draft", {
      account: ada,
      accruals: lines.map(({ accrual }) => accrual),
    });
    expect(club.get("billing.invoice", id)).toMatchObject({
      vat_total: vat,
      payable: 43_341,
    });
  });

  it("takes the rate of the service, else of its item, else the company's; 0 is a rate", () => {
    const club = openClub();
    const dues = itemOf(club);
    const rate = (own: number | null, item: number | null): number => {
      club.change("catalog.revenue-item", itemOf(club), { vat_pct2: item });
      const service = club.add("catalog.service", {
        name: `Aidat ${String(own)} ${String(item)}`,
        kind: "dues",
        price: 10_000,
        vat_pct2: own,
        revenue_item: dues.id,
        billing_period: "monthly",
      });
      const read = club.get("catalog.service", service.id);
      expect(read["vat_pct2"]).toBe(own);
      return own ?? (read["vat_else"] as number);
    };
    expect(rate(null, null)).toBe(2_000);
    expect(rate(null, 1_000)).toBe(1_000);
    // A club that is an association sells its dues without VAT.
    expect(rate(null, 0)).toBe(0);
    expect(rate(0, 1_000)).toBe(0);
    const ada = club.accountOf(club.person("Ada Kaya").id);
    charge(club, ada, 12_000);
    const vat = (item: number | null): number => {
      club.change("catalog.revenue-item", itemOf(club), { vat_pct2: item });
      return club.call<[{ vat: number }]>("billing.invoice.lines", {
        account: ada,
      })[0].vat;
    };
    expect(vat(null)).toBe(2_000);
    expect(vat(0)).toBe(0);
    // The company changes its rate: what is billed from now on takes it, an invoice drafted before keeps its own.
    club.change("catalog.revenue-item", itemOf(club), { vat_pct2: null });
    const [line] = club.call<[{ accrual: string }]>("billing.invoice.lines", {
      account: ada,
    });
    const { id } = club.call<{ id: string }>("billing.invoice.draft", {
      account: ada,
      accruals: [line.accrual],
    });
    const firma = (value: number): void => {
      const key = "company.vat_rate";
      const entries = club.call<Record<string, { version?: number }>>(
        "core.settings.get",
        { keys: [key] }
      );
      const version = entries[key]?.version;
      club.call("core.settings.save", {
        key,
        value,
        ...(typeof version === "number" ? { version } : {}),
      });
    };
    firma(1_000);
    expect(club.get("billing.invoice", id)["vat_total"]).toBe(2_000);
    charge(club, ada, 11_000);
    expect(
      club.call<[{ vat: number }]>("billing.invoice.lines", { account: ada })[0]
        .vat
    ).toBe(1_000);
    firma(0);
    expect(
      club.call<[{ vat: number }]>("billing.invoice.lines", { account: ada })[0]
        .vat
    ).toBe(0);
  });

  it("S21: the paper of a charge on the account, its series, its return", () => {
    const club = openClub();
    company(club);
    const person = club.person("Ada Kaya");
    const ada = club.accountOf(person.id);
    club.call("party.openingDebt", {
      account: ada,
      amount: 50_000,
      on: "2026-11-01",
    });
    const accrual = charge(club, ada, 120_000, {
      description: "Aralık aidatı",
    });
    collect(club, ada, 70_000, { method: "wire_transfer" });
    expect(state(club, ada)).toMatchObject({
      balance: 100_000,
      debts: [{ open: 100_000 }],
    });
    expect(club.call("billing.invoice.lines", { account: ada })).toMatchObject([
      { accrual, label: "Aralık aidatı", amount: 120_000 },
    ]);
    const draft = club.call<{ id: string; version: number }>(
      "billing.invoice.draft",
      { account: ada, accruals: [accrual] }
    );
    expect(club.call("billing.invoice.lines", { account: ada })).toEqual([]);
    expect(
      club.refusal("billing.invoice.draft", {
        account: ada,
        accruals: [accrual],
      })
    ).toBe("CONFLICT");
    const issued = club.call<{ id: string; number: string }>(
      "billing.invoice.issue",
      { invoice: draft.id, version: draft.version }
    );
    expect(issued.number).toMatch(/^SFT/);
    expect(balance(club, ada)).toBe(100_000);
    const html = paper(club, "invoice", issued.id);
    expect(html).toContain("Aralık aidatı");
    expect(html).toContain("1.200,00");
    // The paper tells of itself: neither the older debt nor what was paid stands on it.
    for (const other of ["500,00", "700,00", "1.000,00"])
      expect(html).not.toContain(other);
    expect(
      club.why("billing.charge.reverse", { accrual, reason: "Yanlış" })
    ).toContain("önce faturayı iptal edin");
    expect(
      club.call("billing.invoice.detail", { invoice: issued.id })
    ).toMatchObject({ canReturn: false, related: [] });
    expect(
      club.why("billing.invoice.return", { invoice: issued.id })
    ).toContain("iade edilecek bir şey yok");
    expect(club.page("billing.invoice").total).toBe(1);
    expect(
      club.page("billing.invoice", { filters: { "no-e-document": true } }).total
    ).toBe(1);
    club.call("billing.invoice.eDocument", {
      invoice: issued.id,
      number: "GIB2026000000001",
      uuid: "",
    });
    expect(
      club.page("billing.invoice", { filters: { "no-e-document": true } }).total
    ).toBe(0);
    // The customer's district is missing: the check says so before the file is made.
    expect(
      JSON.stringify(
        club.call("billing.invoice.eInvoice.check", { invoice: issued.id })
      )
    ).toContain("lçe");
    expect(club.refusal("billing.invoice.detail", { invoice: "yok" })).toBe(
      "NOT_FOUND"
    );
  });

  it("cancels an invoice given by mistake and gives its charges to another", () => {
    const club = openClub();
    company(club);
    const ada = club.accountOf(club.person("Ada Kaya").id);
    const accrual = charge(club, ada, 120_000);
    collect(club, ada, 70_000, { method: "cash" });
    const issue = (): { id: string; number: string } => {
      const { id, version } = club.call<{ id: string; version: number }>(
        "billing.invoice.draft",
        { account: ada, accruals: [accrual] }
      );
      expect(club.refusal("billing.invoice.cancel", { invoice: id })).toBe(
        "WRONG_STATUS"
      );
      return club.call("billing.invoice.issue", { invoice: id, version });
    };
    const wrong = issue();
    expect(club.call("billing.invoice.cancel", { invoice: wrong.id })).toEqual(
      wrong
    );
    expect(club.why("billing.invoice.cancel", { invoice: wrong.id })).toContain(
      "Bu fatura zaten iptal edilmiş."
    );
    expect(club.get("billing.invoice", wrong.id)).toMatchObject({
      status: "cancelled",
      lacks_e_document: false,
    });
    expect(
      club.call("billing.invoice.detail", { invoice: wrong.id })
    ).toMatchObject({ canReturn: false });
    // Neither the debt nor the money moved, and the same charge is invoiced again.
    expect(state(club, ada)).toMatchObject({
      balance: 50_000,
      debts: [{ open: 50_000 }],
    });
    const right = issue();
    expect(right.number).not.toBe(wrong.number);
    expect(club.page("billing.invoice").total).toBe(2);
    expect(balance(club, ada)).toBe(50_000);
  });

  it("prints lines that add up: quantity × unit price − discount = amount, VAT in it and told below alone", () => {
    const club = openClub();
    company(club);
    const ada = club.accountOf(club.person("Ada Kaya").id);
    const accruals = [120_000, 99_999, 33_333].map((amount, index) =>
      charge(club, ada, amount, {
        description: `Aidat ${String(index + 1)}`,
      })
    );
    const { id, version } = club.call<{ id: string; version: number }>(
      "billing.invoice.draft",
      { account: ada, accruals }
    );
    club.call("billing.invoice.issue", { invoice: id, version });
    const lines = printedLines(paper(club, "invoice", id));
    expect(lines.map(({ amount }) => amount)).toEqual([1200, 999.99, 333.33]);
    for (const { quantity, unitPrice, discount, amount } of lines)
      expect((quantity * unitPrice - discount).toFixed(2)).toBe(
        amount.toFixed(2)
      );
  });

  it("numbers a payer's invoice in the e-Fatura series once their account says so", () => {
    const club = openClub();
    company(club);
    const ada = club.accountOf(
      club.person("Ada Kaya", { phone: "05321112233" }).id
    );
    // The phone is the payer's own: the account shows it and a save leaves it.
    expect(
      club.change("party.account", club.get("party.account", ada), {
        e_invoice: true,
      })
    ).toMatchObject({ e_invoice: true, phone: "+905321112233" });
    const accrual = charge(club, ada, 120_000, {
      description: "Aralık aidatı",
    });
    const draft = club.call<{ id: string; version: number }>(
      "billing.invoice.draft",
      { account: ada, accruals: [accrual] }
    );
    // The invoice is of the day it is written on; no window asks for it.
    expect(club.get("billing.invoice", draft.id)["date"]).toBe(TODAY);
    expect(
      club.call("billing.invoice.issue", {
        invoice: draft.id,
        version: draft.version,
      })
    ).toMatchObject({ number: expect.stringMatching(/^EFT/) as string });
  });

  // The third defect of the retail till: what remains is given back after the debt came to nothing.
  it("cancels a half paid enrolment once, its debt brought to nothing", () => {
    const club = openClub();
    const service = monthly(club, {
      billing_period: "once",
      duration_days: 31,
    });
    const ada = enrol(club, service, "Ada", { startsOn: "2026-12-10" });
    club.call("billing.collect", {
      account: ada.account,
      amount: 100_000,
      method: "cash",
    });
    const cancel = {
      enrollment: ada.enrollment,
      on: TODAY,
      reason: "Vazgeçti",
      payout: "credit_left",
    };
    // Its one line may not go by itself: that is the cancellation's to do.
    const [line] = club.call<{ accrual: string }[]>("billing.invoice.lines", {
      account: ada.account,
    });
    expect(
      club.why("billing.charge.reverse", {
        accrual: line?.accrual,
        reason: "Yanlış",
      })
    ).toContain("kaydından iptal edin");
    club.call("enrollment.cancel", cancel);
    // 13 of 31 days: 130.000 is kept, 100.000 of it paid.
    expect(state(club, ada.account)).toMatchObject({
      balance: 30_000,
      debts: [{ open: 30_000 }],
    });
    club.call("billing.collect", {
      account: ada.account,
      amount: 30_000,
      method: "cash",
    });
    expect(state(club, ada.account)).toMatchObject({ balance: 0, debts: [] });
    expect(club.refusal("enrollment.cancel", cancel)).toBe("ALREADY_REFUNDED");
    club.call("enrollment.cancel.reverse", {
      enrollment: ada.enrollment,
      reason: "Geri döndü",
    });
    expect(balance(club, ada.account)).toBe(180_000);
  });

  it("returns what a cancellation took off, once", () => {
    const club = openClub();
    company(club);
    const service = monthly(club, {
      billing_period: "once",
      duration_days: 31,
    });
    const ada = enrol(club, service, "Ada", { startsOn: TODAY });
    const [line] = club.call<{ accrual: string }[]>("billing.invoice.lines", {
      account: ada.account,
    });
    const draft = club.call<{ id: string; version: number }>(
      "billing.invoice.draft",
      { account: ada.account, accruals: [line?.accrual] }
    );
    expect(club.refusal("billing.invoice.return", { invoice: draft.id })).toBe(
      "WRONG_STATUS"
    );
    club.call("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    club.call("enrollment.cancel", {
      enrollment: ada.enrollment,
      on: TODAY,
      reason: "Taşındı",
      payout: "credit_left",
    });
    const owed = balance(club, ada.account);
    const back = club.call<{ id: string; version: number }>(
      "billing.invoice.return",
      { invoice: draft.id }
    );
    const document = club.get("billing.invoice", back.id);
    expect(document["payable"]).toBe(310_000 - owed);
    club.call("billing.invoice.issue", {
      invoice: back.id,
      version: back.version,
    });
    expect(balance(club, ada.account)).toBe(owed);
    expect(paper(club, "invoice", back.id)).toContain("Satış iade faturası");
    expect(
      club.call("billing.invoice.detail", { invoice: draft.id })
    ).toMatchObject({ canReturn: false });
  });

  it("lists what falls due this week, and opens a payment from its line", () => {
    const club = openClub();
    const [soon, later] = ["Ada", "Ece"].map((name) =>
      club.accountOf(club.person(name).id)
    ) as [string, string];
    club.owe(soon, 100_000, "2026-12-01", "2026-12-28");
    club.owe(later, 100_000, "2026-12-01", "2026-12-29");
    const due = (filters: object): string[] =>
      club.page("party.account", { filters }).rows.map(({ id }) => id);
    expect(due({ due: true })).toEqual([soon]);
    expect(due({ due: false })).toHaveLength(2);
    const { movement } = collect(club, soon, 40_000);
    const { rows } = club.call<{
      rows: { side: string; payment: string | null }[];
    }>("party.account.statement", { account: soon });
    expect(rows.map(({ payment }) => payment)).toEqual([null, movement]);
  });

  it("tells the instalment to be paid now from those of later months", () => {
    const club = openClub();
    const account = club.accountOf(club.person("Ada").id);
    for (const [due, amount] of [
      ["2026-12-10", 250_000],
      ["2026-12-22", 250_001],
      ["2027-01-22", 250_002],
      ["2027-02-22", 250_003],
    ] as const)
      club.owe(account, amount, "2026-12-01", due);
    // Late is only what its day has passed, and only what is near is offered to be collected.
    expect(state(club, account)).toMatchObject({
      balance: 1_000_006,
      overdue: 250_000,
      overdueDays: 12,
      offered: 500_001,
    });
    const paper = (params: object): string =>
      club.call<{ html: string }>("outputs.render", {
        output: "account-statement",
        record: account,
        params,
      }).html;
    const whole = paper({ to: TODAY });
    expect(whole).toContain("son ödeme 22.01.2027");
    expect(whole).toMatch(
      /Bugün ödenmesi gereken<\/td><td class="num">5\.000,01/u
    );
    expect(whole).toMatch(/Vadesi gelmemiş<\/td><td class="num">5\.000,05/u);
    expect(whole.split("Vadesi gelmemiş")).toHaveLength(2);
    // What is owed today says nothing about a statement of days gone by.
    expect(paper({ to: "2026-12-05" })).not.toContain("Vadesi gelmemiş");
    const sheet = (): string =>
      JSON.stringify(
        club.call("outputs.excel", {
          output: "account-statement",
          record: account,
        })
      );
    expect(sheet().split("Vadesi gelmemiş")).toHaveLength(2);

    collect(club, account, 500_001);
    expect(state(club, account)).toMatchObject({
      overdue: 0,
      overdueDays: 0,
      offered: 250_002,
    });
    expect(paper({})).toMatch(
      /Bugün ödenmesi gereken<\/td><td class="num">0,00/u
    );
    collect(club, account, 500_005);
    expect(state(club, account)).toMatchObject({ balance: 0, offered: 0 });
    expect(paper({})).not.toContain("Vadesi gelmemiş");
    expect(sheet()).not.toContain("Vadesi gelmemiş");
  });

  it("names a debt in the statement by what it is for", () => {
    const club = openClub();
    const account = club.accountOf(club.person("Ada").id);
    const { rows: items } = club.page("catalog.revenue-item");
    const { id: accrual } = club.call<{ id: string }>("billing.charge", {
      account,
      item: items[0]?.id,
      amount: 5_000,
      dueOn: "2026-12-28",
      description: "Kitap",
    });
    const labels = (): readonly string[] =>
      club
        .call<{ rows: { label: string }[] }>("party.account.statement", {
          account,
        })
        .rows.map(({ label }) => label);
    expect(labels()).toEqual(["Kitap · son ödeme 28.12.2026"]);
    club.call("billing.charge.reverse", { accrual, reason: "Yanlış" });
    expect(labels().join()).not.toMatch(/accrual|installment/u);
  });

  it("asks a course under the MEB rules to be paid through a bank", () => {
    const club = openClub();
    const course = monthly(club, { refund_regime: "meb" });
    const { account } = enrol(club, course, "Ada");
    expect(state(club, account)).toMatchObject({ isBankOnly: true });
    const other = enrol(club, monthly(club, { name: "Kulüp" }), "Ece");
    expect(state(club, other.account)).toMatchObject({ isBankOnly: false });
  });
});

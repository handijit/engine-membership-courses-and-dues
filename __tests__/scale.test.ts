// How fast a business with 20.000 people and 500.000 account entries answers, and one with 5.000
// enrolments and 200.000 marks in its lessons (engine doc S17). It takes minutes, so it runs only
// when asked for: `SCALE=20000 ENROLLED=5000 FLATS=5000 LESSONS=60000 YEARS=5
// INVOICES=60000 npx vitest run __tests__/scale.test.ts --silent=false`.
import { journalEventSql } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";
import {
  membershipReports,
  peopleOf,
  ROLES,
} from "@handijitcom/engine-membership-courses-and-dues";
import { initialValues } from "@handijitcom/report";
import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "./support/club";
import { SITE, WHOLE } from "./support/programs";
import type { Club, Row } from "./support/club";

const COUNT = Number(process.env["SCALE"] ?? 0);
/** Each person's months of dues; every one of them collected but the last. */
const MONTHS = 13;
const FIRST = ["Ayşe", "Mehmet", "Zeynep", "Ömer", "Şule", "İrem", "Can"];
const LAST = ["Yılmaz", "Çelik", "Şahin", "Öztürk", "Işık", "Güneş"];

const ENROLLED = Number(process.env["ENROLLED"] ?? 0);
const FLATS = Number(process.env["FLATS"] ?? 0);
const LESSONS = Number(process.env["LESSONS"] ?? 0);
/** The years of a till with a hundred receipts a day. */
const YEARS = Number(process.env["YEARS"] ?? 0);
const INVOICES = Number(process.env["INVOICES"] ?? 0);

/** Times what a user waits for: the first answer after the program opened, and the usual one. */
const stopwatch = () => {
  const slow: string[] = [];
  return {
    slow,
    /** `null`: the time is written down, nothing is held against it. */
    time: (name: string, limit: number | null, work: () => unknown): void => {
      const times = Array.from({ length: 5 }, () => {
        const start = performance.now();
        work();
        return performance.now() - start;
      });
      const first = times[0] as number;
      const median = [...times].sort((one, two) => one - two)[2] as number;
      process.stdout.write(
        `${name}: ${median.toFixed(0)} ms (ilk ${first.toFixed(0)}), ${limit === null ? "sınırsız" : `sınır ${String(limit)}`}\n`
      );
      if (limit !== null && Math.max(first, median) > limit) slow.push(name);
    },
  };
};

/** What an import of five hundred rows asks when it is taken back and nothing names them. */
const timeUses = (
  club: Club,
  time: ReturnType<typeof stopwatch>["time"]
): void => {
  const { inUse } = club.engine().hooks;
  for (const type of [
    "party.contact",
    "employee.staff",
    "units.unit",
    "membership.group",
  ])
    time(`what names 500 of ${type}`, 1_000, () => {
      for (let at = 0; at < 500; at += 1)
        for (const check of inUse)
          expect(
            check(type, "0198f0a0-0000-7000-8000-000000000000")
          ).toBeNull();
    });
};

/** Every report as it opens, and with every filter taken off: the whole history in one answer. */
const timeReports = (
  club: Club,
  time: ReturnType<typeof stopwatch>["time"]
): void => {
  // The whole definitions: the list the screen draws says nothing of their filters.
  const reports = membershipReports({
    face: WHOLE,
    today: () => TODAY,
    settlePlans: () => 0,
    journalEvent: journalEventSql(),
    journalPacked: () => "[]",
  });
  const read = (id: string, request: object): unknown =>
    club.call("dashboard.report.page", {
      id,
      request: { limit: 50, ...request },
    });
  for (const report of reports)
    time(`report ${report.id}`, 1_000, () =>
      read(report.id, {
        filters: initialValues(report, TODAY),
        grouping: report.defaultGrouping ?? null,
      })
    );
  for (const { id } of reports)
    time(`report ${id}, whole`, 3_000, () =>
      read(id, {
        filters: {},
      })
    );
  // Its flat list is read in its sort's order: few rows must not cost a walk over the whole history.
  for (const { id, filters = [] } of reports) {
    const flat = (name: string, limit: number, given: object): void =>
      time(`report ${id}, flat, ${name}`, limit, () =>
        read(id, { grouping: null, filters: given })
      );
    flat("whole", 3_000, {});
    for (const filter of filters) {
      const { key } = filter;
      if (filter.type === "search") {
        flat("one person", 1_000, { [key]: "Mehmet Çelik 1" });
        flat("one group", 1_000, { [key]: "Grup 137" });
        flat("nobody", 1_000, { [key]: "zzqqxx" });
      }
      if (filter.type === "dateRange")
        flat("an old day", 1_000, {
          [key]: { from: "2026-03-02", to: "2026-03-02" },
        });
      if (filter.type === "choice" && Array.isArray(filter.options))
        for (const { value } of filter.options)
          flat(String(value), 1_000, { [key]: value });
    }
  }
};

type DayEnd = {
  readonly tills: readonly {
    readonly summary: {
      readonly session: { readonly id: string };
      readonly expected: number;
    };
  }[];
};
/** Counts every till as it should be. */
const closeDay = (club: Club): readonly { readonly id: string }[] =>
  club.call("treasury.session.close", {
    counts: club
      .call<DayEnd>("treasury.session.read", {})
      .tills.map(({ summary: { expected, session } }) => ({
        sessionId: session.id,
        counted: expected,
        note: "Sayım",
      })),
  });

/** Gün sonu and the lists of the till; the day is closed at the end. */
const timeDayEnd = (
  club: Club,
  time: ReturnType<typeof stopwatch>["time"],
  openLimit: number | null = 300
): void => {
  const reads = (when: string, limit: number | null = 300): void => {
    time(`day end${when}`, limit, () => club.call("treasury.session.read", {}));
    time(`days closed${when}`, 300, () =>
      club.call("treasury.session.list", { limit: 200 })
    );
    time(`a day closed, by its date${when}`, 300, () =>
      club.call("treasury.session.list", { search: "21.12.2026" })
    );
  };
  reads("", openLimit);
  time("expenses", 300, () => club.page("treasury.expense", { limit: 200 }));
  time("tills", 300, () => club.page("treasury.account", { limit: 200 }));
  const [closed] = closeDay(club);
  time("a day's paper", 300, () =>
    club.call("outputs.render", { output: "cash-close", record: closed?.id })
  );
  reads(", after a close");
};

describe.skipIf(YEARS === 0)("a till of many years", () => {
  it.each([
    ["closed every evening", true],
    ["never closed", false],
  ])("%s answers in time", { timeout: 60 * 60_000 }, (_, isClosing) => {
    const days = YEARS * 365;
    const first = addDays(TODAY, -days);
    let now = Date.parse(`${first}T09:00:00Z`);
    const club = openClub({ now: () => now });
    const accounts = Array.from({ length: 200 }, (_each, at) =>
      club.accountOf(club.person(`Kişi ${String(at)}`).id)
    );
    for (let day = 0; day <= days; day += 1) {
      const on = addDays(first, day);
      now = Date.parse(`${on}T09:00:00Z`);
      club.engine().context.transaction(() => {
        const { party, treasury } = club.engine().services;
        for (let at = 0; at < 100; at += 1) {
          const method = at % 3 === 0 ? "card" : "cash";
          party.ledger.collect({
            accountId: accounts[(day + at) % accounts.length] as never,
            date: on,
            amount: 10_000 as never,
            method,
            cashAccountId: treasury.accountFor({ method }).id,
            allocate: "oldest",
          });
        }
      });
      if (isClosing && day < days) closeDay(club);
    }
    club.restart();
    const { slow, time } = stopwatch();
    time("Bugün", 300, () => club.call("dashboard.tiles"));
    timeDayEnd(club, time);
    expect(slow).toEqual([]);
  });
});

describe.skipIf(INVOICES === 0)("a business with many invoices", () => {
  it("lists them in time", { timeout: 60 * 60_000 }, () => {
    const days = 5 * 365;
    const first = addDays(TODAY, -days);
    let now = Date.parse(`${first}T09:00:00Z`);
    const club = openClub({ now: () => now });
    const accounts = Array.from({ length: 1_000 }, (_, at) =>
      club.accountOf(
        club.person(
          `${FIRST[at % FIRST.length] as string} ${LAST[at % LAST.length] as string} ${String(at)}`
        ).id
      )
    );
    for (let from = 0; from < INVOICES; from += 500)
      club.engine().context.transaction(() => {
        const { documents, invoices } = club.engine().services;
        for (let at = from; at < Math.min(INVOICES, from + 500); at += 1) {
          const on = addDays(first, Math.floor((at * days) / INVOICES));
          now = Date.parse(`${on}T09:00:00Z`);
          const { id, version } = documents.createDraft({
            type: "sales_invoice",
            date: on,
            accountId: accounts[at % accounts.length] as never,
            pricesIncludeVat: true,
            lines: [
              {
                description: "Aidat",
                quantity: 10_000 as never,
                unitPrice: (100_000 + (at % 97) * 100) as never,
                vatRate: 2_000 as never,
              },
            ],
          } as never);
          // Few are left as drafts, few are cancelled: a filter that keeps them must not read the rest.
          if (at % 500 === 0) continue;
          invoices.issue(id, version);
          if (at % 500 === 1)
            documents.cancel(id, { reason: "Yanlış", date: on });
          else if (at % 500 !== 2)
            documents.recordEDocument(id, {
              number: `ABC2026${String(at).padStart(9, "0")}`,
              uuid: null,
            } as never);
        }
      });
    club.restart();
    const { slow, time } = stopwatch();
    const list = (name: string, query: object): void => {
      let total = 0;
      time(`invoices, ${name}`, 300, () => {
        ({ total } = club.page("billing.invoice", { limit: 200, ...query }));
      });
      process.stdout.write(`  ${String(total)} fatura\n`);
    };
    list("as it opens", {});
    const { nextCursor } = club.page("billing.invoice", {
      limit: 200,
    }) as unknown as { readonly nextCursor: string };
    list("the next page", { cursor: nextCursor });
    for (const field of ["number", "date", "party_name", "payable"])
      for (const direction of ["asc", "desc"])
        list(`by ${field} ${direction}`, { sort: { field, direction } });
    for (const [name, filters] of [
      ["drafts", { status: ["draft"] }],
      ["issued", { status: ["final"] }],
      ["cancelled", { status: ["cancelled"] }],
      ["sales", { type: ["sales_invoice"] }],
      ["returns", { type: ["sales_return"] }],
      ["of a day", { date: { from: "2024-03-04", to: "2024-03-04" } }],
      ["of a year", { date: { from: "2024-01-01", to: "2024-12-31" } }],
      ["without an e-document", { "no-e-document": true }],
      ["with an e-document", { "no-e-document": false }],
    ] as const) {
      list(name, { filters });
      list(`${name}, by name`, {
        filters,
        sort: { field: "party_name", direction: "asc" },
      });
    }
    list("one person's", { search: "Mehmet Çelik 1" });
    list("nobody's", { search: "zzqqxx" });
    expect(slow).toEqual([]);
  });
});

describe.skipIf(ENROLLED === 0)("a course with many lessons", () => {
  it("answers in time", { timeout: 60 * 60_000 }, () => {
    // The journal is as old as the lessons are: marks are made on their day. It starts with the course,
    // for the journal's clock never goes back.
    const end = Date.parse(`${TODAY}T09:00:00Z`);
    let now = Date.UTC(2026, 2, 1, 9);
    const club = openClub({ now: () => now });
    const SIZE = 20;
    const income = club.page("catalog.revenue-item").rows[0]?.id;
    const service = club.add("catalog.service", {
      name: "Aylık kurs",
      kind: "dues",
      price: 350_000,
      revenue_item: income,
      billing_period: "monthly",
    });
    const teachers = Array.from(
      { length: 25 },
      (_, at) =>
        club.add("staff.employee", {
          name: `Hoca ${String(at)}`,
          title: "Eğitmen",
        }).id
    );
    const groups = Array.from(
      { length: Math.ceil(ENROLLED / SIZE) },
      (_, at) =>
        club.add("program.group", {
          name: `Grup ${String(at)}`,
          capacity: SIZE,
          service: service.id,
          instructor: teachers[at % teachers.length],
        }).id
    );
    const people: string[] = [];
    for (const [at, group] of groups.entries())
      club.engine().context.transaction(() => {
        for (let seat = 0; seat < SIZE; seat += 1) {
          const name = `${FIRST[seat % FIRST.length] as string} ${LAST[at % LAST.length] as string} ${String(people.length)}`;
          people.push(
            club.call<{ contact: string }>("enrollment.wizard.submit", {
              person: { name },
              service: service.id,
              group,
              startsOn: "2026-03-01",
              hasContract: false,
              isSure: true,
            }).contact
          );
        }
        // Forty weeks of lessons, each of twenty marks.
        club.call("schedule.series.create", {
          group,
          // A teacher's groups follow one another on their day.
          slots: [
            {
              weekday: 1 + (at % 7),
              startsAt: `${String(8 + Math.floor(at / 25)).padStart(2, "0")}:00`,
              duration: 60,
            },
          ],
          from: "2026-03-09",
          until: "2026-12-13",
        });
      });
    const lessons = club
      .engine()
      .data.db.prepare(
        "SELECT id, starts_at AS startsAt FROM scheduling_session ORDER BY starts_at, id"
      )
      .all() as { id: string; startsAt: string }[];
    club.engine().context.transaction(() => {
      for (const { id, startsAt } of lessons.slice(0, -1)) {
        now = Date.parse(`${startsAt}:00Z`);
        club.call("attendance.close", { session: id });
      }
    });
    now = end;
    club.restart();
    const { count } = club
      .engine()
      .data.db.prepare("SELECT COUNT(*) AS count FROM scheduling_attendance")
      .get() as { count: number };
    process.stdout.write(`${String(count)} katılım\n`);
    const { slow, time } = stopwatch();
    time("lessons unclosed", 300, () =>
      club.call("attendance.sessions", { view: "unclosed", limit: 200 })
    );
    time("lessons all", 300, () =>
      club.call("attendance.sessions", { view: "all", limit: 200 })
    );
    time("a lesson's list", 300, () =>
      club.call("attendance.list", { session: lessons.at(-1)?.id })
    );
    time("a person's lessons", 300, () =>
      club.call("attendance.history", { contact: people[7], limit: 50 })
    );
    time("a month's board", 300, () =>
      club.call("schedule.board", { from: "2026-12-07", to: "2026-12-13" })
    );
    time("dues of a month", 3_000, () =>
      club.call("billing.run.preview", { month: "2026-12" })
    );
    time("enrolments", 300, () =>
      club.page("enrollment.enrollment", { limit: 200 })
    );
    time("enrolments ending", 300, () =>
      club.page("enrollment.enrollment", { filters: { ending: true } })
    );
    time("Bugün", 300, () => club.call("dashboard.tiles"));
    for (const [name, values] of [
      ["a lesson", { method: "per_session", amount: 50_000 }],
      ["a part of the fee", { method: "percent", rate: 2_000 }],
    ] as const) {
      const rule = club.add("commission.rule", { name, ...values });
      time(`earnings of a month, by ${name}`, 300, () =>
        club.call("commission.period.preview", { month: "2026-11" })
      );
      club.call("commission.rule:remove", {
        id: rule.id,
        version: rule.version,
      });
    }
    timeReports(club, time);
    expect(count).toBeGreaterThanOrEqual(ENROLLED * 39);
    timeUses(club, time);
    expect(slow).toEqual([]);
  });
});

describe.skipIf(FLATS === 0)("an estate with many flats", () => {
  it("answers in time", { timeout: 60 * 60_000 }, () => {
    const club = openClub({ program: SITE });
    const income = club.page("catalog.revenue-item").rows[0]?.id;
    const dues = club.add("catalog.service", {
      name: "Aylık aidat",
      kind: "dues",
      price: 120_000,
      revenue_item: income,
      billing_period: "monthly",
    });
    const units: string[] = [];
    const blocks = Array.from(
      { length: Math.ceil(FLATS / 100) },
      (_, at) =>
        club.add("units.unit", { name: `Blok ${String(at)}`, kind: "block" }).id
    );
    for (let from = 0; from < FLATS; from += 500)
      club.engine().context.transaction(() => {
        for (let at = from; at < Math.min(FLATS, from + 500); at += 1) {
          const { id } = club.add("units.unit", {
            name: String(at + 1),
            kind: "apartment",
            parent: blocks[Math.floor(at / 100)],
          });
          units.push(id);
          club.call("units.owner.change", {
            unit: id,
            role: "owner",
            contact: club.person(
              `${FIRST[at % FIRST.length] as string} ${LAST[at % LAST.length] as string} ${String(at)}`
            ).id,
            on: "2026-01-01",
          });
        }
      });
    const { slow, time } = stopwatch();
    time("flats without dues", 1_000, () =>
      club.call("enrollment.units.without", {
        service: dues.id,
        startsOn: TODAY,
      })
    );
    // Every tenth is let off, every tenth pays a half.
    club.call("enrollment.units.enroll", {
      service: dues.id,
      startsOn: TODAY,
      discounts: units.flatMap((unit, at) =>
        at % 10 === 0
          ? [{ unit, pct2: 10_000 }]
          : at % 10 === 1
            ? [{ unit, pct2: 5_000 }]
            : []
      ),
    });
    const preview = () =>
      club.call<{
        token: string;
        lines: readonly unknown[];
        exempt: readonly unknown[];
      }>("billing.run.preview", { month: "2027-01" });
    time("dues of a month", 3_000, preview);
    let price = 120_000;
    time("a raise", 5_000, () => {
      price += 1_000;
      const [row] = club
        .page("catalog.service")
        .rows.filter(({ id }) => id === dues.id);
      club.change("catalog.service", row as Row, { price });
    });
    const { token, lines, exempt } = preview();
    expect([lines.length, exempt.length]).toEqual([
      FLATS - Math.ceil(FLATS / 10),
      Math.ceil(FLATS / 10),
    ]);
    const start = performance.now();
    club.call("billing.run.post", {
      month: "2027-01",
      token,
      dueOn: "2027-01-05",
    });
    process.stdout.write(
      `writing a month: ${(performance.now() - start).toFixed(0)} ms\n`
    );
    time("enrolments", 300, () =>
      club.page("enrollment.enrollment", { limit: 200 })
    );
    timeUses(club, time);
    // Sixty thousand debts when there are 5.000 flats, each but the last month's paid; the last
    // month is this one, paid by half of the flats.
    const accounts = club
      .read<{ id: string }>("SELECT id FROM party_account WHERE kind = 'unit'")
      .map(({ id }) => id);
    for (let back = 11; back >= 0; back -= 1) {
      const on =
        back === 0 ? TODAY : `${addDays(TODAY, -30 * back).slice(0, 7)}-05`;
      for (let from = 0; from < accounts.length; from += 500)
        club.engine().context.transaction(() => {
          accounts.slice(from, from + 500).forEach((account, at) => {
            club.owe(account, 120_000, on);
            if (back > 0 || at % 2 === 0) club.pay(account, 120_000, on);
          });
        });
    }
    const kind = club.page("facility.kind").rows[0]?.id;
    club.engine().context.transaction(() => {
      for (let at = 0; at < FLATS; at += 1)
        club.add("facility.request", {
          unit: units[at],
          fault_kind: kind,
          detail: `Arıza ${String(at)}`,
        });
      for (let at = 0; at < FLATS / 10; at += 1)
        club.add("facility.plan", {
          name: `Bakım ${String(at)}`,
          unit: units[at],
          months: 12,
          starts_on: at % 2 === 0 ? "2025-01-01" : TODAY,
          remind_days: 15,
          active: true,
        });
    });
    club.restart();
    time("the flats of a block", 300, () =>
      club.page("units.unit", { filters: { parent: [blocks[1]] } })
    );
    let turn = 0;
    const [holder] = club.page("party.contact", { limit: 1 }).rows;
    time("a person renamed", 300, () =>
      club.change(
        "party.contact",
        club.get("party.contact", (holder as Row).id),
        { name: `Yeni Ad ${String((turn += 1))}` }
      )
    );
    time("a block renamed, its flats with it", 3_000, () =>
      club.change("units.unit", club.get("units.unit", blocks[1] as string), {
        name: `Yeni Blok ${String((turn += 1))}`,
      })
    );
    time("Bugün: the figures", 300, () => club.call("dashboard.tiles"));
    time("Bugün: late flats", 300, () =>
      club.page("party.account", { filters: { overdue: true }, limit: 1 })
    );
    time("late flats of the bar", 300, () => club.call("dashboard.bar"));
    time("flats due this week", 300, () =>
      club.page("party.account", { filters: { due: true }, limit: 50 })
    );
    time("Bugün: open faults", 300, () =>
      club.page("facility.request", { filters: { status: ["open"] }, limit: 1 })
    );
    time("Bugün: maintenance that is due", 300, () =>
      club.page("facility.plan", { filters: { due: true }, limit: 1 })
    );
    expect(
      club.call<{ collection: { paid: number } }>("dashboard.tiles").collection
        .paid
    ).toBe(Math.ceil(accounts.length / 2) * 120_000);
    expect(slow).toEqual([]);
  });
});

describe.skipIf(COUNT === 0)("a business with many people", () => {
  it("answers in time", { timeout: 60 * 60_000 }, () => {
    // The journal is as old as the dues are: each month's are written over its days.
    const end = Date.parse(`${TODAY}T09:00:00Z`);
    let now = Date.UTC(2025, 11, 1, 9);
    const club = openClub({ now: () => now });
    const inBatches = (each: (at: number) => void): void => {
      for (let from = 0; from < COUNT; from += 500)
        club.engine().context.transaction(() => {
          for (let at = from; at < Math.min(COUNT, from + 500); at += 1)
            each(at);
        });
    };
    const branches = ["Yüzme", "Basketbol", "Voleybol", "Tenis"].map(
      (name) => club.add("staff.skill", { name }).id
    );
    const groups = Array.from(
      { length: Math.ceil(COUNT / 20) },
      (_, at) =>
        club.add("program.group", {
          name: `Grup ${String(at)}`,
          capacity: 25,
          skill: branches[at % branches.length],
        }).id
    );
    const people: string[] = [];
    inBatches((at) => {
      const { id } = club.person(
        `${FIRST[at % FIRST.length] as string} ${LAST[at % LAST.length] as string} ${String(at)}`,
        { phone: `0532${String(at).padStart(7, "0")}` }
      );
      people.push(id);
      club.call("program.member.move", {
        contact: id,
        to: groups[at % groups.length],
        on: "2025-12-01",
      });
    });
    for (let month = 0; month < MONTHS; month += 1) {
      const first = Date.UTC(2025, 11 + month, 1, 9);
      const on = new Date(first).toISOString().slice(0, 10);
      inBatches((at) => {
        now = Math.min(end, first + Math.floor((at * 28) / COUNT) * 86_400_000);
        const account = club.accountOf(people[at] as string);
        club.owe(account, 120_000, on, on);
        if (month < MONTHS - 1) club.pay(account, 120_000, on);
      });
    }
    now = end;
    club.restart();
    const { slow, time } = stopwatch();
    const someone = people[COUNT >> 1] as string;
    const list = (record: string, query: object): unknown =>
      club.call(`${record}:list`, { limit: 200, ...query });
    time("people by name", 150, () =>
      list("party.contact", { search: "şahin 12" })
    );
    time("people by phone", 150, () =>
      list("party.contact", { search: "0532 001" })
    );
    for (const tab of [
      "active",
      "debtors",
      "missing",
      "passive",
      "all",
    ] as const)
      time(`people, ${tab}`, 300, () =>
        list("party.contact", { filters: peopleOf(ROLES, tab) })
      );
    time("accounts overdue", 300, () =>
      list("party.account", { filters: { overdue: true } })
    );
    time("accounts due this week", 300, () =>
      list("party.account", { filters: { due: true } })
    );
    time("the figures of the bar", 300, () => club.call("dashboard.bar"));
    time("groups", 300, () => list("program.group", {}));
    time("a branch's people", 300, () =>
      list("party.contact", {
        filters: { ...peopleOf(ROLES, "active"), skill: [branches[1]] },
      })
    );
    time("a person", 150, () => club.get("party.contact", someone));
    time("a person's statement", 300, () =>
      club.call("party.account.statement", { account: club.accountOf(someone) })
    );
    timeReports(club, time);
    // 240.000 rows in a till that was never closed: five years of 130 a day without one Gün sonu. No business
    // stands there, and its first close makes the next read quick; an index for it would weigh on every
    // write of every program. Its time is written down only; "a till of many years" has the limit.
    timeDayEnd(club, time, null);
    timeUses(club, time);
    expect(slow).toEqual([]);
  });
});

describe.skipIf(LESSONS === 0)("a school with years of lessons", () => {
  it("removes and takes back in time", { timeout: 60 * 60_000 }, () => {
    const club = openClub();
    const bring = (record: string, names: readonly string[]) =>
      club.call<{
        batchId: number;
        report: { rows: readonly { id: string }[] };
      }>(`${record}:import-commit`, {
        fileName: "liste.xlsx",
        rows: names.map((name) => [name, "Eğitmen"]),
        mapping:
          record === "staff.employee" ? { name: 0, title: 1 } : { name: 0 },
      });
    const named = (word: string, count: number): string[] =>
      Array.from({ length: count }, (_, at) => `${word} ${String(at)}`);
    const teaching = bring("staff.employee", named("Eğitmen", 50));
    // Seven lessons a week of each group, 210 weeks back from today.
    const each = 7 * 210;
    let count = 0;
    for (let at = 0; count < LESSONS; at += 1) {
      const { id: group } = club.add("program.group", {
        name: `Grup ${String(at)}`,
        instructor: teaching.report.rows[at % 50]?.id,
      });
      const half = String(at % 60).padStart(2, "0");
      const hour = String(6 + (at % 14)).padStart(2, "0");
      for (let from = 0; from < each && count < LESSONS; from += 350)
        count += club.call<{ count: number }>("schedule.series.create", {
          group,
          slots: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
            weekday,
            startsAt: `${hour}:${half}`,
            duration: 45,
          })),
          from: addDays(TODAY, from - each),
          until: addDays(TODAY, from - each + 349),
          reason: "Hacim",
        }).count;
    }
    const free = bring("staff.employee", named("Yeni", 51));
    const people = bring("party.contact", named("Kişi", 300));
    const { slow, time } = stopwatch();
    const once = (name: string, limit: number, work: () => void): void => {
      const start = performance.now();
      work();
      const took = performance.now() - start;
      process.stdout.write(
        `${name}: ${took.toFixed(0)} ms, sınır ${String(limit)}\n`
      );
      if (took > limit) slow.push(name);
    };
    const remove = (id: string): unknown => ({ id, version: 1 });
    process.stdout.write(`${String(count)} ders\n`);
    once("a teacher with lessons is kept", 300, () => {
      expect(
        club.why(
          "staff.employee:remove",
          remove(teaching.report.rows[0]?.id as string)
        )
      ).toContain("silinmez");
    });
    once("a teacher without lessons is removed", 300, () => {
      club.call(
        "staff.employee:remove",
        remove(free.report.rows[50]?.id as string)
      );
    });
    once("50 teachers taken back", 5_000, () => {
      expect(
        club.call("staff.employee:import-undo", free.batchId)
      ).toMatchObject({ done: 50 });
    });
    once("300 people taken back", 5_000, () => {
      expect(
        club.call("party.contact:import-undo", people.batchId)
      ).toMatchObject({ done: 300 });
    });
    timeUses(club, time);
    expect(slow).toEqual([]);
  });
});

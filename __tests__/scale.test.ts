// How fast a business with 20.000 people and 500.000 account entries answers, and one with 5.000
// enrolments and 200.000 marks in its lessons (engine doc S17). It takes minutes, so it runs only
// when asked for: `SCALE=20000 ENROLLED=5000 npx vitest run __tests__/scale.test.ts --silent=false`.
import { journalEventSql } from "@handijitcom/data/sqlite";
import { membershipReports } from "@handijitcom/engine-membership-courses-and-dues";
import { initialValues } from "@handijitcom/report";
import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "./support/club";
import type { Club } from "./support/club";

const COUNT = Number(process.env["SCALE"] ?? 0);
/** Each person's months of dues; every one of them collected but the last. */
const MONTHS = 13;
const FIRST = ["Ayşe", "Mehmet", "Zeynep", "Ömer", "Şule", "İrem", "Can"];
const LAST = ["Yılmaz", "Çelik", "Şahin", "Öztürk", "Işık", "Güneş"];

const ENROLLED = Number(process.env["ENROLLED"] ?? 0);

/** Times what a user waits for: the first answer after the program opened, and the usual one. */
const stopwatch = () => {
  const slow: string[] = [];
  return {
    slow,
    time: (name: string, limit: number, work: () => unknown): void => {
      const times = Array.from({ length: 5 }, () => {
        const start = performance.now();
        work();
        return performance.now() - start;
      });
      const first = times[0] as number;
      const median = [...times].sort((one, two) => one - two)[2] as number;
      process.stdout.write(
        `${name}: ${median.toFixed(0)} ms (ilk ${first.toFixed(0)}), sınır ${String(limit)}\n`
      );
      if (Math.max(first, median) > limit) slow.push(name);
    },
  };
};

/** Every report as it opens, and with every filter taken off: the whole history in one answer. */
const timeReports = (
  club: Club,
  time: ReturnType<typeof stopwatch>["time"]
): void => {
  // The whole definitions: the list the screen draws says nothing of their filters.
  const reports = membershipReports({
    term: (key) => key,
    today: () => TODAY,
    settlePlans: () => 0,
    journalEvent: journalEventSql(),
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
};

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
    const groups = Array.from(
      { length: Math.ceil(ENROLLED / SIZE) },
      (_, at) =>
        club.add("program.group", {
          name: `Grup ${String(at)}`,
          capacity: SIZE,
          service: service.id,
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
          slots: [{ weekday: 1 + (at % 7), startsAt: "10:00", duration: 60 }],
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
    timeReports(club, time);
    expect(count).toBeGreaterThanOrEqual(ENROLLED * 39);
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
    const groups = Array.from(
      { length: Math.ceil(COUNT / 20) },
      (_, at) =>
        club.add("program.group", { name: `Grup ${String(at)}`, capacity: 25 })
          .id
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
    time("people list", 300, () => list("party.contact", {}));
    time("people in debt", 300, () =>
      list("party.contact", { filters: { debtor: true } })
    );
    time("accounts overdue", 300, () =>
      list("party.account", { filters: { overdue: true } })
    );
    time("groups", 300, () => list("program.group", {}));
    time("a person", 150, () => club.get("party.contact", someone));
    time("a person's statement", 300, () =>
      club.call("party.account.statement", { account: club.accountOf(someone) })
    );
    timeReports(club, time);
    expect(slow).toEqual([]);
  });
});

// How fast a business with 20.000 people and 500.000 account entries answers (engine doc S17). It
// takes minutes, so it runs only when asked for:
// `SCALE=20000 npx vitest run __tests__/scale.test.ts --silent=false`.
import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "./support/club";

const COUNT = Number(process.env["SCALE"] ?? 0);
/** Each person's months of dues; every one of them collected but the last. */
const MONTHS = 13;
const FIRST = ["Ayşe", "Mehmet", "Zeynep", "Ömer", "Şule", "İrem", "Can"];
const LAST = ["Yılmaz", "Çelik", "Şahin", "Öztürk", "Işık", "Güneş"];

describe.skipIf(COUNT === 0)("a business with many people", () => {
  it("answers in time", { timeout: 60 * 60_000 }, () => {
    const club = openClub();
    const { transaction } = club.engine().context;
    const groups = Array.from(
      { length: Math.ceil(COUNT / 20) },
      (_, at) =>
        club.add("program.group", { name: `Grup ${String(at)}`, capacity: 25 })
          .id
    );
    const people: string[] = [];
    for (let from = 0; from < COUNT; from += 500)
      transaction(() => {
        for (let at = from; at < Math.min(COUNT, from + 500); at += 1) {
          const { id } = club.person(
            `${FIRST[at % FIRST.length] as string} ${LAST[at % LAST.length] as string} ${String(at)}`,
            { phone: `0532${String(at).padStart(7, "0")}` }
          );
          people.push(id);
          club.call("program.member.move", {
            contact: id,
            to: groups[at % groups.length],
            on: "2026-09-01",
          });
          const account = club.accountOf(id);
          for (let month = 0; month < MONTHS; month += 1) {
            const on = new Date(Date.UTC(2025, 11 + month, 1))
              .toISOString()
              .slice(0, 10);
            club.owe(account, 120_000, on, on);
            if (month < MONTHS - 1) club.pay(account, 120_000, on);
          }
        }
      });
    const slow: string[] = [];
    const time = (name: string, limit: number, work: () => unknown): void => {
      const times = Array.from({ length: 5 }, () => {
        const start = performance.now();
        work();
        return performance.now() - start;
      }).sort((one, two) => one - two);
      const median = times[2] as number;
      process.stdout.write(
        `${name}: ${median.toFixed(0)} ms (en uzun ${(times[4] as number).toFixed(0)}), sınır ${String(limit)}\n`
      );
      if (median > limit) slow.push(name);
    };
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
    const reports = club
      .call<readonly { reports: readonly { id: string }[] }[]>(
        "dashboard.report.list"
      )
      .flatMap((module) => module.reports);
    for (const { id } of reports)
      time(`report ${id}`, 1_000, () =>
        club.call("dashboard.report.page", {
          id,
          // The day a report of debts is asked for; the others know no such filter.
          request: {
            filters: id === "debtors" ? { as_of: TODAY } : {},
            limit: 50,
          },
        })
      );
    expect(slow).toEqual([]);
  });
});

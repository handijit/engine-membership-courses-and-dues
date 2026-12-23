// What grows with the years is reached whole: a list is cut at a page, never at what the user can
// find, print, renew, match or decide on.
import { describe, expect, it, vi } from "vitest";

import { openClub } from "../support/club";
import type { Club, Page } from "../support/club";

/** Writes the one row of a table as many times more, some of its columns by SQL over `n.value`. */
const copy = (
  club: Club,
  table: string,
  times: number,
  own: Readonly<Record<string, string>>
): void => {
  const { db } = club.engine().data;
  const columns = (
    db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
  ).map(({ name }) => name);
  const by: Readonly<Record<string, string>> = {
    id: "printf('0198f0a0-0000-7000-8000-%012d', n.value)",
    ...own,
  };
  db.exec(
    `WITH RECURSIVE n(value) AS (SELECT 1 UNION ALL SELECT value + 1 FROM n WHERE value < ${String(times)})
     INSERT INTO ${table} (${columns.join(", ")})
     SELECT ${columns.map((name) => by[name] ?? `e.${name}`).join(", ")} FROM ${table} e, n`
  );
};

describe("lists longer than their page", () => {
  it("prints everyone who owes on the list to call", () => {
    const club = openClub();
    for (const name of ["Ada", "Bora", "Cem", "Derya", "Ece"])
      club.owe(club.accountOf(club.person(name).id), 10_000, "2026-12-01");
    // The package answers two thousand at most; two here, so that five are more than one answer.
    const { ledger } = club.engine().services.party;
    const { debtors } = ledger;
    vi.spyOn(ledger, "debtors").mockImplementation((query) =>
      debtors({ ...query, limit: 2 })
    );
    const { html } = club
      .engine()
      .outputs.render({ output: "call-list", record: "" }) as { html: string };
    for (const name of ["Ada", "Bora", "Cem", "Derya", "Ece"])
      expect(html).toContain(name);
  });

  it("finds an old bank line by its sender, and answers every waiting one a page at a time", () => {
    const club = openClub();
    const { id: account } = club.add("treasury.account", {
      name: "Ziraat",
      kind: "bank",
      opening_balance: 0,
    });
    club.call("treasury.statement.add", {
      account,
      fileName: "yil.xlsx",
      rows: [
        ["Tarih", "Açıklama", "Gönderen", "Tutar", "Bakiye"],
        ...Array.from({ length: 520 }, (_, at) => [
          at === 0 ? "01.01.2026" : "15.12.2026",
          `HAVALE ${String(at)}`,
          at === 0 ? "Şule Işık" : `Firma${String(at)} Ticaret`,
          1000,
          (at + 1) * 1000,
        ]),
      ],
    });
    const lines = (query: object): Page =>
      club.call("treasury.statement.lines", query);
    const first = lines({ limit: 500 });
    expect(first.total).toBe(520);
    expect(first.rows.some((row) => row["sender"] === "Şule Işık")).toBe(false);
    expect(lines({ search: "şule", limit: 200 })).toMatchObject({
      total: 1,
      rows: [{ sender: "Şule Işık" }],
    });
    expect(lines({ limit: 500, offset: 500 }).rows).toHaveLength(20);
  });

  it("finds a day closed long ago by its date", () => {
    let now = Date.parse("2026-01-01T09:00:00Z");
    const club = openClub({ now: () => now });
    for (let at = 0; at < 205; at += 1) {
      const { tills } = club.call<{
        tills: readonly {
          summary: { session: { id: string }; expected: number };
        }[];
      }>("treasury.session.read", {});
      club.call("treasury.session.close", {
        counts: tills.map(({ summary }) => ({
          sessionId: summary.session.id,
          counted: summary.expected,
          comparisons: [],
          note: null,
        })),
      });
      now += 86_400_000;
    }
    // The day that is open is no closed day.
    club.call("treasury.session.read", {});
    const days = (query: object): Page =>
      club.call("treasury.session.list", query);
    expect(days({ limit: 200 })).toMatchObject({ total: 205 });
    expect(days({ limit: 200, offset: 200 }).rows).toHaveLength(5);
    expect(days({ search: "01.01.2026" })).toMatchObject({
      total: 1,
      rows: [{ closingDate: "2026-01-01" }],
    });
  });

  it("shows every month's dues that were written", () => {
    const club = openClub();
    const service = club.add("catalog.service", {
      name: "Aylık aidat",
      kind: "membership",
      price: 10_000,
      revenue_item: club
        .page("catalog.revenue-item")
        .rows.find((row) => row["name"] === "Aidat")?.id,
      billing_period: "monthly",
    });
    club.call("enrollment.wizard.submit", {
      person: { name: "Ada" },
      service: service.id,
      startsOn: "2026-12-01",
      isFirstCharged: false,
    });
    for (let at = 0; at < 61; at += 1) {
      const month = `${String(2027 + Math.floor(at / 12))}-${String(1 + (at % 12)).padStart(2, "0")}`;
      const { token } = club.call<{ token: string }>("billing.run.preview", {
        month,
      });
      club.call("billing.run.post", { month, token, dueOn: `${month}-05` });
    }
    expect(club.call("billing.run.list")).toHaveLength(61);
  });

  it("shows every sharing of an expense", () => {
    const club = openClub({ spec: { assembly: "share" } });
    const flat = club.add("units.unit", {
      name: "1",
      kind: "apartment",
      land_share: 10,
    });
    club.call("units.owner.change", {
      unit: flat.id,
      role: "owner",
      contact: club.person("Ada").id,
      on: "2026-01-01",
    });
    const named = (record: string, name: string): string =>
      club.page(record, { limit: 100 }).rows.find((row) => row["name"] === name)
        ?.id as string;
    const asked = {
      expenses: [
        club.add("treasury.expense", {
          date: "2026-12-20",
          category: named("treasury.category", "Elektrik, su, doğal gaz"),
          amount: 10_000,
          account: club
            .engine()
            .services.treasury.accountFor({ method: "wire_transfer" }).id,
        }).id,
      ],
      key: named("allocation.key", "Arsa payına göre"),
      payer: "occupant",
    };
    const { token } = club.call<{ token: string }>(
      "allocation.run.preview",
      asked
    );
    club.call("allocation.run.post", { ...asked, token, dueOn: "2027-01-10" });
    copy(club, "costallocation_run", 500, {});
    expect(club.call("allocation.run.list", {})).toHaveLength(501);
  });

  it("decides a level on the person's own marks however many the period has", () => {
    const club = openClub();
    const period = club.add("program.period", {
      name: "Güz",
      starts_on: "2026-10-01",
      ends_on: "2027-01-31",
    });
    for (const order_no of [1, 2])
      club.add("program.level", {
        track: "İngilizce",
        order_no,
        name: `A${String(order_no)}`,
        pass_score: 60,
      });
    const group = club.add("program.group", {
      name: "A1 Akşam",
      period: period.id,
      level: club.page("program.level").rows.find((row) => row["name"] === "A1")
        ?.id,
    });
    const ada = club.person("Ada");
    club.call("program.member.move", {
      contact: ada.id,
      to: group.id,
      on: "2026-12-01",
    });
    const marks = club.add("assessment.template", {
      name: "Karne",
      criteria: [{ label: "Okuma", section: null, weight: null }],
      pass_pct2: 6000,
    });
    const place = { group: group.id, period: period.id };
    club.call("assessment.enter", {
      ...place,
      template: marks.id,
      rows: [{ contact: ada.id, scores: { k1: 90 } }],
    });
    // Five thousand others marked before her, in a group of their own.
    copy(club, "assessment_evaluation", 5_000, {
      subject_id: "'other-' || n.value",
      context_id: "'elsewhere'",
      evaluated_on: "'2026-10-02'",
      created_at: "'2026-10-02T09:00:00.000Z'",
    });
    expect(club.call("assessment.levels.propose", place)).toMatchObject({
      people: [{ name: "Ada", score: 90 }],
    });
  });

  it("shows a person's exams of every year", () => {
    const club = openClub();
    const ali = club.person("Ali");
    for (let at = 0; at < 51; at += 1) {
      const { id } = club.add("exams.exam", {
        name: `Deneme ${String(at + 1)}`,
        exam_type: "TYT",
        held_on: new Date(Date.UTC(2024, 0, 1 + at * 7))
          .toISOString()
          .slice(0, 10),
        sections: [{ label: "Türkçe", question_count: 4 }],
        booklets: [{ code: "A", key: "ABCD", order: null }],
      });
      const { sections } = club.call<{ sections: readonly { code: string }[] }>(
        "exams.analysis",
        { exam: id }
      );
      club.call("exams.result.enter", {
        exam: id,
        contact: ali.id,
        counts: { [sections[0]?.code as string]: { correct: 3, wrong: 0 } },
      });
    }
    const { exams } = club.call<{ exams: readonly { name: string }[] }>(
      "exams.person",
      { contact: ali.id }
    );
    expect(exams).toHaveLength(51);
    expect(exams.at(-1)?.name).toBe("Deneme 1");
  });
});

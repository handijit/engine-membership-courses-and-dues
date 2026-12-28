import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Player = {
  readonly contact: string;
  readonly name: string;
  readonly missing: readonly string[];
  readonly role: string;
  readonly travels: boolean;
  readonly invitedAt: string | null;
  readonly answer: string | null;
};
type Cost = {
  readonly item: string;
  readonly amount: number;
  readonly movement: string;
};

const DAY = "2027-01-10";
const NOWHERE = "0198f0a0-0000-7000-8000-000000000000";

/** A team with its people, a licence everybody must have, and a match of theirs. */
const team = (club: Club, names: readonly string[]) => {
  club.add("attachments.kind", {
    label: "Lisans",
    without_file: true,
    required: true,
    warn_days: 30,
  });
  const group = club.add("program.group", {
    name: "U15",
    status: "open",
  });
  const people = names.map((name) => {
    const person = club.person(name);
    club.call("program.member.move", {
      contact: person.id,
      from: null,
      to: group.id,
      on: "2026-12-01",
      isSure: true,
    });
    return person;
  });
  const match = club.add("match.match", {
    opponent: "Yıldız Spor",
    group: group.id,
    date: DAY,
    time: "14:00",
    venue: "Kartal",
    away: true,
    budget: 500_000,
    status: "planned",
  });
  return { group, match, people };
};
const licenceOf = (club: Club): string =>
  club.page("attachments.kind").rows.find((row) => row["label"] === "Lisans")?.[
    "code"
  ] as string;
const squadOf = (club: Club, match: Row): readonly Player[] =>
  club.call("match.squad", { match: match.id });

describe("matches", () => {
  it("lists them by state, in the order of their days", () => {
    const club = openClub();
    const { group, match } = team(club, []);
    expect(match).toMatchObject({
      date: DAY,
      time: "14:00",
      group_name: "U15",
      away: true,
      squad_count: 0,
      spent: 0,
    });
    const home = club.add("match.match", {
      opponent: "Sahil Gençlik",
      date: "2026-12-26",
      time: "11:00",
      status: "planned",
    });
    const names = (query: Record<string, unknown>): unknown[] =>
      club.page("match.match", query).rows.map((row) => row["opponent"]);
    expect(
      names({
        filters: { status: ["planned"] },
        sort: { field: "date", direction: "asc" },
      })
    ).toEqual(["Sahil Gençlik", "Yıldız Spor"]);
    expect(names({ filters: { group: [group.id] } })).toEqual(["Yıldız Spor"]);
    const played = club.change("match.match", home, {
      status: "played",
      result: "2-1",
    });
    expect(played).toMatchObject({ time: "11:00", result: "2-1" });
    expect(names({ filters: { status: ["played"] } })).toEqual([
      "Sahil Gençlik",
    ]);
    expect(club.why("match.squad", { match: NOWHERE })).toContain(
      "Maç bulunamadı"
    );
  });

  it("S10: picks eighteen, says whose licence is over, and prints who travels", () => {
    const club = openClub();
    const { match, people } = team(
      club,
      Array.from(
        { length: 18 },
        (_, index) => `Sporcu ${String(index + 1).padStart(2, "0")}`
      )
    );
    const licence = licenceOf(club);
    people.forEach(({ id }, index) => {
      // One is over now, one ends before the match, one never brought it.
      if (index === 17) return;
      // Written down without its file or its number.
      if (index === 16) {
        club.document(id, licence, "2027-08-31", false);
        return;
      }
      club.document(
        id,
        licence,
        index === 0
          ? "2026-12-01"
          : index === 1
            ? "2027-01-05"
            : index === 2
              ? undefined
              : "2027-08-31"
      );
    });
    const candidates = club.call<readonly Player[]>("match.candidates", {
      match: match.id,
    });
    expect(
      candidates.flatMap(({ missing, name }) =>
        missing.length === 0 ? [] : [[name, ...missing]]
      )
    ).toEqual([
      ["Sporcu 01", "Lisans 01.12.2026 günü bitti"],
      ["Sporcu 02", "Lisans 05.01.2027 günü bitiyor"],
      ["Sporcu 17", "Lisans: belge no yok"],
      ["Sporcu 18", "Lisans yok"],
    ]);
    club.call("match.squad.save", {
      match: match.id,
      players: candidates.map(({ contact }) => ({ contact })),
    });
    expect(club.call("match.candidates", { match: match.id })).toEqual([]);
    const coach = club.person("Hakan Çelik", {
      role_student: false,
      role_guardian: true,
      phone: "0532 111 22 33",
      birth_date: "1985-04-23",
    });
    const [first] = people as [Row];
    club.call("match.squad.save", {
      match: match.id,
      players: [
        { contact: coach.id, role: "staff" },
        { contact: first.id, role: "reserve", travels: false },
      ],
    });
    const squad = squadOf(club, match);
    expect(squad).toHaveLength(19);
    expect(squad.slice(-2)).toMatchObject([
      { name: "Sporcu 01", role: "reserve", travels: false },
      // Who does not take part owes no licence.
      { name: "Hakan Çelik", role: "staff", travels: true, missing: [] },
    ]);
    const paper = (id: string): string =>
      (
        club.engine().outputs.render({ output: "squad", record: id }) as {
          html: string;
        }
      ).html;
    const html = paper(match.id);
    expect(html).toContain("KAFİLE LİSTESİ");
    expect(html).toContain("Yıldız Spor · 10.01.2027 14:00");
    expect(html).toContain("Toplam 18 kişi");
    expect(html).toContain("23.04.1985");
    expect(html).not.toContain("Sporcu 01");
    const bare = club.add("match.match", {
      opponent: "Dostluk",
      date: DAY,
      time: "10:00",
      status: "planned",
    });
    expect(paper(bare.id)).toContain("Toplam 0 kişi");
  });

  it("keeps who was asked and what they said", () => {
    const club = openClub();
    const { match, people: own } = team(club, ["Ada Şahin"]);
    const [ada] = own as [Row];
    const can = club.person("Can Er");
    const people = [ada, can];
    club.call("match.squad.save", {
      match: match.id,
      players: people.map(({ id }) => ({ contact: id })),
    });
    club.call("match.invited", { match: match.id, contacts: [ada.id] });
    const answer = (contact: Row, given: string | null): void => {
      club.call("match.answer", {
        match: match.id,
        contact: contact.id,
        answer: given,
      });
    };
    answer(ada, "yes");
    answer(can, "no");
    expect(squadOf(club, match)).toMatchObject([
      { name: "Ada Şahin", answer: "yes", invitedAt: expect.any(String) },
      { name: "Can Er", answer: "no", invitedAt: null },
    ]);
    answer(can, null);
    expect(squadOf(club, match)[1]?.answer).toBeNull();
    expect(
      club.why("party.contact:remove", { id: can.id, version: can.version })
    ).toContain("Maç kadrosunda olan");
    club.call("match.squad.remove", { match: match.id, contact: can.id });
    expect(squadOf(club, match)).toHaveLength(1);
    club.undo();
    expect(squadOf(club, match)).toHaveLength(2);
    club.call("match.squad.remove", { match: match.id, contact: can.id });
    expect(
      club.why("match.answer", {
        match: match.id,
        contact: can.id,
        answer: "yes",
      })
    ).toContain("kadroda değil");
    const now = club.get("match.match", match.id);
    club.call("match.match:remove", { id: now.id, version: now.version });
    expect(club.page("match.match").total).toBe(0);
    // Nobody is held by a match that is gone.
    club.call("party.contact:remove", { id: can.id, version: can.version });
  });

  it("holds what it cost against its budget, as the till has it", () => {
    const club = openClub();
    const { match } = team(club, []);
    // The till must hold what leaves it.
    club.pay(club.accountOf(club.person("Ada Şahin").id), 900_000, TODAY);
    const till = club.page("treasury.account").rows[0] as Row;
    const category = (name: string, kind = "expense"): string =>
      club.add("treasury.category", { name, kind }).id;
    const spend = (item: string, amount: number) => ({
      match: match.id,
      category: item,
      amount,
      account: till.id,
    });
    const bus = category("Otobüs");
    club.call("match.expense.add", spend(bus, 350_000));
    const costs = club.call<readonly Cost[]>(
      "match.expense.add",
      spend(category("Yemek"), 200_000)
    );
    expect(costs).toMatchObject([
      { item: "Otobüs", amount: 350_000 },
      { item: "Yemek", amount: 200_000 },
    ]);
    expect(
      club.why("match.expense.add", spend(category("Bilet", "income"), 100))
    ).toContain("Bir gider kalemi seçin");
    expect(club.why("match.expense.add", spend(NOWHERE, 100))).toContain(
      "Bir gider kalemi seçin"
    );
    expect(club.get("match.match", match.id)["spent"]).toBe(550_000);
    const report = (): unknown =>
      club.call<{ rows: readonly { values: unknown }[] }>(
        "dashboard.report.page",
        {
          id: "match-budget",
          request: { filters: {}, grouping: null, limit: 50 },
        }
      ).rows[0]?.values;
    expect(report()).toMatchObject({
      opponent: "Yıldız Spor",
      budget: 500_000,
      spent: 550_000,
      left_over: -50_000,
    });
    expect(
      club.why("match.match:remove", {
        id: match.id,
        version: match.version,
      })
    ).toContain("Masrafı yazılmış maç silinmez");
    const cost = club.get("treasury.expense", costs[0]?.movement as string);
    expect(
      club.why("treasury.expense:save", {
        id: cost.id,
        version: cost.version,
        amount: 1,
      })
    ).toContain("bir maçın masrafı");
    // Taken back in the till, it is no cost of the match either.
    for (const { movement } of costs)
      club.call("treasury.expense.reverse", {
        expense: movement,
        reason: "Yanlış maç",
      });
    expect(club.call("match.expenses", { match: match.id })).toEqual([]);
    expect(report()).toMatchObject({ spent: 0 });
  });
});

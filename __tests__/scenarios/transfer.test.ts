import { describe, expect, it } from "vitest";

import { openClub } from "../support/club";
import type { Club } from "../support/club";

const commit = (club: Club, record: string, request: object): number =>
  club.call<{ batchId: number }>(`${record}:import-commit`, request).batchId;

describe("bringing a list in and taking it back", () => {
  it("writes the people with their earlier debt, and removes them whole", () => {
    const club = openClub({
      spec: { roles: ["student", "guardian"] },
    });
    const request = {
      fileName: "ogrenciler.xlsx",
      rows: [
        ["Ada Kaya", "0532 111 22 33", "12.05.2016", 1500],
        ["Ece Kaya", "", "", null],
      ],
      mapping: { name: 0, phone: 1, birth_date: 2, opening_balance: 3 },
    };
    expect(club.call("party.contact:import-preview", request)).toMatchObject({
      createCount: 2,
      errorCount: 0,
    });
    const batch = commit(club, "party.contact", request);
    expect(club.page("party.contact").rows).toMatchObject([
      {
        name: "Ada Kaya",
        role: "student",
        birth_date: "2016-05-12",
        owed: 150_000,
      },
      { name: "Ece Kaya", owed: 0 },
    ]);
    club.answer("party.contact:import-undo", batch);
    expect(club.page("party.contact").total).toBe(0);
    expect(
      club.read(
        "SELECT COALESCE(SUM(debit - credit), 0) AS owed FROM party_balance"
      )
    ).toEqual([{ owed: 0 }]);
  });

  it("writes the flats of a block, the groups and the staff", () => {
    const club = openClub();
    club.add("units.unit", { name: "A Blok", kind: "block" });
    const flats = {
      fileName: "daireler.xlsx",
      rows: [
        ["A Blok", "1", "Daire", 120],
        ["A Blok", "2", "Daire", 90],
      ],
      mapping: { parent: 0, name: 1, kind: 2, land_share: 3 },
    };
    const batch = commit(club, "units.unit", flats);
    expect(
      club
        .page("units.unit", { filters: { kind: ["apartment"] } })
        .rows.map(({ path, land_share: share }) => [path, share])
    ).toEqual([
      ["A Blok / 1", 120],
      ["A Blok / 2", 90],
    ]);
    club.answer("units.unit:import-undo", batch);
    expect(club.page("units.unit").total).toBe(1);
    commit(club, "staff.employee", {
      fileName: "egitmenler.xlsx",
      rows: [["Deniz Ak", "Eğitmen"]],
      mapping: { name: 0, title: 1 },
    });
    const groups = {
      fileName: "gruplar.xlsx",
      rows: [["Minikler", 12, "Deniz Ak"]],
      mapping: { name: 0, capacity: 1, instructor: 2 },
    };
    const groupBatch = commit(club, "program.group", groups);
    expect(club.page("program.group").rows).toMatchObject([
      { name: "Minikler", capacity: 12, code: "G001", fill: "0 / 12" },
    ]);
    club.answer("program.group:import-undo", groupBatch);
    expect(club.page("program.group").total).toBe(0);
  });

  // A lead's phone is looked for among those there: twice the same one is asked about.
  it("writes those who asked, and tells one who is there already", () => {
    const club = openClub();
    const leads = {
      fileName: "adaylar.csv",
      rows: [["Ece Ak", "0535 444 55 66", "Tavsiye"]],
      mapping: { name: 0, phone: 1, source: 2 },
    };
    expect(club.call("leads.opportunity:import-preview", leads)).toMatchObject({
      createCount: 1,
      errorCount: 0,
      rows: [{ candidates: [] }],
    });
    const batch = commit(club, "leads.opportunity", leads);
    expect(club.page("leads.opportunity").rows).toMatchObject([
      { name: "Ece Ak", source: "referral", stage: "new" },
    ]);
    expect(club.call("leads.opportunity:import-preview", leads)).toMatchObject({
      rows: [{ candidates: [{ fields: ["phone", "name"] }] }],
    });
    club.answer("leads.opportunity:import-undo", batch);
    expect(club.page("leads.opportunity").total).toBe(0);
  });

  // A written expense is never removed: taking the file back reverses it, as its own page does.
  it("writes the expenses, and brings their money back to the till", () => {
    const club = openClub();
    const till = club.add("treasury.account", { name: "Banka", kind: "bank" });
    const expenses = {
      fileName: "giderler.xlsx",
      rows: [["22.12.2026", "Kira", 3400, "Banka", "Ece Ak"]],
      mapping: { date: 0, category: 1, amount: 2, account: 3, party_name: 4 },
    };
    const batch = commit(club, "treasury.expense", expenses);
    // The same file again: its row is told to be there.
    expect(
      club.call("treasury.expense:import-preview", expenses)
    ).toMatchObject({ rows: [{ isLikelySame: true }] });
    expect(club.get("treasury.account", till.id)["balance"]).toBe(-340_000);
    expect(club.call("treasury.expense:import-undo", batch)).toMatchObject({
      done: 1,
      skipped: [],
    });
    expect(club.get("treasury.account", till.id)["balance"]).toBe(0);
    expect(club.page("treasury.expense").rows).toMatchObject([
      { party_name: "Ece Ak", is_taken_back: true },
    ]);
  });

  it("gives every record that is exported as a table", () => {
    const club = openClub();
    club.person("Ada");
    club.add("units.unit", { name: "Salon", kind: "hall" });
    const tables = club.call<{ name?: string; rows: unknown[] }[]>(
      "transfer.export.tables"
    );
    expect(tables.length).toBeGreaterThan(4);
    expect(club.call<unknown[]>("transfer.import.kinds").length).toBe(7);
  });
});

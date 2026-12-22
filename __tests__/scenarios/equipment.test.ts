import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Page, Row } from "../support/club";

type Size = {
  readonly id: string;
  readonly size: string;
  readonly stock: number;
};

const shirt = (club: Club): Row =>
  club.add("equipment.item", {
    name: "Forma",
    sizes: [
      { size: "S", stock: 2 },
      { size: "M", stock: 5 },
    ],
  });
const sizesOf = (club: Club, { id }: Row): readonly [Size, Size] =>
  club.call("equipment.sizes", { item: id });
const issues = (club: Club, query: Record<string, unknown> = {}): Page =>
  club.call("equipment.issues", query);
const give = (
  club: Club,
  contact: Row,
  variant: Size,
  qty = 1,
  day = TODAY
): string =>
  (
    club.call("equipment.issue", {
      day,
      rows: [{ contact: contact.id, variant: variant.id, qty }],
    }) as [string]
  )[0];

describe("the club's things", () => {
  it("keeps an item's sizes and what was counted of each", () => {
    const club = openClub();
    const item = shirt(club);
    expect(item).toMatchObject({
      size_names: "S, M",
      stock: 7,
      held: 0,
      sizes: [
        { size: "S", stock: 2 },
        { size: "M", stock: 5 },
      ],
    });
    const [small] = sizesOf(club, item);
    // One counted again, one renamed in its place, one added.
    const next = club.change("equipment.item", item, {
      sizes: [
        { size: "S", stock: 1 },
        { size: "Orta", stock: 5 },
        { size: "L", stock: 3 },
      ],
    });
    expect(next).toMatchObject({ size_names: "S, Orta, L", stock: 9 });
    expect(sizesOf(club, item)[0].id).toBe(small.id);
    // A size nobody holds goes with what was counted of it.
    const fewer = club.change("equipment.item", next, {
      sizes: [
        { size: "L", stock: 3 },
        { size: "S", stock: 1 },
      ],
    });
    expect(fewer).toMatchObject({ size_names: "L, S", stock: 4 });
    const twice = club.why("equipment.item:save", {
      id: null,
      name: "Şort",
      sizes: [
        { size: "m", stock: 1 },
        { size: "M", stock: 1 },
      ],
    });
    expect(twice).toContain("iki kez yazılmış");
    expect(club.page("equipment.item", { search: "form" }).total).toBe(1);
    club.call("equipment.item:remove", {
      id: fewer.id,
      version: fewer.version,
    });
    expect(club.page("equipment.item").total).toBe(0);
    expect(club.why("equipment.sizes", { item: item.id })).toContain(
      "Malzeme bulunamadı"
    );
  });

  it("hands things out only as many as there are, all or none", () => {
    const club = openClub();
    const item = shirt(club);
    const [small, medium] = sizesOf(club, item);
    const [ada, can] = [club.person("Ada Şahin"), club.person("Can Er")];
    const eda = club.person("Eda Kaya");
    club.call("party.contact:remove", { id: eda.id, version: eda.version });
    expect(
      club.why("equipment.issue", {
        rows: [
          { contact: ada.id, variant: medium.id },
          { contact: ada.id, variant: small.id, qty: 2 },
          { contact: can.id, variant: small.id },
        ],
      })
    ).toContain("Forma, S: depoda 2 var, 3 verilemez");
    expect(issues(club).total).toBe(0);
    expect(
      club.why("equipment.issue", {
        rows: [{ contact: ada.id, variant: item.id }],
      })
    ).toContain("Beden bulunamadı");

    const first = give(club, ada, small, 2);
    expect(club.get("equipment.item", item.id)).toMatchObject({
      stock: 5,
      held: 2,
    });
    expect(issues(club, { search: "ada" }).rows).toEqual([
      expect.objectContaining({
        id: first,
        name: "Ada Şahin",
        item: "Forma",
        size: "S",
        qty: 2,
        issuedOn: TODAY,
        returnedOn: null,
      }),
    ]);
    expect(issues(club, { search: "çanta" }).total).toBe(0);
    // What is out cannot go: the size, the item, the person's card.
    const now = club.get("equipment.item", item.id);
    expect(
      club.why("equipment.item:save", {
        id: item.id,
        version: now.version,
        sizes: [{ size: "M", stock: 5 }],
      })
    ).toContain("S bedeninden dağıtılan var");
    expect(
      club.why("equipment.item:remove", { id: item.id, version: now.version })
    ).toContain("Dağıtılmış malzeme silinmez");
    expect(
      club.why("party.contact:remove", { id: ada.id, version: ada.version })
    ).toContain("Üzerinde malzeme olan");

    club.call("equipment.issue.reverse", { issues: [first] });
    expect(club.get("equipment.item", item.id)).toMatchObject({
      stock: 7,
      held: 0,
    });
    expect(issues(club, { view: "all" }).total).toBe(0);
    expect(club.why("equipment.issue.reverse", { issues: [first] })).toContain(
      "kaydı değişmiş"
    );
  });

  it("takes back some or all, and puts a wrong return right", () => {
    const club = openClub();
    const item = shirt(club);
    const [, medium] = sizesOf(club, item);
    const ada = club.person("Ada Şahin");
    const issue = give(club, ada, medium, 3, "2026-12-10");
    expect(club.why("equipment.return", { issue, qty: 4 })).toContain(
      "Üzerinde 3 tane var"
    );
    expect(
      club.why("equipment.return", { issue, qty: 1, day: "2026-12-09" })
    ).toContain("10.12.2026 günü verildi");
    const back = club.call<string>("equipment.return", { issue, qty: 1 });
    expect(issues(club, { contact: ada.id }).rows).toEqual([
      expect.objectContaining({ qty: 2, issuedOn: "2026-12-10" }),
    ]);
    expect(club.get("equipment.item", item.id)).toMatchObject({
      stock: 5,
      held: 2,
    });
    club.call("equipment.return.reverse", { issue: back });
    expect(club.get("equipment.item", item.id)).toMatchObject({
      stock: 4,
      held: 3,
    });
    const rows = issues(club, { view: "all" }).rows;
    expect(rows.map((row) => row["qty"]).sort()).toEqual([1, 2]);
    for (const { id, qty } of rows as readonly (Row & { qty: number })[])
      club.call("equipment.return", { issue: id, qty });
    expect(club.get("equipment.item", item.id)).toMatchObject({
      stock: 7,
      held: 0,
    });
    expect(issues(club).total).toBe(0);
    expect(issues(club, { view: "all" }).total).toBe(2);
  });

  it("asks back what those who left still hold", () => {
    const club = openClub();
    const [, medium] = sizesOf(club, shirt(club));
    const [ada, can] = [club.person("Ada Şahin"), club.person("Can Er")];
    give(club, ada, medium);
    give(club, can, medium);
    // One without any membership is not one who left.
    expect(issues(club, { view: "collect" }).total).toBe(0);
    club.change("party.contact", can, { status: "passive" });
    expect(
      issues(club, { view: "collect" }).rows.map((row) => row["name"])
    ).toEqual(["Can Er"]);
  });

  it("prints what a person took and reports who holds what", () => {
    const club = openClub();
    const [, medium] = sizesOf(club, shirt(club));
    const ada = club.person("Ada Şahin");
    give(club, ada, medium, 2);
    const { html } = club
      .engine()
      .outputs.render({ output: "issue-list", record: ada.id }) as {
      html: string;
    };
    expect(html).toContain("MALZEME TESLİM LİSTESİ");
    expect(html).toContain("Forma");
    const report = club.call<{
      rows: readonly { values: Record<string, unknown> }[];
    }>("dashboard.report.page", {
      id: "equipment-held",
      request: { filters: {}, grouping: null, limit: 50 },
    });
    expect(report.rows[0]?.values).toMatchObject({
      name: "Ada Şahin",
      item: "Forma",
      size: "M",
      qty: 2,
    });
  });
});

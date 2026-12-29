import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";
import { SITE } from "../support/programs";

type Holding = {
  readonly role: string;
  readonly name: string;
  readonly account: string;
  readonly from: string;
  readonly to: string | null;
  readonly isNow: boolean;
  readonly balance: number;
};

const openSite = () => {
  const club = openClub({
    spec: {
      roles: ["owner", "tenant"],
      unitKinds: ["apartment", "block", "storage"],
    },
  });
  const block = club.add("units.unit", { name: "A Blok", kind: "block" });
  const flat = (name: string, values = {}): Row =>
    club.add("units.unit", {
      name,
      kind: "apartment",
      parent: block.id,
      land_share: 120,
      gross_m2: 1_050_000,
      people_count: 3,
      ...values,
    });
  const hold = (
    unit: string,
    role: string,
    contact: string | null,
    on: string
  ) => club.call<Holding[]>("units.owner.change", { unit, role, contact, on });
  return { club, block, flat, hold };
};

const paths = (club: Club, filters = {}): unknown[] =>
  club.page("units.unit", { filters }).rows.map(({ path }) => path);

describe("the places", () => {
  it("names a flat by where it stands, and the flats follow a new name", () => {
    const { club, block, flat } = openSite();
    flat("2");
    flat("10");
    const one = flat("1", { land_share: 90 });
    expect(one).toMatchObject({
      path: "A Blok / 1",
      land_share: 90,
      gross_m2: 1_050_000,
      people_count: 3,
      holding: "empty",
      owed: 0,
    });
    // By number, not by letter: 2 before 10.
    expect(paths(club, { kind: ["apartment"] })).toEqual([
      "A Blok / 1",
      "A Blok / 2",
      "A Blok / 10",
    ]);
    club.change("units.unit", block, { name: "Çınar" });
    expect(paths(club, { parent: [block.id] })).toEqual([
      "Çınar / 1",
      "Çınar / 2",
      "Çınar / 10",
    ]);
    const renamed = club.get("units.unit", block.id);
    expect(
      club.refusal("units.unit:save", {
        id: block.id,
        version: renamed.version,
        parent: block.id,
      })
    ).toBe("INVALID");
    expect(
      club.refusal("units.unit:save", {
        id: block.id,
        version: renamed.version,
        kind: "storage",
      })
    ).toBe("INVALID");
    expect(
      club.refusal("units.unit:save", {
        id: null,
        version: null,
        name: "Depo",
        kind: "storage",
        people_count: 2,
      })
    ).toBe("INVALID");
    expect(club.refusal("units.history", { unit: "yok" })).toBe("NOT_FOUND");
  });

  it("keeps who owned and who lived there; a debt stays with whom it was born on", () => {
    const { club, flat, hold } = openSite();
    const five = flat("5");
    const [ali, veli, can] = ["Ali Er", "Veli Er", "Can Su"].map((name) =>
      club.person(name, { role_owner: false })
    ) as [Row, Row, Row];
    hold(five.id, "owner", ali.id, "2026-01-01");
    expect(club.get("units.unit", five.id)["holding"]).toBe("owned");
    const [first] = hold(five.id, "tenant", can.id, "2026-03-01").filter(
      ({ role }) => role === "tenant"
    );
    club.owe(first?.account as string, 150_000, "2026-11-01", "2026-11-10");
    expect(club.get("units.unit", five.id)).toMatchObject({
      holding: "rented",
      owner: "Ali Er",
      occupant: "Can Su",
      owed: 150_000,
    });
    const after = hold(five.id, "owner", veli.id, "2026-12-01");
    expect(after.filter(({ role }) => role === "owner")).toMatchObject(
      [
        { name: "Ali Er", from: "2026-01-01", to: "2026-11-30", isNow: false },
        {
          name: "Veli Er",
          from: "2026-12-01",
          to: null,
          isNow: true,
          balance: 0,
        },
      ].toSorted(
        (a, b) =>
          after.findIndex(({ name }) => name === a.name) -
          after.findIndex(({ name }) => name === b.name)
      )
    );
    // The tenant leaves: the flat still shows what they owe, they still owe it.
    const left = hold(five.id, "tenant", null, "2026-12-15");
    expect(left.find(({ role }) => role === "tenant")).toMatchObject({
      to: "2026-12-14",
      isNow: false,
      balance: 150_000,
    });
    expect(club.get("units.unit", five.id)).toMatchObject({
      occupant: "Veli Er",
      owed: 150_000,
    });
    // Nobody lives in it: its owner is not told as the one who does.
    const emptied = club.change("units.unit", five, { people_count: 0 });
    expect(club.get("units.unit", five.id)).toMatchObject({
      holding: "empty",
      owner: "Veli Er",
      occupant: null,
    });
    club.change("units.unit", emptied, { people_count: 3 });
    expect(club.get("party.contact", can.id)).toMatchObject({
      role_tenant: true,
      owed: 150_000,
      units: null,
    });
    expect(club.get("party.contact", veli.id)).toMatchObject({
      role_owner: true,
      units: "A Blok / 5",
    });
    // They come back: to their own account of the flat, not to a new one.
    const back = hold(five.id, "tenant", can.id, TODAY).filter(
      ({ role }) => role === "tenant"
    );
    expect(new Set(back.map(({ account }) => account)).size).toBe(1);
    expect(
      club.page("units.unit", { filters: { owed: { from: 1, to: null } } })
        .total
    ).toBe(1);
    expect(
      club.page("units.unit", {
        filters: { owed: { from: 200_000, to: null } },
      }).total
    ).toBe(0);
  });

  it("refuses what cannot be", () => {
    const { club, block, flat, hold } = openSite();
    const five = flat("5");
    const ali = club.person("Ali Er");
    const code = (input: Record<string, unknown>) =>
      club.refusal("units.owner.change", {
        unit: five.id,
        role: "owner",
        contact: ali.id,
        on: TODAY,
        ...input,
      });
    expect(code({ unit: block.id })).toBe("INVALID");
    expect(code({ contact: null })).toBe("INVALID");
    expect(code({ role: "tenant", contact: null })).toBe("WRONG_STATUS");
    hold(five.id, "owner", ali.id, "2026-06-01");
    expect(code({})).toBe("CONFLICT");
    const veli = club.person("Veli Er");
    expect(code({ contact: veli.id, on: "2026-05-01" })).toBe("INVALID");
    // The same day: the first never was.
    expect(
      hold(five.id, "owner", veli.id, "2026-06-01").map(({ name }) => name)
    ).toEqual(["Veli Er"]);
    const now = club.get("units.unit", five.id);
    expect(
      club.refusal("units.unit:remove", { id: five.id, version: now.version })
    ).toBe("CONFLICT");
    const empty = flat("6");
    expect(club.page("units.unit", { filters: { holding: [] } }).total).toBe(3);
    expect(
      club
        .page("units.unit", { filters: { holding: ["empty"] } })
        .rows.map(({ id }) => id)
    ).toEqual([empty.id]);
    club.call("units.unit:remove", { id: empty.id, version: empty.version });
    expect(paths(club, { kind: ["apartment"] })).toEqual(["A Blok / 5"]);
  });

  it("lets nobody who owes leave on the day they came: the flat would lose the debt", () => {
    const { club, flat, hold } = openSite();
    const unit = flat("1").id;
    const ece = club.person("Ece");
    const account = hold(unit, "tenant", ece.id, TODAY)[0]?.account;
    club.call("billing.charge", {
      account,
      item: club.page("catalog.revenue-item").rows[0]?.id,
      amount: 8_069,
      dueOn: TODAY,
      description: "Aidat",
    });
    const leave = { unit, role: "tenant", contact: null };
    expect(club.why("units.owner.change", { ...leave, on: TODAY })).toContain(
      "borcu ya da alacağı duruyor"
    );
    const [gone] = hold(unit, "tenant", null, "2026-12-23");
    expect(gone).toMatchObject({ name: "Ece", to: TODAY, balance: 8_069 });
    expect(club.get("units.unit", unit)["owed"]).toBe(8_069);
  });

  it("moves a person to another flat with an account of its own", () => {
    const { club, flat, hold } = openSite();
    const [one, two] = [flat("1"), flat("2")];
    const can = club.person("Can Su");
    hold(one.id, "tenant", can.id, "2026-02-01");
    const moved = club.call<Holding[]>("units.move", {
      contact: can.id,
      from: one.id,
      to: two.id,
      on: "2026-12-01",
    });
    expect(moved).toMatchObject([
      { role: "tenant", name: "Can Su", from: "2026-12-01", to: null },
    ]);
    const [before] = club.call<Holding[]>("units.history", { unit: one.id });
    expect(before).toMatchObject({ to: "2026-11-30" });
    expect(before?.account).not.toBe(moved[0]?.account);
    const move = { contact: can.id, from: one.id, to: two.id, on: TODAY };
    expect(club.refusal("units.move", move)).toBe("WRONG_STATUS");
    expect(club.refusal("units.move", { ...move, to: one.id })).toBe("INVALID");
  });

  it("takes the last change back", () => {
    const { club, flat, hold } = openSite();
    const one = flat("1");
    hold(one.id, "owner", club.person("Ali Er").id, "2026-02-01");
    const undo = (step: number) => ({ step });
    const first = club.call<{ step: number; label: string }>("core.undo.peek");
    expect(first.label).toBe("Daire değişikliği");
    hold(one.id, "tenant", club.person("Can Su").id, "2026-03-01");
    // Not the last one any more: its message takes nothing back.
    expect(club.refusal("core.undo", undo(first.step))).toBe("WRONG_STATUS");
    const last = club.call<{ step: number }>("core.undo.peek");
    expect(club.call("core.undo", undo(last.step))).toEqual({
      label: "Daire değişikliği",
    });
    expect(club.call("units.history", { unit: one.id })).toMatchObject([
      { role: "owner", name: "Ali Er", to: null },
    ]);
  });
});

it("a flat's number is once in its block, and a refusal says so of the flat", () => {
  const club = openClub({ program: SITE });
  const block = club.add("units.unit", { name: "A Blok", kind: "block" });
  const unit = club.add("units.unit", {
    name: "16",
    kind: "apartment",
    parent: block.id,
  });
  const lale = club.add("units.unit", { name: "Lale", kind: "block" });
  const again = { name: "16", kind: "apartment", id: null, version: null };
  expect(club.why("units.unit:save", { ...again, parent: block.id })).toContain(
    "“A Blok / 16” zaten var."
  );
  club.add("units.unit", { ...again, parent: lale.id });
  // Saved as it is, it does not stand in its own way.
  expect(club.change("units.unit", unit, { note: "Köşe" })["note"]).toBe(
    "Köşe"
  );
  expect(
    club.why("units.unit:remove", {
      id: block.id,
      version: club.get("units.unit", block.id).version,
    })
  ).toContain("İçinde başka yerler var");
});

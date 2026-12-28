import { journalEventSql } from "@handijitcom/data/sqlite";
import {
  ALL_RECORDS,
  BASE_MODULES,
  defineMembershipProgram,
  isExported,
  isImported,
  MEMBERSHIP_CHANNELS,
  membershipReports,
  MENU_ITEMS,
  MESSAGE_TEXTS,
  messageDefaults,
  MODULE_LIST,
  OUTPUT_NAMES,
  ENGINE_TERMS,
  reportGroups,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { MembershipProgramSpec } from "@handijitcom/engine-membership-courses-and-dues";
import { describe, expect, it } from "vitest";

const SPEC = { id: "deneme", name: "Deneme", glyph: "program-frame" };
const define = (spec: Partial<MembershipProgramSpec> = {}) =>
  defineMembershipProgram({ ...SPEC, ...spec });

const TEAM = {
  group: "Takım",
  "group.plural": "Takımlar",
  "group.acc": "takımı",
  "group.gen": "takımın",
  "group.dat": "takıma",
  "group.abl": "takımdan",
};

describe("a program on the engine", () => {
  it("has the engine's whole menu and every module unless its sector names fewer", () => {
    const program = define();
    expect(program.menu).toEqual(MENU_ITEMS);
    expect(program.modules).toEqual(MODULE_LIST);
    expect(program.start).toBe("today");
    expect(program.isModuleOn("core")).toBe(true);
    expect(program.isModuleOn("unknown")).toBe(false);
    expect(program.setup).toBeNull();
    expect(program.forKind(null).menu).toEqual(MENU_ITEMS);
  });

  // S18: a set of modules that cannot work stops the start.
  it("refuses a sector file that cannot work", () => {
    for (const spec of [
      { modules: MODULE_LIST.filter((module) => module !== "core") },
      { modules: MODULE_LIST.filter((module) => module !== "messaging") },
      // The groups are a menu item of the module that keeps them.
      {
        menu: ["today", "groups", "reports"],
        modules: MODULE_LIST.filter((module) => module !== "program"),
      },
      // Nothing needs the leads, yet their menu item cannot stand without them.
      {
        menu: ["today", "leads", "reports"],
        modules: MODULE_LIST.filter((module) => module !== "leads"),
      },
      { roles: [] },
      { unitKinds: [] },
      { personFields: { name: { kind: "text", label: "Ad" } } },
      { presets: { lists: { yok: [] } } },
      { terms: { group: "Takım" } },
    ] as Partial<MembershipProgramSpec>[])
      expect(() => define(spec)).toThrow(TypeError);
  });

  it("says the engine's words the sector's way", () => {
    const program = define({ terms: { ...TEAM, "role.member": "Sporcu" } });
    expect(program.term("group")).toBe("Takım");
    expect(program.term("role.member")).toBe("Sporcu");
    expect(program.lookup("group.plural")).toBe("Takımlar");
    expect(program.lookup("unknown")).toBeUndefined();
    expect(program.text({ term: "group" })).toBe("Takım");
    expect(program.text("Ad")).toBe("Ad");
    expect(program.terms["group.acc"]).toBe("takımı");
  });

  it("is of the kind chosen at its first start", () => {
    const program = define({
      setup: {
        label: "Ne açıyorsunuz?",
        kinds: [
          { value: "club", label: "Kulüp", terms: TEAM, start: "groups" },
          {
            value: "gym",
            label: "Salon",
            menu: ["today", "people", "reports"],
            start: "people",
            modules: BASE_MODULES,
          },
        ],
      },
    });
    expect(program.forKind("club")).toMatchObject({ start: "groups" });
    expect(program.forKind("club").term("group")).toBe("Takım");
    const gym = program.forKind("gym");
    expect(gym.isModuleOn("program")).toBe(false);
    expect(gym.start).toBe("people");
    const columns = (face: typeof gym): string[] =>
      (face.records.find(({ id }) => id === "contact")?.list.columns ?? []).map(
        ({ field }) => field
      );
    expect(columns(gym)).toContain("units");
    expect(columns(program.forKind("club"))).toContain("group");
    // A program without flats says nothing of owners.
    const rooms = define({ unitKinds: ["hall"] }).records.find(
      ({ id }) => id === "unit"
    );
    expect(rooms?.list.columns.map(({ field }) => field)).not.toContain(
      "owner"
    );
    expect(rooms?.list.filters?.map(({ id }) => id)).not.toContain("owed");
    expect(program.forKind("yok").term("group")).toBe("Grup");
  });

  it("offers the kinds of service it sells, a pack of rights only where rights are counted", () => {
    const kindsOf = (spec: Partial<MembershipProgramSpec>) => {
      const kind = define(spec).records.find(({ id }) => id === "service")
        ?.fields["kind"] as { options: readonly { value: string }[] };
      return kind.options.map(({ value }) => value);
    };
    const offer = { kinds: ["dues", "entitlement_pack"] } as const;
    expect(new Set(kindsOf({ offer }))).toEqual(new Set(offer.kinds));
    expect(
      kindsOf({
        offer,
        modules: BASE_MODULES,
        menu: ["today", "people", "reports"],
      })
    ).toEqual(["dues"]);
  });
});

describe("the engine's lists", () => {
  it("keeps the outputs to main and guards every write", () => {
    expect(MEMBERSHIP_CHANNELS.all).toContain("core.settings.get");
    expect(MEMBERSHIP_CHANNELS.all).not.toContain("outputs.render");
    expect(MEMBERSHIP_CHANNELS.internal).toContain("outputs.render");
    expect(MEMBERSHIP_CHANNELS.writes).toContain("program.member.move");
    expect(MEMBERSHIP_CHANNELS.writes).not.toContain("dashboard.report.page");
  });

  it("puts every record and report in a module of the engine", () => {
    for (const { module } of ALL_RECORDS) expect(MODULE_LIST).toContain(module);
    const reports = membershipReports({
      face: define(),
      today: () => "2026-12-22",
      settlePlans: () => 0,
      journalEvent: journalEventSql(),
      journalPacked: () => "[]",
    });
    const groups = reportGroups(ENGINE_TERMS.of()).map(({ id }) => id);
    for (const { group } of reports) {
      expect(groups).toContain(group);
      expect(MODULE_LIST).toContain(group);
    }
  });

  it("has a default for every message text, with only the marks the text fills", () => {
    const defaults = messageDefaults("öğrenci");
    for (const { setting, marks } of MESSAGE_TEXTS) {
      const known = new Set([...marks, "öğrenci", "firma", "telefon"]);
      const used = [...String(defaults[setting]).matchAll(/\{([^}]+)\}/gu)].map(
        (match) => match[1] as string
      );
      expect(used.length).toBeGreaterThan(0);
      expect(used.filter((mark) => !known.has(mark))).toEqual([]);
    }
  });

  it("exports and imports the records that say how", () => {
    expect(isExported({ export: { columns: ["name"] } })).toBe(true);
    expect(isExported({})).toBe(false);
    expect(isExported({ export: false })).toBe(false);
    expect(isImported({ import: {} })).toBe(true);
    expect(isImported({})).toBe(false);
    expect(isImported({ import: false })).toBe(false);
  });

  it("names every output", () => {
    for (const name of Object.values(OUTPUT_NAMES)) expect(name).not.toBe("");
  });
});

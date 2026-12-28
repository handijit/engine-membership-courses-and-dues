import {
  defineSectorModule,
  migrateModules,
} from "@handijitcom/engine-kit/sqlite";
import type { EngineModule } from "@handijitcom/engine-kit/sqlite";
import {
  BASE_MODULES,
  defineMembershipProgram,
} from "@handijitcom/engine-membership-courses-and-dues";
import {
  MEMBERSHIP_MIGRATION_CHAIN,
  MEMBERSHIP_TABLES,
} from "@handijitcom/engine-membership-courses-and-dues/sqlite";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import type { TestWorldOptions } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished } from "vitest";

const open = (options: TestWorldOptions = {}) => {
  const world = createTestWorld(options);
  onTestFinished(world.close);
  return world;
};

describe("the migration chain", () => {
  it("makes every declared table and changes nothing the second time", () => {
    const db = new DatabaseSync(":memory:");
    migrateModules(db, MEMBERSHIP_MIGRATION_CHAIN);
    const made = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name GLOB 'membership_*'"
      )
      .all()
      .map((row) => String(row["name"]));
    expect(made.sort()).toEqual(
      [...MEMBERSHIP_TABLES.map(({ name }) => name), "membership_schema"].sort()
    );
    expect(
      migrateModules(db, MEMBERSHIP_MIGRATION_CHAIN).every(
        ({ from, to }) => from === to
      )
    ).toBe(true);
  });
});

describe("a file of an earlier version", () => {
  it("keeps its enrolments, their first month by the days as it was", () => {
    const db = new DatabaseSync(":memory:");
    const own = MEMBERSHIP_MIGRATION_CHAIN.at(-1) as EngineModule;
    migrateModules(db, [
      ...MEMBERSHIP_MIGRATION_CHAIN.slice(0, -1),
      { ...own, steps: own.steps.slice(0, 1) },
    ]);
    const columns = (): readonly string[] =>
      db
        .prepare("SELECT name FROM pragma_table_info('membership_enrollment')")
        .all()
        .map((row) => String(row["name"]));
    expect(columns()).not.toContain("first_month");
    db.exec("PRAGMA foreign_keys = OFF");
    // A row as the first version wrote it: every column it could not leave empty.
    const needed = db
      .prepare(
        `SELECT name, type FROM pragma_table_info('membership_enrollment') WHERE name = 'id' OR ("notnull" = 1 AND dflt_value IS NULL)`
      )
      .all() as { name: string; type: string }[];
    db.exec("PRAGMA ignore_check_constraints = ON");
    db.prepare(
      `INSERT INTO membership_enrollment (${needed.map(({ name }) => name).join(", ")})
       VALUES (${needed.map(() => "?").join(", ")})`
    ).run(
      ...needed.map(({ name, type }) =>
        name === "id" ? "kept" : type === "INTEGER" ? 1 : "x"
      )
    );
    migrateModules(db, MEMBERSHIP_MIGRATION_CHAIN);
    expect(
      db.prepare("SELECT id, first_month FROM membership_enrollment").all()
    ).toMatchObject([{ id: "kept", first_month: null }]);
  });
});

describe("the data process", () => {
  it("asks for the first start once and keeps its answer over a restart", () => {
    const world = open();
    expect(world.call("shell.firstRun")).toMatchObject({
      due: true,
      company: { name: "Örnek İşletme" },
    });
    world.call("shell.firstRun.done");
    world.restart();
    expect(world.call("shell.firstRun")).toMatchObject({ due: false });
  });

  it("keeps a setting under its version", () => {
    const world = open();
    world.call("core.settings.save", { key: "shell.zoom", value: 2 });
    expect(world.call("core.settings.get", { keys: ["shell.zoom"] })).toEqual({
      "shell.zoom": { value: 2, version: 1 },
    });
    expect(
      world.refusal("core.settings.save", {
        key: "shell.zoom",
        value: 3,
        version: 7,
      })
    ).toBe("VERSION_CONFLICT");
  });

  it("loads and removes the sector's sample", () => {
    const world = open({
      sector: {
        sample: (call) => {
          call("core.settings.save", { key: "sample.note", value: "örnek" });
        },
      },
    });
    const note = (): unknown =>
      world.call<Record<string, { value: unknown }>>("core.settings.get", {
        keys: ["sample.note"],
      })["sample.note"]?.value;
    // A setting is no record: it is not counted, and goes with the sample all the same.
    expect(world.call("sample.load")).toEqual({ rows: 0 });
    expect(note()).toBe("örnek");
    world.call("sample.clear");
    expect(note()).toBeNull();
    expect(open().call("sample.load")).toEqual({ rows: 0 });
  });

  it("answers the reports, the search and the transfer", () => {
    const world = open({ now: () => Date.parse("2026-12-22T09:00:00Z") });
    expect(world.call("dashboard.report.list")).toBeInstanceOf(Array);
    expect(world.call("shell.search", { text: "yok" })).toEqual([]);
    expect(world.call("transfer.export.tables")).toBeInstanceOf(Array);
    expect(
      world.refusal("outputs.render", { output: "yok", record: "1" })
    ).toBe("NOT_FOUND");
    expect(world.refusal("outputs.merge", { items: [] })).toBe("INVALID");
    expect(
      world.refusal("outputs.merge", {
        items: [{ output: "yok", record: "1" }],
      })
    ).toBe("NOT_FOUND");
  });

  it("throws a refusal with its fields: a test that fails says why", () => {
    const world = open();
    expect(() => world.call("outputs.merge", { items: [] })).toThrow(
      /^outputs\.merge: .+ items: .+/
    );
    const broken = open({
      sector: { sample: (call) => call("outputs.merge", { items: [] }) },
    });
    // Which step of the sample stopped it.
    expect(() => broken.call("sample.load")).toThrow(/"outputs\.merge"/);
  });

  it("refuses the operations of a module the program lacks", () => {
    const world = open({
      program: defineMembershipProgram({
        id: "az",
        name: "Az",
        glyph: "program-frame",
        menu: ["today", "people", "reports"],
        modules: BASE_MODULES,
      }),
    });
    expect(world.refusal("program.group.members", { group: "1" })).toBe(
      "ENGINE_MODULE_OFF"
    );
    expect(() => world.call("program.group:list", {})).toThrow(
      "Bu bölüm bu programda kapalı."
    );
  });

  it("takes a sector's tables and operations", () => {
    const world = open({
      sector: {
        modules: [
          defineSectorModule("deneme", {
            tables: [],
            steps: ["CREATE TABLE paket_deneme_not (id TEXT PRIMARY KEY);"],
          }),
        ],
        operations: ({ clock }) => ({ "sector.today": () => clock.today() }),
      },
    });
    expect(world.call("sector.today")).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(world.read("SELECT id FROM paket_deneme_not")).toEqual([]);
  });

  it("never keeps an empty message text", () => {
    const world = open();
    const key = "messaging.text.deneme";
    expect(world.refusal("core.settings.save", { key, value: " " })).toBe(
      "INVALID"
    );
  });

  it("prints an output under the company's letterhead", () => {
    const world = open({
      company: "Demir Ticaret",
      sector: {
        operations: ({ outputs }) => {
          outputs.register({
            code: "deneme",
            layouts: {
              A5: {
                key: "deneme",
                name: "Deneme",
                kind: "receipt",
                paper: "A5",
                source: "{{> letterhead}}<p>{{note}}</p>",
              },
            },
            title: () => "Deneme",
            data: (record, company) => ({
              company,
              document: { title: "DENEME", subtitle: "" },
              note: `Kayıt ${record}`,
            }),
          });
          return {
            "sector.saved": () => ({ ok: true, row: { id: "7" } }),
            "sector.none": () => null,
            "sector.count": () => ({ ok: true, rows: 2 }),
          };
        },
      },
    });
    const { html } = world.call<{ html: string }>("outputs.render", {
      output: "deneme",
      record: "12",
    });
    expect(html).toContain("Demir Ticaret");
    expect(html).toContain("Kayıt 12");
    // A record's save answers its row, a value of its own is answered as it is.
    expect(world.call("sector.saved")).toEqual({ id: "7" });
    expect(world.call("sector.none")).toBeNull();
    expect(world.call("sector.count")).toEqual({ ok: true, rows: 2 });
    expect(world.refusal("sector.none")).toBeUndefined();
  });

  it("says why a file does not open", () => {
    const broken = defineSectorModule("deneme", {
      tables: [],
      steps: ["BU SQL DEĞİL"],
    });
    expect(() => createTestWorld({ sector: { modules: [broken] } })).toThrow();
  });

  it("throws a fault with its code", () => {
    const world = open();
    expect(() => world.call("no.such.operation")).toThrow();
    world.call("core.settings.save", { key: "a", value: 1 });
    expect(() =>
      world.call("core.settings.save", { key: "a", value: 1, version: 9 })
    ).toThrow(/core\.settings\.save/);
  });
});

import { ALL_RECORDS } from "@handijitcom/engine-membership-courses-and-dues";
import { moduleTables } from "@handijitcom/engine-kit/sqlite";
import { auditSampleRemoval } from "@handijitcom/engine-kit/testing";
import { MEMBERSHIP_MIGRATION_CHAIN } from "@handijitcom/engine-membership-courses-and-dues/sqlite";
import { describe, expect, it } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import { openClub, TODAY } from "../support/club";

it.each(["course", "site"])("the sample of a %s loads whole", (kind) => {
  const club = openClub({ program: PROGRAM, sector: { sample: SAMPLE } });
  club.call("core.setup.apply", { kind });
  club.call("sample.load");
  expect(club.page("party.contact").total).toBeGreaterThan(2);
});

it("the handover report of a building leaves nothing out", () => {
  const club = openClub({ program: PROGRAM, sector: { sample: SAMPLE } });
  club.call("core.setup.apply", { kind: "site" });
  club.call("sample.load");
  const rowsOf = (
    id: string,
    filters: Record<string, unknown> = {}
  ): Record<string, unknown>[] =>
    club
      .call<{ rows: { values: Record<string, unknown> }[] }>(
        "dashboard.report.page",
        { id, request: { filters } }
      )
      .rows.map(({ values }) => values);
  const handed = rowsOf("building-handover");
  const part = (name: string): Record<string, unknown>[] =>
    handed.filter((row) => row["part_name"] === name);
  expect([...new Set(handed.map((row) => row["part_name"]))]).toEqual([
    "Kasa ve banka",
    "Fonlar",
    "Borçlular",
    "Hukuki takip",
    "Açık arızalar",
    "Bakım planları",
    "Takipteki kararlar",
    "Süren sözleşmeler",
  ]);
  const sum = (rows: readonly Record<string, unknown>[], key: string): number =>
    rows.reduce((total, row) => total + (row[key] as number), 0);
  expect(sum(part("Borçlular"), "amount")).toBe(
    sum(rowsOf("debtors", { as_of: TODAY }), "balance")
  );
  expect(part("Borçlular").map(({ detail }) => detail)).toContain(
    "0535 700 10 03"
  );
  expect(sum(part("Fonlar"), "amount")).toBe(sum(rowsOf("funds"), "left_over"));
  expect(sum(part("Hukuki takip"), "amount")).toBe(
    sum(club.page("billing.legal").rows, "remaining")
  );
  expect(part("Bakım planları")).toHaveLength(club.page("facility.plan").total);
  expect(part("Süren sözleşmeler")).toMatchObject([
    { name: "Yükseliş Asansör", detail: "Asansör bakımı" },
  ]);
});

describe.each(["course", "site"])(
  "the sample of a %s and the business",
  (kind) => {
    const open = () => {
      const club = openClub({ program: PROGRAM, sector: { sample: SAMPLE } });
      club.call("core.setup.apply", { kind });
      return club;
    };
    /** The business's own payer gives cash over its till. */
    const takeCash = (club: ReturnType<typeof open>, name: string): string => {
      const account = club.accountOf(club.person(name).id);
      club.owe(account, 50_000, TODAY);
      club.call("billing.collect", { account, amount: 50_000, method: "cash" });
      return account;
    };
    const inTill = (club: ReturnType<typeof open>): number =>
      club.engine().services.treasury.accountFor({ method: "cash" }).balance;

    it("loads beside money the business took, and leaves it when it goes", () => {
      const club = open();
      const own = takeCash(club, "Kendi Kişim");
      club.call("sample.load");
      expect(club.page("party.contact").total).toBeGreaterThan(3);
      club.call("sample.clear");
      expect(club.page("party.contact").rows.map(({ name }) => name)).toEqual([
        "Kendi Kişim",
      ]);
      expect(club.get("party.account", own)["balance"]).toBe(0);
      expect(inTill(club)).toBe(50_000);
    });

    it("goes when the business took money beside it, and comes again", () => {
      const club = open();
      club.call("sample.load");
      club.call("enrollment.expire");
      takeCash(club, "Kendi Kişim");
      club.call("sample.clear");
      expect(club.page("party.contact").rows.map(({ name }) => name)).toEqual([
        "Kendi Kişim",
      ]);
      expect(inTill(club)).toBe(50_000);
      club.call("sample.load");
      club.call("sample.clear");
      expect(club.page("party.contact").total).toBe(1);
      expect(inTill(club)).toBe(50_000);
    });
  }
);

it("a sample group the business's own student joined stays, with what it stands on", () => {
  const club = openClub({ program: PROGRAM, sector: { sample: SAMPLE } });
  club.call("core.setup.apply", { kind: "course" });
  club.call("sample.load");
  const group = club.page("program.group").rows[0] as { id: string };
  const own = club.person("Kendi Öğrencim");
  club.call("program.member.move", {
    contact: own.id,
    to: group.id,
    on: TODAY,
    isSure: true,
  });
  club.call("sample.clear");
  expect(club.page("program.group").rows.map(({ id }) => id)).toEqual([
    group.id,
  ]);
  // The group's teacher stays with it.
  expect(club.page("party.contact").rows.map(({ name }) => name)).toEqual([
    "Elif Demir",
    "Kendi Öğrencim",
  ]);
  expect(club.get("party.contact", own.id)["group"]).toBe(group.id);
  // What stayed is the business's own now: a second sample says what it runs into.
  expect(club.why("sample.load")).toContain("başka bir");
  expect(club.page("program.group").total).toBe(1);
});

it("a sample group the business uses keeps its timetable, not its sample students", () => {
  const club = openClub({ program: PROGRAM, sector: { sample: SAMPLE } });
  club.call("core.setup.apply", { kind: "course" });
  club.call("sample.load");
  const { db } = club.engine().data;
  const lessons = (): unknown[] =>
    db
      .prepare(
        "SELECT id, starts_at, status FROM scheduling_session WHERE group_id = ? ORDER BY id"
      )
      .all(group);
  const { id: group } = db
    .prepare(
      "SELECT group_id AS id FROM scheduling_session WHERE series_id IS NOT NULL LIMIT 1"
    )
    .get() as { id: string };
  const own = club.person("Kendi Öğrencim");
  club.call("program.member.move", {
    contact: own.id,
    to: group,
    on: TODAY,
    isSure: true,
  });
  const taught = lessons();
  expect(taught.length).toBeGreaterThan(1);
  const { kept, rows } = club.call<{ kept: number; rows: number }>(
    "sample.clear"
  );
  expect(kept).toBeGreaterThan(taught.length);
  expect(rows).toBeGreaterThan(kept);
  expect(lessons()).toEqual(taught);
  expect(
    db.prepare("SELECT COUNT(*) AS count FROM scheduling_attendance").get()
  ).toEqual({ count: 0 });
  expect(club.page("party.contact").total).toBe(2);
});

it.each(["course", "site"])(
  "a copy of any record of a %s is written or refused in a sentence, and the sample goes from under it whole",
  (kind) => {
    const club = openClub({ program: PROGRAM, sector: { sample: SAMPLE } });
    club.call("core.setup.apply", { kind });
    club.call("sample.load");
    const isOn = club.engine().operations.isModuleOn;
    let copied = 0;
    for (const { channel, fields, module } of ALL_RECORDS) {
      if (channel === undefined || !isOn(module)) continue;
      for (const row of club.page(channel, { limit: 30 }).rows) {
        const values = Object.fromEntries(
          Object.entries(fields)
            .filter(([, { readOnly }]) => readOnly !== true)
            .map(([name]) => [name, row[name]])
        );
        const save = club.engine().ops[`${channel}:save`] as (
          input: unknown
        ) => { ok: boolean; message?: string };
        const said = save({ ...values, id: null, version: null });
        expect(said.ok || (said.message as string).length > 10).toBe(true);
        copied += 1;
      }
    }
    expect(copied).toBeGreaterThan(40);
    // The business also takes money from everyone the sample left in debt.
    for (const { id, balance } of club.page("party.account", { limit: 200 })
      .rows as unknown as { id: string; balance: number }[])
      if (balance > 0)
        club.call("billing.collect", {
          account: id,
          amount: 100,
          method: "cash",
        });
    expect(
      auditSampleRemoval({
        data: club.engine().data,
        registry: moduleTables(MEMBERSHIP_MIGRATION_CHAIN),
        clear: () => club.call("sample.clear"),
        // They stand without who enrolled, asked, played or was paid for them.
        holders: [
          "membership_group",
          "membership_period",
          "membership_service",
          "scheduling_session",
        ],
        // A flat called "1" is not the search row 1.
        loose: ["asset_object.name"],
      })
    ).toEqual([]);
  }
);

it.each(["course", "site"])(
  "a %s's file is what it was before the sample, a year of nights later",
  (kind) => {
    let now = Date.parse(`${TODAY}T09:00:00Z`);
    const club = openClub({
      program: PROGRAM,
      sector: { sample: SAMPLE },
      now: () => now,
    });
    club.call("core.setup.apply", { kind });
    const { db } = club.engine().data;
    /** Every row of every table but the journal, which forgets nothing. */
    const file = (): Record<string, unknown> =>
      Object.fromEntries(
        (
          db
            .prepare(
              "SELECT name FROM sqlite_schema WHERE type = 'table' AND name <> 'data_journal' AND name NOT LIKE '%fts%'"
            )
            .all() as { name: string }[]
        ).map(({ name }) => [
          name,
          db
            .prepare(`SELECT * FROM "${name}"`)
            .all()
            .map((row) => ({ ...(row as object), updated_at: null })),
        ])
      );
    /** How many records each full-text index answers for. */
    const indexed = (): unknown[] =>
      [
        "asset_object_fts",
        "attachment_file_fts",
        "commercialdocument_document_fts",
        "product_product_fts",
      ].map((name) =>
        db.prepare(`SELECT COUNT(*) AS count FROM "${name}"`).get()
      );
    const before = file();
    const found = indexed();
    club.call("sample.load");
    now = Date.parse("2027-12-22T09:00:00Z");
    club.call("enrollment.expire");
    club.call("sample.clear");
    expect(file()).toEqual(before);
    expect(indexed()).toEqual(found);
  }
);

it("what a night ended for the sample's people goes with them", () => {
  let now = Date.parse(`${TODAY}T09:00:00Z`);
  const club = openClub({
    program: PROGRAM,
    sector: { sample: SAMPLE },
    now: () => now,
  });
  club.call("core.setup.apply", { kind: "course" });
  club.call("sample.load");
  now = Date.parse("2027-12-22T09:00:00Z");
  expect(
    club.call<{ rights: number }>("enrollment.expire").rights
  ).toBeGreaterThan(0);
  club.call("sample.clear");
  expect(club.page("party.contact").total).toBe(0);
  expect(club.page("enrollment.enrollment").total).toBe(0);
  expect(club.page("catalog.service").total).toBe(0);
});

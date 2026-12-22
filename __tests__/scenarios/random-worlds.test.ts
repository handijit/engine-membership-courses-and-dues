import { checkWorlds, runWorld } from "@handijitcom/engine-kit/testing";
import type { Invariant, WorldStep } from "@handijitcom/engine-kit/testing";
import type { MembershipWorld } from "@handijitcom/engine-membership-courses-and-dues/sqlite";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import type { TestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { describe, expect, it } from "vitest";

type World = {
  readonly host: TestWorld;
  readonly engine: MembershipWorld;
  readonly clock: { now: number };
  readonly people: string[];
  readonly groups: readonly string[];
  readonly flats: readonly string[];
  /** What each account was charged and paid, as the steps wrote it (invariant 3). */
  readonly money: Map<string, number>;
  readonly opening: Map<string, number>;
  /** The ledger's rows as they were first seen (invariant 6). */
  readonly written: Map<string, string>;
  /** The stays of the closed period's group when it was closed (invariant 4). */
  frozen: string | null;
};

const START = Date.parse("2026-11-02T09:00:00Z");
const DAY_MS = 86_400_000;

const setup = (): World => {
  const clock = { now: START };
  let engine: MembershipWorld | undefined;
  const host = createTestWorld({
    now: () => clock.now,
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
  });
  const save = (channel: string, values: object): string =>
    host.call<{ id: string }>(`${channel}:save`, values).id;
  const period = save("program.period", {
    name: "Güz",
    starts_on: "2026-09-01",
    ends_on: "2027-01-31",
  });
  return {
    host,
    engine: engine as MembershipWorld,
    clock,
    people: ["Ayşe", "Veli", "Can", "Ece"].map((name) =>
      save("party.contact", { name })
    ),
    groups: [
      save("program.group", { name: "Dönemli", period, capacity: 2 }),
      save("program.group", { name: "Açık", capacity: 3 }),
    ],
    flats: ["1", "2"].map((name) =>
      save("units.unit", { name, kind: "apartment" })
    ),
    money: new Map(),
    opening: new Map(),
    written: new Map(),
    frozen: null,
  };
};

const pick = <T>(rows: readonly T[], draw: number): T =>
  rows[Math.floor(draw * rows.length)] as T;

/** What succeeded at least once: a world that only refuses proves nothing. */
const done = new Set<string>();

/** Asks for an operation; a refusal is an answer, a fault breaks the world. */
const ask = ({ host }: World, channel: string, input: unknown): unknown => {
  const answer = host.answer<{ ok: boolean; code?: string }>(channel, input);
  if (answer.ok) done.add(channel);
  return answer.ok ? "ok" : answer.code;
};
const all = <Row>({ engine }: World, sql: string, ...params: string[]): Row[] =>
  engine.data.db.prepare(sql).all(...params) as Row[];
const dayOf = ({ clock }: World, back = 0): string =>
  new Date(clock.now - back * DAY_MS).toISOString().slice(0, 10);
const accounts = (world: World): string[] =>
  all<{ id: string }>(
    world,
    "SELECT id FROM party_account WHERE deleted_at IS NULL ORDER BY id"
  ).map(({ id }) => id);
const add = (map: Map<string, number>, key: string, amount: number): void => {
  map.set(key, (map.get(key) ?? 0) + amount);
};
const staysOfClosed = (world: World): string =>
  JSON.stringify(
    all(
      world,
      `SELECT id, starts_on, ends_on FROM membership_group_member
       WHERE group_id = ? AND deleted_at IS NULL ORDER BY id`,
      world.groups[0] as string
    )
  );

const STEPS: Readonly<
  Record<string, (world: World, draws: readonly number[]) => unknown>
> = {
  day: ({ clock }, [days = 0]) => {
    clock.now += Math.ceil(days * 9) * DAY_MS;
    return new Date(clock.now).toISOString().slice(0, 10);
  },
  group: (world, [who = 0, from = 0, to = 0, back = 0, sure = 0]) =>
    ask(world, "program.member.move", {
      contact: pick(world.people, who),
      from: from < 0.5 ? null : pick(world.groups, (from - 0.5) * 2),
      to: to < 0.2 ? null : pick(world.groups, (to - 0.2) / 0.8),
      on: dayOf(world, Math.floor(back * 5)),
      isSure: sure < 0.7,
    }),
  holder: (world, [flat = 0, role = 0, who = 0, back = 0]) =>
    ask(world, "units.owner.change", {
      unit: pick(world.flats, flat),
      role: role < 0.5 ? "owner" : "tenant",
      contact: who < 0.15 ? null : pick(world.people, (who - 0.15) / 0.85),
      on: dayOf(world, Math.floor(back * 4)),
    }),
  move: (world, [who = 0, flat = 0]) =>
    ask(world, "units.move", {
      contact: pick(world.people, who),
      from: pick(world.flats, flat),
      to: pick(world.flats, 1 - flat - 0.001),
      on: dayOf(world),
    }),
  charge: (world, [which = 0, amount = 0, due = 0]) => {
    const account = pick(accounts(world), which);
    const kurus = 1 + Math.floor(amount * 200_000);
    world.engine.context.transaction(() =>
      world.engine.services.billingSchedule.accrue({
        accountId: account as never,
        date: dayOf(world),
        dueDate: dayOf(world, -Math.floor(due * 20)),
        amount: kurus as never,
        description: "Aidat",
      } as never)
    );
    // As the billing part does after its charges: an advance closes them.
    world.engine.services.party.ledger.autoAllocate(account as never);
    add(world.money, account, kurus);
    done.add("charge");
    return kurus;
  },
  pay: (world, [which = 0, amount = 0]) => {
    const account = pick(accounts(world), which);
    const kurus = 1 + Math.floor(amount * 150_000);
    const { ledger } = world.engine.services.party;
    ledger.post({
      accountId: account as never,
      date: dayOf(world),
      kind: "collection",
      side: "credit",
      amount: kurus as never,
    });
    ledger.autoAllocate(account as never);
    add(world.money, account, -kurus);
    return kurus;
  },
  opening: (world, [which = 0, amount = 0]) => {
    const account = pick(accounts(world), which);
    const kurus = Math.floor(amount * 90_000);
    const answer = ask(world, "party.openingDebt", {
      account,
      amount: kurus,
      on: dayOf(world),
    });
    if (answer === "ok") world.opening.set(account, kurus);
    return answer;
  },
  merge: (world, [keep = 0, gone = 0]) => {
    if (world.people.length < 3) return "few";
    const [kept, merged] = [pick(world.people, keep), pick(world.people, gone)];
    if (kept === merged) return "same";
    const before = accounts(world);
    const owner = new Map(
      all<{ id: string; contact_id: string }>(
        world,
        "SELECT id, contact_id FROM party_account WHERE deleted_at IS NULL AND kind = 'person'"
      ).map((row) => [row.contact_id, row.id])
    );
    const [{ version } = { version: 0 }] = all<{ version: number }>(
      world,
      "SELECT version FROM party_contact WHERE id = ?",
      merged
    );
    const isShut = world.frozen !== null;
    const answer = ask(world, "party.duplicates.merge", {
      keep: kept,
      merge: merged,
      version,
    });
    if (answer !== "ok") return answer;
    world.people.splice(world.people.indexOf(merged), 1);
    // The accounts that went are the ones no longer there: their money is the kept one's.
    const left = new Set(accounts(world));
    for (const account of before.filter((each) => !left.has(each))) {
      const into = owner.get(kept) as string;
      for (const map of [world.money, world.opening]) {
        add(map, into, map.get(account) ?? 0);
        map.delete(account);
      }
    }
    // Two people made one: their stays of a closed period are joined too.
    if (isShut) world.frozen = staysOfClosed(world);
    return answer;
  },
  close: (world) => {
    if (world.frozen !== null) return "closed";
    world.engine.data.db.exec(
      "UPDATE membership_period SET closed_at = '2026-12-01T00:00:00.000Z'"
    );
    world.frozen = staysOfClosed(world);
    return "ok";
  },
};

const INVARIANTS: readonly Invariant<World>[] = [
  {
    name: "a balance is the earlier debt, the charges and the payments",
    check: (world) =>
      accounts(world).flatMap((account) => {
        const { balance } = world.engine.services.party.ledger.balance(
          account as never
        );
        const said =
          (world.opening.get(account) ?? 0) + (world.money.get(account) ?? 0);
        return balance === said
          ? []
          : [`${account}: ${String(balance)} for ${String(said)}`];
      }),
  },
  {
    name: "what is open is what is owed, the oldest paid first",
    check: (world) =>
      accounts(world).flatMap((account) => {
        const { ledger } = world.engine.services.party;
        const open = ledger
          .openDebts({ accountId: account as never, today: dayOf(world) })
          .reduce((sum, { movement }) => sum + movement.openAmount, 0);
        const { balance } = ledger.balance(account as never);
        return open === Math.max(balance, 0)
          ? []
          : [`${account}: ${String(open)} open of ${String(balance)}`];
      }),
  },
  {
    name: "a charge has one movement",
    check: (world) =>
      all<{ id: string }>(
        world,
        `SELECT a.id FROM billingschedule_accrual a WHERE
           (SELECT COUNT(*) FROM party_movement m WHERE m.source_type = 'billingschedule.accrual'
              AND m.source_id = a.id) <> 1`
      ).map(({ id }) => id),
  },
  {
    name: "a person is in a group once on a day",
    check: (world) =>
      all<{ id: string }>(
        world,
        `SELECT a.id FROM membership_group_member a JOIN membership_group_member b
           ON b.contact_id = a.contact_id AND b.group_id = a.group_id AND b.id > a.id
           AND b.starts_on <= COALESCE(a.ends_on, '9999') AND a.starts_on <= COALESCE(b.ends_on, '9999')
         WHERE a.deleted_at IS NULL AND b.deleted_at IS NULL AND a.makeup = 0 AND b.makeup = 0`
      ).map(({ id }) => id),
  },
  {
    name: "a flat has one owner and one tenant on a day, each on their own account",
    check: (world) =>
      all<{ id: string }>(
        world,
        `SELECT a.id FROM asset_ownership a JOIN asset_ownership b
           ON b.object_id = a.object_id AND b.role = a.role AND b.id > a.id
           AND b.from_date <= COALESCE(a.to_date, '9999') AND a.from_date <= COALESCE(b.to_date, '9999')
         WHERE a.deleted_at IS NULL AND b.deleted_at IS NULL
         UNION ALL SELECT w.id FROM asset_ownership w LEFT JOIN party_account p ON p.id = w.party_id
           AND p.deleted_at IS NULL AND p.kind = 'unit' WHERE w.deleted_at IS NULL AND p.id IS NULL`
      ).map(({ id }) => id),
  },
  {
    name: "a closed period's groups stay as they were",
    check: (world) =>
      world.frozen === null || world.frozen === staysOfClosed(world)
        ? []
        : ["changed"],
  },
  {
    name: "a ledger's rows are never changed or removed",
    check: (world) => {
      const rows = new Map(
        all<{ id: string; content: string }>(
          world,
          "SELECT id, json_array(date, due_date, kind, side, amount, currency) AS content FROM party_movement"
        ).map(({ id, content }) => [id, content])
      );
      const broken = [...world.written].filter(
        ([id, content]) => rows.get(id) !== content
      );
      for (const [id, content] of rows) world.written.set(id, content);
      return broken.map(([id]) => id);
    },
  },
  {
    name: "the journal is whole",
    check: ({ engine }) => (engine.data.journal.verify().ok ? [] : ["broken"]),
  },
];

const run = (steps: readonly WorldStep[], log?: (line: string) => void) =>
  runWorld<World>({
    steps,
    setup,
    exec: (world, { op, draws }) => STEPS[op]?.(world, draws),
    invariants: INVARIANTS,
    teardown: ({ host }) => host.close(),
    ...(log === undefined ? {} : { log }),
  });

const OPS = [
  "group",
  "group",
  "group",
  "holder",
  "holder",
  "move",
  "charge",
  "charge",
  "pay",
  "opening",
  "merge",
  "close",
  "day",
];

describe("S19: any order of the slice's operations keeps the promises", () => {
  it("over 200 worlds", () => {
    const seeds = Array.from({ length: 200 }, (_, index) => index + 1);
    expect(checkWorlds({ seeds, length: 30, ops: OPS, run })).toEqual([]);
    expect([...done].sort()).toEqual([
      "charge",
      "party.duplicates.merge",
      "party.openingDebt",
      "program.member.move",
      "units.move",
      "units.owner.change",
    ]);
  }, 600_000);
});

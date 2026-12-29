// @vitest-environment jsdom
// What only some programs have on a shared screen stands there and nowhere else: the day's homework
// and boarding sheets, the budget, the law's word for a late debt, the choice of a block or a branch,
// and a flat's own people and account.
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import type { TestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { fireEvent, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { CashPage } from "../../lib/react/pages/CashPage";
import { FlowPage } from "../../lib/react/pages/FlowPage";
import { PeoplePage } from "../../lib/react/pages/PeoplePage";
import { UnitPage } from "../../lib/react/pages/UnitPage";
import { UnitsPage } from "../../lib/react/pages/UnitsPage";
import { openBench, optionsOf, pick } from "../support/bench";
import { COURSES, NURSERY, SITE, SPORT } from "../support/programs";

vi.mock("@handijitcom/electron/renderer", () => ({
  syncTheme: () => () => undefined,
  updateClient: {},
}));
vi.mock("@handijitcom/electron/update-ui", () => ({
  UpdateGate: ({ children }: { children: ReactNode }) => children,
  UpdateBanner: () => null,
}));
vi.mock("@handijitcom/license", () => ({ readOnlyNoticeOf: () => null }));
vi.mock("@handijitcom/license/react", () => ({
  LicenseGate: ({ children }: { children: ReactNode }) => children,
  LicenseBanner: () => null,
  LicenseSettings: () => null,
  useLicense: () => ({ status: "active" }),
}));

const FACES = [
  ["a course", COURSES, "course"],
  ["a crammer", COURSES, "crammer"],
  ["a study centre", COURSES, "study"],
  ["a nursery", NURSERY, null],
  ["a club", SPORT, "club"],
  ["a gym", SPORT, "gym"],
  ["a building", SITE, null],
] as const;

const adding =
  (world: TestWorld) =>
  (channel: string, values: object): string =>
    world.call<{ id: string }>(`${channel}:save`, {
      id: null,
      version: null,
      ...values,
    }).id;

const open = async (
  draw: () => ReactNode,
  program: (typeof FACES)[number][1],
  kind: string | null,
  world = createTestWorld({ program }),
  answers = {}
) => {
  if (kind !== null) world.call("core.setup.apply", { kind });
  const bench = await openBench(draw, answers, [], { program, world });
  await bench.idle();
  fireEvent.click(
    screen.getAllByRole("link", { name: "Tezgâh" })[0] as HTMLElement
  );
  await bench.idle();
  return bench;
};
const has = (role: string, name: string | RegExp): boolean =>
  screen.queryAllByRole(role, { name }).length > 0;

describe.each(FACES)("%s", (name, program, kind) => {
  it("has the budget as a tab of the money only where it has one", async () => {
    await open(() => <CashPage />, program, kind);
    expect(has("tab", "Bütçe")).toBe(
      ["a club", "a gym", "a building"].includes(name)
    );
  });

  it("asks for a branch or a block only where people or places have them", async () => {
    const world = createTestWorld({ program });
    const add = adding(world);
    add("staff.skill", { name: "Yüzme" });
    if (name === "a building") add("units.unit", { name: "A", kind: "block" });
    await open(
      () => (
        <>
          <PeoplePage />
          <UnitsPage />
        </>
      ),
      program,
      kind,
      world
    );
    expect(has("combobox", /Branş/)).toBe(["a club", "a gym"].includes(name));
    expect(has("combobox", /Blok/)).toBe(name === "a building");
  });
});

describe("the day's flow", () => {
  it.each([
    ["study", COURSES, "study", true],
    ["nursery", NURSERY, null, false],
  ] as const)(
    "of a %s opens the homework where the menu has no log",
    async (_name, program, kind, hasLog) => {
      await open(() => <FlowPage />, program, kind);
      expect(has("button", "Ödev girişi")).toBe(hasLog);
      expect(has("button", "Servis föyünü yazdır")).toBe(true);
      if (!hasLog) return;
      fireEvent.click(screen.getByRole("button", { name: "Ödev girişi" }));
      expect(await screen.findByTestId("logbook")).toBeTruthy();
    }
  );

  it("prints today's boarding sheet of every route at once", async () => {
    const world = createTestWorld({ program: NURSERY });
    const add = adding(world);
    const merged = vi.fn<(items: unknown) => unknown>(() => ({
      document: null,
      error: "Belge hazırlanamadı.",
    }));
    const bench = await open(() => <FlowPage />, NURSERY, null, world, {
      "outputs:render": merged,
    });
    const press = async (): Promise<void> => {
      fireEvent.click(
        screen.getByRole("button", { name: "Servis föyünü yazdır" })
      );
      await bench.idle();
    };
    await press();
    expect(screen.getByText("Henüz servis güzergâhı yok.")).toBeTruthy();
    expect(merged).not.toHaveBeenCalled();
    const routes = ["Moda", "Erenköy"].map((route) =>
      add("routes.route", {
        name: route,
        stops: [{ name: "İskele", outbound: "07:40", return: "18:30" }],
      })
    );
    await press();
    expect(JSON.stringify(merged.mock.calls)).toContain("boarding-sheet");
    for (const route of routes)
      expect(JSON.stringify(merged.mock.calls)).toContain(route);
  });
});

it.each([
  ["club", "Sporcu", "role_athlete"],
  ["gym", "Üye", "role_member"],
] as const)(
  "gives a new card of a %s the role its people are called by: %s",
  (kind, _word, role) => {
    const world = createTestWorld({ program: SPORT });
    world.call("core.setup.apply", { kind });
    const id = adding(world)("party.contact", { name: "Ada" });
    const card = world.call("party.contact:get", id) as object;
    expect(
      Object.entries(card).flatMap(([field, value]) =>
        field.startsWith("role_") && value === true ? [field] : []
      )
    ).toEqual([role]);
  }
);

it("lists only the chosen branch's people, whichever of their teams it is", async () => {
  const world = createTestWorld({ program: SPORT });
  const add = adding(world);
  const [swim, ball] = ["Yüzme", "Basketbol"].map((name) =>
    add("staff.skill", { name })
  );
  const group = (name: string, skill: string | undefined): string =>
    add("program.group", { name, skill, status: "open" });
  const [pool, court] = [group("Mavi", swim), group("Kartal", ball)];
  const people = ["Ada", "Can", "Ece"].map((name) =>
    add("party.contact", { name, role_athlete: true })
  );
  const join = (contact: string | undefined, to: string, on: string): void => {
    world.call("program.member.move", { contact, to, on });
  };
  // Ada plays in both; the pool is not the team she joined last.
  join(people[0], pool, "2026-01-01");
  join(people[0], court, "2026-02-01");
  join(people[1], court, "2026-01-01");
  const bench = await open(() => <PeoplePage />, SPORT, "club", world);
  const names = (): readonly string[] =>
    screen
      .getAllByRole("row")
      .slice(1)
      .map((row) => /Ada|Can|Ece/u.exec(row.textContent ?? "")?.[0] ?? "");
  expect(names()).toEqual(["Ada", "Can", "Ece"]);
  expect(await optionsOf(/Branş/)).toEqual([
    "Bütün branşlar",
    "Basketbol",
    "Yüzme",
  ]);
  await pick(/Branş/, "Yüzme");
  await bench.idle();
  expect(names()).toEqual(["Ada"]);
  expect(screen.getByRole("tab", { selected: true }).textContent).toBe(
    "Aktif1"
  );
});

describe("a flat", () => {
  const estate = () => {
    const world = createTestWorld({ program: SITE });
    const add = adding(world);
    const [a, b] = ["A", "B"].map((name) =>
      add("units.unit", { name, kind: "block" })
    );
    const [flat] = [a, b].map((parent) =>
      add("units.unit", { name: "1", kind: "apartment", parent })
    );
    const hold = (role: "owner" | "tenant", name: string): string =>
      world
        .call<readonly { role: string; account: string }[]>(
          "units.owner.change",
          {
            unit: flat,
            role,
            contact: add("party.contact", { name, [`role_${role}`]: true }),
            on: "2020-01-01",
          }
        )
        .find((each) => each.role === role)?.account as string;
    return { world, flat: flat as string, hold };
  };

  it("is found by its block", async () => {
    const { world } = estate();
    const bench = await open(() => <UnitsPage />, SITE, null, world);
    const rows = (): number => screen.getAllByRole("row").length - 1;
    expect(rows()).toBe(4);
    await pick(/Blok/, "A");
    await bench.idle();
    expect(rows()).toBe(1);
  });

  it("has its people and the account of each on its own page, and collects from who owes", async () => {
    const { flat, hold, world } = estate();
    hold("owner", "Ada Ak");
    const tenant = hold("tenant", "Can Su");
    world.call("party.openingDebt", {
      account: tenant,
      amount: 50_000,
      on: "2020-01-05",
    });
    const bench = await open(() => <UnitPage id={flat} />, SITE, null, world);
    const tabs = screen.getAllByRole("tab").map((tab) => tab.textContent);
    expect(tabs).toEqual(["Özet", "Sakinler", "Hesap", "Arızalar"]);
    expect(has("button", "Tahsil et")).toBe(true);
    fireEvent.click(screen.getByRole("tab", { name: "Sakinler" }));
    await bench.idle();
    const people = screen.getByRole("table", { name: "Malik ve kiracılar" });
    expect(within(people).getAllByRole("row")).toHaveLength(3);
  });

  it("shows the account of who owes first, and the other's when asked", async () => {
    const { flat, hold, world } = estate();
    hold("owner", "Ada Ak");
    world.call("party.openingDebt", {
      account: hold("tenant", "Can Su"),
      amount: 50_000,
      on: "2020-01-05",
    });
    const bench = await open(
      () => <UnitPage id={flat} tab="account" />,
      SITE,
      null,
      world
    );
    const owed = (): string => screen.getByTestId("unit-balance").textContent;
    expect(owed()).toMatch(/500,00\sTL borç/u);
    await pick(/Malik ya da kiracı/, /Ada Ak \(malik\)/);
    await bench.idle();
    expect(owed()).not.toMatch(/500,00/u);
  });

  it("says to add its people while nobody holds it", async () => {
    const { flat, world } = estate();
    await open(() => <UnitPage id={flat} tab="account" />, SITE, null, world);
    expect(
      screen.getByText(/malik ya da kiracı eklenince burada görünür/)
    ).toBeTruthy();
    // "Hesabı kapalı" was read as an account somebody closed.
    expect(screen.getByText("Borç yok")).toBeTruthy();
    expect(has("button", "Tahsil et")).toBe(false);
  });

  it("refuses its letter of no debt with what its holders owe", async () => {
    const { flat, hold, world } = estate();
    hold("owner", "Ada Ak");
    world.call("party.openingDebt", {
      account: hold("tenant", "Can Su"),
      amount: 50_000,
      on: "2020-01-05",
    });
    const bench = await open(() => <UnitPage id={flat} />, SITE, null, world);
    fireEvent.click(screen.getByRole("button", { name: "Diğer işlemler" }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Borcu yoktur yazısı" })
    );
    await bench.idle();
    expect(bench.asked("attachments.letter")).toEqual([
      { kind: "no-debt", record: flat },
    ]);
    expect(
      screen.getByText(/500,00 TL borç var \(kiracı Can Su: 500,00 TL\)/)
    ).toBeTruthy();
  });
});

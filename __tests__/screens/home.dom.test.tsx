import { todayIso } from "@handijitcom/app-kit";
import { MembershipProgram } from "@handijitcom/engine-membership-courses-and-dues/react";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import type { TestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { TodayPage } from "../../lib/react/pages/TodayPage";
import { UnitsDialog } from "../../lib/react/dialogs/enrollment";
import { EnrollmentsPage } from "../../lib/react/pages/EnrollmentsPage";
import { EnrollmentPage } from "../../lib/react/pages/EnrollmentPage";
import { PersonPage } from "../../lib/react/pages/PersonPage";
import { UnitPage } from "../../lib/react/pages/UnitPage";
import { closedBy, openBench, pick } from "../support/bench";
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

const LONG = { timeout: 10_000 };
/** What the programs' home pages begin with; each has its own and none of the others'. */
const ACTIONS = [
  "Yeni kayıt",
  "Yeni aidat tanımı",
  "Yeni üyelik",
  "Yeni sporcu",
  "Giriş ekranı",
  "Varış al",
  "Tahsil et",
] as const;

/** The boxes of the page: label and count by label. */
const boxes = (): Readonly<Record<string, string>> =>
  Object.fromEntries(
    within(screen.getByTestId("today"))
      .getAllByRole("button", { name: /Listeyi gör/ })
      .map(({ textContent }) =>
        /^(.*?)\s*(%?\d+|–)\s*Listeyi gör/u.exec(textContent)
      )
      .flatMap((found) =>
        found === null ? [] : [[found[1] as string, found[2] as string]]
      )
  );

const MEMBERS = ["Bitmek üzere", "Gecikmiş borç", "Belgesi eksik"];
const LESSONS = ["Kapanmamış yoklama", "Gecikmiş borç", "Belgesi eksik"];

it.each([
  [
    "a course",
    COURSES,
    "course",
    "Yeni kayıt",
    ["Aktif öğrenci", "Bugünkü ders", ...LESSONS],
  ],
  [
    "a crammer",
    COURSES,
    "crammer",
    "Yeni kayıt",
    ["Aktif öğrenci", "Bugünkü ders", ...LESSONS],
  ],
  [
    "a study centre",
    COURSES,
    "study",
    "Yeni kayıt",
    [
      "Aktif öğrenci",
      "Gelmeyen",
      "Geç kalan",
      "Bugünkü ders",
      "Kapanmamış yoklama",
      "Gecikmiş borç",
    ],
  ],
  [
    "a nursery",
    NURSERY,
    null,
    "Varış al",
    ["Şu an burada", "Gelmeyen", "Günlüğü eksik sınıf", "Gecikmiş borç"],
  ],
  [
    "a club",
    SPORT,
    "club",
    "Yeni sporcu",
    ["İçerideki sporcu", "Bugünkü antrenman", ...MEMBERS],
  ],
  [
    "a gym",
    SPORT,
    "gym",
    "Giriş ekranı",
    ["İçerideki üye", "Bugünkü ders", ...MEMBERS],
  ],
  [
    "a building",
    SITE,
    null,
    "Tahsil et",
    ["Bu ayın tahsilatı", "Gecikmiş borç", "Açık arıza", "Yaklaşan bakım"],
  ],
] as const)(
  "the home page of %s begins with its own work and counts its own boxes",
  async (_name, program, kind, own, counted) => {
    const world = createTestWorld({ program });
    if (kind !== null) world.call("core.setup.apply", { kind });
    const bench = await openBench(() => <TodayPage />, {}, [], {
      program,
      world,
    });
    await bench.idle();
    fireEvent.click(
      screen.getAllByRole("link", { name: "Tezgâh" })[0] as HTMLElement
    );
    await screen.findByTestId("today", {}, LONG);
    await bench.idle();
    expect(
      ACTIONS.filter(
        (name) => screen.queryAllByRole("button", { name }).length > 0
      )
    ).toEqual([own]);
    expect(Object.keys(boxes())).toEqual(counted);
  }
);

it("counts in a nursery those who came and those who did not, as their tabs do", async () => {
  const world = createTestWorld({ program: NURSERY });
  const [ada, can, ece] = ["Ada", "Can", "Ece"].map(
    (name) =>
      world.call<{ id: string }>("party.contact:save", {
        id: null,
        version: null,
        name,
        role_child: true,
      }).id
  );
  world.call("handover.arrive", { contact: ada, at: "00:01" });
  world.call("handover.arrive", { contact: can, at: "00:01" });
  world.call("handover.absent", { contact: ece });
  const bench = await openBench(() => <TodayPage />, {}, [], {
    program: NURSERY,
    world,
  });
  await bench.idle();
  expect(boxes()).toMatchObject({ "Şu an burada": "2", Gelmeyen: "1" });
  for (const [box, tab] of [
    ["Şu an burada", "Geldi2"],
    ["Gelmeyen", "Gelmedi1"],
  ] as const) {
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(`^${box}`) })
    );
    await bench.idle();
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe(tab);
    fireEvent.click(
      screen.getAllByRole("link", { name: "Tezgâh" })[0] as HTMLElement
    );
    await bench.idle();
  }
});

it("draws the sector's own box with what it counts, before the money's", async () => {
  const world = createTestWorld({ program: NURSERY });
  render(
    <MembershipProgram
      program={NURSERY}
      bridge={{
        invoke: async (name: string, given?: unknown): Promise<unknown> => {
          if (name === "program:seen") return ["first-run"];
          if (name !== "program:invoke") return undefined;
          const { channel, input } = given as {
            channel: string;
            input: unknown;
          };
          return world.answer(channel, input);
        },
      }}
      slots={{
        homeTiles: [
          {
            id: "own",
            label: "İlaç saati gelen",
            countOf: async (call) =>
              3 +
              (
                await call<{ total: number }>("party.contact:list", {
                  limit: 1,
                })
              ).total,
            route: { view: "logbook" },
          },
        ],
      }}
    />
  );
  onTestFinished(() => world.close());
  const own = await screen.findByRole(
    "button",
    { name: /^İlaç saati gelen ?3/ },
    LONG
  );
  expect(Object.keys(boxes()).slice(-2)).toEqual([
    "İlaç saati gelen",
    "Gecikmiş borç",
  ]);
  fireEvent.click(own);
  expect(await screen.findByTestId("logbook", {}, LONG)).toBeTruthy();
});

/** An estate of three flats: two owners, the third with a tenant, and the monthly dues. */
const openEstate = () => {
  const world = createTestWorld({ program: SITE });
  const add = (channel: string, values: object): string =>
    world.call<{ id: string }>(`${channel}:save`, {
      id: null,
      version: null,
      ...values,
    }).id;
  const [item] = world.call<{ rows: readonly { id: string }[] }>(
    "catalog.revenue-item:list",
    { limit: 1 }
  ).rows;
  const dues = add("catalog.service", {
    name: "Aylık aidat",
    kind: "dues",
    price: 100_000,
    revenue_item: item?.id,
    billing_period: "monthly",
    active: true,
  });
  const flat = (name: string, owner: string) => {
    const unit = add("units.unit", { name, kind: "apartment" });
    const person = add("party.contact", { name: owner, role_owner: true });
    world.call("units.owner.change", {
      unit,
      role: "owner",
      contact: person,
      on: "2020-01-01",
    });
    return { unit, person };
  };
  return {
    world,
    add,
    dues,
    item: item?.id,
    flats: [flat("1", "Ada Ak"), flat("2", "Ece Er"), flat("3", "Can Su")],
  };
};
const started = (world: TestWorld): readonly unknown[] =>
  world
    .call<{ rows: readonly Record<string, unknown>[] }>(
      "enrollment.enrollment:list",
      { limit: 50 }
    )
    .rows.map((row) => row["unit_name"])
    .toSorted();

describe("the home page of a building", () => {
  it("counts in each box what the tab it opens lists", async () => {
    const { add, flats, item, world } = openEstate();
    const [one] = flats;
    const today = todayIso();
    const [account] = world.call<readonly { id: string; kind: string }[]>(
      "party.accounts",
      { contact: one?.person }
    );
    world.call("party.openingDebt", {
      account: account?.id,
      amount: 5_000,
      on: "2020-01-05",
    });
    world.call("billing.charge", {
      account: account?.id,
      item,
      amount: 30_000,
      dueOn: today,
      description: "Aidat",
    });
    // All but a kuruş of the month's: rounded down it is not the whole.
    world.call("billing.collect", {
      account: account?.id,
      amount: 34_999,
      method: "cash",
    });
    const [kind] = world.call<{ rows: readonly { id: string }[] }>(
      "facility.kind:list",
      { limit: 1 }
    ).rows;
    for (const summary of ["Kapı", "Lamba"])
      add("facility.request", {
        unit: one?.unit,
        fault_kind: kind?.id,
        detail: summary,
      });
    const plan = (name: string, starts_on: string): string =>
      add("facility.plan", {
        name,
        unit: one?.unit,
        months: 12,
        starts_on,
        remind_days: 15,
        active: true,
      });
    plan("Asansör", "2020-01-01");
    plan("Hidrofor", today);
    const bench = await openBench(() => <TodayPage />, {}, [], {
      program: SITE,
      world,
    });
    await screen.findByTestId("today", {}, LONG);
    await bench.idle();
    expect(boxes()).toEqual({
      // No count of a list: a share of money, which opens where the debts are.
      "Bu ayın tahsilatı": "%99",
      "Gecikmiş borç": "0",
      "Açık arıza": "2",
      "Yaklaşan bakım": "1",
    });
    for (const [box, tab] of [
      ["Gecikmiş borç", "Gecikmiş0"],
      ["Açık arıza", "Açık2"],
      ["Yaklaşan bakım", "Yaklaşan bakım1"],
    ] as const) {
      fireEvent.click(
        screen.getByRole("button", { name: new RegExp(`^${box}`) })
      );
      await bench.idle();
      expect(screen.getByRole("tab", { selected: true }).textContent).toBe(tab);
      fireEvent.click(
        screen.getAllByRole("link", { name: "Tezgâh" })[0] as HTMLElement
      );
      await bench.idle();
    }
  });

  it("says no share where nothing was written this month", async () => {
    const { world } = openEstate();
    const bench = await openBench(() => <TodayPage />, {}, [], {
      program: SITE,
      world,
    });
    await bench.idle();
    expect(boxes()["Bu ayın tahsilatı"]).toBe("–");
  });
});

describe("dues of a flat", () => {
  it("start in the ticked flats alone; a search does not lose the ticks", async () => {
    const { flats, world } = openEstate();
    const bench = await openBench(
      () => <UnitsDialog onClose={() => undefined} onSaved={() => undefined} />,
      {},
      [],
      { program: SITE, world }
    );
    await pick(/Hizmet/, /^Aylık aidat/);
    await bench.idle();
    expect(closedBy("3 daireye başlat")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Hepsini seç" }));
    expect(closedBy("Aidatı başlat")).toBe("En az bir daire seçin.");
    fireEvent.click(screen.getByRole("checkbox", { name: "2 Ece Er seçili" }));
    fireEvent.click(screen.getByRole("button", { name: "1 daireye başlat" }));
    await bench.idle();
    expect(started(world)).toEqual(["2"]);
    expect(flats).toHaveLength(3);
  });

  it.each(["flat", "person"] as const)(
    "start from the page of a %s with its own flat ticked",
    async (from) => {
      const { flats, world } = openEstate();
      const second = flats[1] as { unit: string; person: string };
      const bench = await openBench(
        () =>
          from === "flat" ? (
            <UnitPage id={second.unit} />
          ) : (
            <PersonPage id={second.person} />
          ),
        {},
        [],
        { program: SITE, world }
      );
      await bench.idle();
      if (from === "flat") {
        fireEvent.click(screen.getByRole("button", { name: "Diğer işlemler" }));
        fireEvent.click(
          await screen.findByRole("menuitem", { name: "Aidat başlat" })
        );
      } else
        fireEvent.click(screen.getByRole("button", { name: "Aidat başlat" }));
      await pick(/Hizmet/, /^Aylık aidat/);
      await bench.idle();
      fireEvent.click(screen.getByRole("button", { name: "1 daireye başlat" }));
      await bench.idle();
      expect(started(world)).toEqual(["2"]);
    }
  );

  it("have no other way in: no screen of a building enrols a person", async () => {
    const { dues, flats, world } = openEstate();
    const { added } = world.call<{ added: readonly string[] }>(
      "enrollment.units.enroll",
      { service: dues, startsOn: "2026-01-01", units: [flats[0]?.unit] }
    );
    for (const page of [
      <EnrollmentsPage key="list" />,
      <EnrollmentPage key="one" id={added[0] as string} />,
      <PersonPage key="person" id={flats[0]?.person as string} />,
      <UnitPage key="unit" id={flats[0]?.unit as string} />,
      <TodayPage key="today" />,
    ]) {
      const bench = await openBench(() => page, {}, [], {
        program: SITE,
        world: Object.assign(Object.create(world) as TestWorld, {
          close: () => undefined,
        }),
      });
      await bench.idle();
      const more = screen.queryByRole("button", { name: "Diğer işlemler" });
      if (more !== null) fireEvent.click(more);
      await bench.idle();
      expect(
        screen.queryAllByText(/Yeni aidat tanımı|Kayıt formunu yazdır/)
      ).toEqual([]);
      cleanup();
    }
  });
});

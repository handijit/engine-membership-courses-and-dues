import {
  defineMembershipProgram,
  MENU_ITEMS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import type { TestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";

import { MeetingsPage } from "../../lib/react/pages/MeetingsPage";
import { button, LONG, openBench, optionsOf, pick } from "../support/bench";

vi.mock("@handijitcom/electron/renderer", () => ({
  syncTheme: () => () => undefined,
  updateClient: {},
}));
vi.mock("@handijitcom/electron/update-ui", () => ({
  UpdateGate: ({ children }: { children: unknown }) => children,
  UpdateBanner: () => null,
}));
vi.mock("@handijitcom/license", () => ({ readOnlyNoticeOf: () => null }));
vi.mock("@handijitcom/license/react", () => ({
  LicenseGate: ({ children }: { children: unknown }) => children,
  LicenseBanner: () => null,
  LicenseSettings: () => null,
  useLicense: () => ({ status: "active" }),
}));

const PROGRAM = defineMembershipProgram({
  id: "test",
  name: "Test",
  glyph: "program-frame",
  menu: MENU_ITEMS,
  assembly: "person",
});

type Asked = { readonly items: readonly object[] };

/** Moves the computer's clock to a morning. */
const goTo = (day: string): void => {
  vi.setSystemTime(Date.parse(`${day}T09:00:00Z`));
};
/** The board meets on a day and decides one thing. */
const decide = (world: TestWorld, day: string, text: string): void => {
  goTo(day);
  const member = world.call<{ id: string }>("party.contact:save", {
    name: `Üye ${day}`,
  });
  const meeting = world.call<{ id: string }>("board.meeting:save", {
    body: "board",
    date: day,
    time: "10:00",
    place: "Salon",
    agenda: [{ item: "Açılış" }],
  });
  world.call("board.member.add", { meeting: meeting.id, contact: member.id });
  const { rows: seats } = world.call<{ rows: { key: string }[] }>(
    "board.roll",
    {
      meeting: meeting.id,
    }
  );
  world.call("board.attendance", {
    meeting: meeting.id,
    marks: seats.map(({ key }) => ({ key, present: true })),
    isDone: true,
  });
  world.call("board.resolution.add", {
    meeting: meeting.id,
    text,
    votesFor: 1,
  });
};

/** Opens the page; what is printed is kept as the paper it makes. */
const openPage = async (world: TestWorld): Promise<readonly string[]> => {
  const papers: string[] = [];
  const bench = await openBench(
    () => <MeetingsPage />,
    {
      "outputs:render": ({ items }: Asked) => {
        papers.push(
          ...items.map(
            (item) => world.call<{ html: string }>("outputs.render", item).html
          )
        );
        return { document: null, error: "Yazıcı yok." };
      },
    },
    [],
    { program: PROGRAM, world }
  );
  await screen.findByTestId("meetings", {}, LONG);
  await bench.idle();
  return papers;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
});

it("prints last year's book of resolutions on 1 January", async () => {
  goTo("2025-03-01");
  const world = createTestWorld({ program: PROGRAM });
  decide(world, "2025-06-10", "Çatı onarılacak.");
  decide(world, "2026-12-20", "Bahçe düzenlenecek.");
  goTo("2027-01-01");
  const papers = await openPage(world);

  fireEvent.click(button("Yönetim kurulu kararlarını yazdır"));
  await screen.findByTestId("resolution-book-dialog", {}, LONG);
  expect(await optionsOf("Yıl")).toEqual(["2027", "2026", "2025"]);
  // The newest book with a resolution is the one picked at first.
  fireEvent.click(button("Yazdır"));
  await vi.waitFor(() => {
    expect(papers).toHaveLength(1);
  });
  expect(papers[0]).toContain("2026/1");
  expect(papers[0]).toContain("Bahçe düzenlenecek.");
  expect(papers[0]).not.toContain("Çatı onarılacak.");
  await vi.waitFor(() => {
    expect(screen.queryByTestId("resolution-book-dialog")).toBeNull();
  });

  fireEvent.click(button("Yönetim kurulu kararlarını yazdır"));
  await screen.findByTestId("resolution-book-dialog", {}, LONG);
  await pick("Yıl", "2025");
  fireEvent.click(button("Yazdır"));
  await vi.waitFor(() => {
    expect(papers).toHaveLength(2);
  });
  expect(papers[1]).toContain("Çatı onarılacak.");
});

it("prints the only year's book without a question", async () => {
  goTo("2026-03-01");
  const world = createTestWorld({ program: PROGRAM });
  decide(world, "2026-12-20", "Bahçe düzenlenecek.");
  const papers = await openPage(world);
  // An organ that has decided nothing has this year's book alone, too.
  button("Genel kurul kararlarını yazdır (2026)");
  fireEvent.click(button("Yönetim kurulu kararlarını yazdır (2026)"));
  await vi.waitFor(() => {
    expect(papers).toHaveLength(1);
  });
  expect(papers[0]).toContain("Bahçe düzenlenecek.");
  expect(screen.queryByTestId("resolution-book-dialog")).toBeNull();
});

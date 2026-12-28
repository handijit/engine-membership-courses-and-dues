import {
  defineMembershipProgram,
  MENU_ITEMS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { MembershipProgram } from "@handijitcom/engine-membership-courses-and-dues/react";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { toast } from "@handijitcom/ui";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { GatePage } from "../../lib/react/pages/GatePage";
import { LessonPage } from "../../lib/react/pages/LessonPage";
import { MetersPage } from "../../lib/react/pages/MetersPage";
import { openBench } from "../support/bench";
import { screens } from "../support/screens";

const license = vi.hoisted(() => ({ status: "active" }));
const WHY = "Yalnız okunur.";
/** What the day end's form says of the till. */
const FORM = "Kasada olması gereken";
vi.mock("@handijitcom/electron/renderer", () => ({
  syncTheme: () => () => undefined,
  updateClient: {},
}));
vi.mock("@handijitcom/electron/update-ui", () => ({
  UpdateGate: ({ children }: { children: ReactNode }) => children,
  UpdateBanner: () => null,
}));
vi.mock("@handijitcom/license", () => ({
  readOnlyNoticeOf: ({ status }: { status: string }) =>
    status === "expired" ? { message: WHY, tooltip: WHY } : null,
}));
vi.mock("@handijitcom/license/react", () => ({
  LicenseGate: ({ children }: { children: ReactNode }) => children,
  LicenseBanner: () => null,
  LicenseSettings: () => null,
  useLicense: () => license,
}));

/** The whole program over a real file, its help panel open. */
const openHelp = async (status: "active" | "expired"): Promise<void> => {
  license.status = status;
  const program = defineMembershipProgram({
    id: "test",
    name: "Test",
    glyph: "program-frame",
    menu: MENU_ITEMS,
  });
  const world = createTestWorld({ program });
  onTestFinished(() => {
    toast.clear();
    world.close();
  });
  // Main's own channels are quiet; an operation is answered by the file.
  const invoke = async (name: string, given?: unknown): Promise<unknown> => {
    if (name === "program:seen") return ["first-run"];
    if (name !== "program:invoke") return undefined;
    const { channel, input } = given as { channel: string; input: unknown };
    return world.answer(channel, input);
  };
  render(<MembershipProgram program={program} bridge={{ invoke }} />);
  await screen.findByTestId("today", {}, { timeout: 10_000 });
  fireEvent.click((await screen.findAllByText("Yardım"))[0] as HTMLElement);
};

/** "Bu ekrana git" of an article of the help panel. */
const goFrom = async (article: string): Promise<void> => {
  fireEvent.click(await screen.findByText(article));
  fireEvent.click(await screen.findByText("Bu ekrana git"));
};

describe("the help panel's way to a form", () => {
  it("is closed while the program is read-only, and says why", async () => {
    await openHelp("expired");
    await goFrom("Gün sonu yapmak");
    expect(await screen.findByText(WHY)).toBeTruthy();
    expect(screen.queryByText(FORM)).toBeNull();
    expect(screen.getByTestId("today")).toBeTruthy();
  });

  it("opens it while the program is written in", async () => {
    await openHelp("active");
    await goFrom("Gün sonu yapmak");
    expect(await screen.findByText(FORM)).toBeTruthy();
    expect(screen.queryByText(WHY)).toBeNull();
  });
});

// A button is greyed by app-kit itself; these three write as they are touched, with no button.
describe("what writes without a button", () => {
  it.each([
    ["expired", true],
    ["active", false],
  ])("is closed only while read-only: %s", async (status, isClosed) => {
    license.status = status;
    await openBench(
      () => (
        <>
          <GatePage />
          <LessonPage id="l" />
          <MetersPage />
        </>
      ),
      {
        "attendance.list": () => ({
          lesson: {
            id: "l",
            name: "Yüzme",
            startsAt: "2026-12-23T18:00",
            duration: 60,
            status: "planned",
            phase: "over",
            closedAt: null,
            group: null,
            series: null,
          },
          people: [{ contact: "c", name: "Ada Şahin", status: null }],
          inLine: [],
        }),
        "allocation.meter.sheet": () => [
          { unit: "u", name: "Daire 1", last: null },
        ],
      }
    );
    const card = await screen.findByLabelText("Kart, ad ya da telefon");
    expect(card.matches(":disabled")).toBe(isClosed);
    expect(screen.queryAllByText(WHY).length > 0).toBe(isClosed);
    await screen.findByText("Ada Şahin");
    const marks = screen.getAllByRole("radio");
    expect(marks.length).toBeGreaterThan(0);
    for (const mark of marks)
      expect(mark.matches(":disabled, [aria-disabled=true]")).toBe(isClosed);
    await screen.findByText("Daire 1");
    expect(
      screen
        .getByRole("grid", { name: "Sayaçlar" })
        .matches("[aria-readonly=true]")
    ).toBe(isClosed);
  });

  it("has no grid but the one that is closed", () => {
    const own = Object.entries(screens())
      .filter(([, source]) => /\bEditableGrid\b/u.test(source))
      .map(([path]) => path);
    expect(own).toEqual(["grid.tsx"]);
  });
});

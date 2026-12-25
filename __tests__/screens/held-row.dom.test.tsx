import {
  defineMembershipProgram,
  MENU_ITEMS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { MembershipProgram } from "@handijitcom/engine-membership-courses-and-dues/react";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { toast } from "@handijitcom/ui";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, onTestFinished, vi } from "vitest";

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

const works = () =>
  screen.findByRole("checkbox", { name: /Çalışıyor/ }, { timeout: 10_000 });

it("a row unticked in its cell stays to be ticked again, and is gone once its tab is left", async () => {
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
  world.call("staff.employee:save", {
    id: null,
    version: null,
    name: "Ela Demir",
    title: "Eğitmen",
    active: true,
  });
  const invoke = async (name: string, given?: unknown): Promise<unknown> => {
    if (name === "program:seen") return ["first-run"];
    if (name !== "program:invoke") return undefined;
    const { channel, input } = given as { channel: string; input: unknown };
    return world.answer(channel, input);
  };
  render(<MembershipProgram program={program} bridge={{ invoke }} />);
  await screen.findByTestId("today", {}, { timeout: 10_000 });
  fireEvent.click(
    screen.getAllByRole("link", { name: "Eğitmenler" })[0] as HTMLElement
  );
  const tab = (name: RegExp) => screen.findByRole("tab", { name });

  fireEvent.click(await works());
  await tab(/Çalışan.*0/);
  expect(await works()).toHaveProperty("checked", false);
  fireEvent.click(await works());
  await tab(/Çalışan.*1/);
  expect(await works()).toHaveProperty("checked", true);

  fireEvent.click(await works());
  await tab(/Çalışan.*0/);
  fireEvent.click(await tab(/Ayrılan/));
  await screen.findByText("Ela Demir");
  fireEvent.click(await tab(/Çalışan/));
  await waitFor(() => expect(screen.queryByText("Ela Demir")).toBeNull());
});

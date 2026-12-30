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

const NONE = "Bu ekranda yeni kayıt yok";
const press = (): void => {
  fireEvent.keyDown(document.body, { key: "n", ctrlKey: true });
};
const open = async (tab: RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("tab", { name: tab }));
};

/** The program on its first screen, the offer of a tour put off. */
const start = async (): Promise<void> => {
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
  const invoke = async (name: string, given?: unknown): Promise<unknown> => {
    if (/^program:(mark-)?seen$/u.test(name)) return ["first-run"];
    if (name !== "program:invoke") return undefined;
    const { channel, input } = given as { channel: string; input: unknown };
    return world.answer(channel, input);
  };
  render(<MembershipProgram program={program} bridge={{ invoke }} />);
  await screen.findByTestId("today", {}, { timeout: 10_000 });
  // The first start's offer of a tour is a window: the key waits behind it.
  fireEvent.click(await screen.findByRole("button", { name: "Sonra" }));
};
const goTo = (name: string): void => {
  fireEvent.click(screen.getAllByRole("link", { name })[0] as HTMLElement);
};

it("Ctrl+N presses a button that opens a record under another name than Yeni, and no other", async () => {
  await start();
  goTo("Kasa ve giderler");

  // Gün sonu closes a till's day: a button, but not a record.
  await open(/Gün sonları/);
  await screen.findByRole("button", { name: "Gün sonu yap" });
  press();
  expect(await screen.findByText(NONE)).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();

  await open(/^Giderler/);
  await screen.findByRole("button", { name: "Gider ekle" });
  press();
  expect(await screen.findByRole("dialog")).toBeTruthy();
  // Closed, the same key opens it again: nothing of the first time is left on the page.
  fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  press();
  expect(await screen.findByRole("dialog")).toBeTruthy();
});

it("a new expense and a new contract start today, by the clock of Turkey", async () => {
  // Half past one in the night in Istanbul, the day before in UTC.
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-25T22:30Z") });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  await start();
  for (const [page, button, label] of [
    ["Kasa ve giderler", "Gider ekle", /^Tarih/],
    ["Sponsorlar", "Yeni sözleşme", /^Başlangıç/],
  ] as const) {
    goTo(page);
    fireEvent.click(
      (await screen.findAllByRole("button", { name: button }))[0] as HTMLElement
    );
    const field = await screen.findByLabelText<HTMLInputElement>(label);
    expect(field.value).toBe("2026-12-26");
    fireEvent.change(field, { target: { value: "2026-12-20" } });
    expect(field.value).toBe("2026-12-20");
    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
  }
});

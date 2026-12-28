// @vitest-environment jsdom
// A list opens on the first of its tabs: what is chosen is where the eye begins.
import { fireEvent, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { BankPage } from "../../lib/react/pages/BankPage";
import { InvoicesPage } from "../../lib/react/pages/InvoicePages";
import { openBench } from "../support/bench";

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

/** The first tab of the page and the one that is open; null on a page without tabs. */
const tabs = (): readonly [string, string] | null => {
  const [strip] = within(screen.getByRole("main")).queryAllByRole("tablist");
  if (strip === undefined) return null;
  const all = within(strip).getAllByRole("tab");
  const nameOf = (tab: HTMLElement | undefined): string =>
    tab?.textContent ?? "";
  return [
    nameOf(all[0]),
    nameOf(all.find((tab) => tab.ariaSelected === "true")),
  ];
};

it(
  "opens every page of the menu on its first tab",
  { timeout: 120_000 },
  async () => {
    const bench = await openBench(() => null);
    await bench.idle();
    const menu = [
      ...new Set(
        within(screen.getAllByRole("navigation")[0] as HTMLElement)
          .getAllByRole("link")
          .map(({ textContent }) => textContent ?? "")
      ),
    ];
    const opened: string[] = [];
    const wrong: string[] = [];
    for (const name of menu) {
      fireEvent.click(screen.getAllByRole("link", { name })[0] as HTMLElement);
      await bench.idle();
      const found = tabs();
      if (found === null) continue;
      opened.push(name);
      if (found[0] !== found[1]) wrong.push(`${name}: ${found.join(" / ")}`);
    }
    expect(wrong).toEqual([]);
    expect(opened.length).toBeGreaterThan(15);
  }
);

it.each([
  ["invoices", InvoicesPage],
  ["the bank's lines", BankPage],
])("opens %s on the first tab", async (_name, Page) => {
  const bench = await openBench(() => <Page />);
  await bench.idle();
  const found = tabs();
  expect(found?.[0]).toBe(found?.[1]);
  expect(found).not.toBeNull();
});

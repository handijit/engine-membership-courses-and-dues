// @vitest-environment jsdom
// A long name or description leaves the amounts of a till's row in sight.
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { BankPage } from "../../lib/react/pages/BankPage";
import { CashPage } from "../../lib/react/pages/CashPage";
import { openBench } from "../support/bench";
import { COURSES } from "../support/programs";

// The frame around a program's screens: its updates and licence are other packages' screens.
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

const NAME = "Küçükosmanoğulları Yedek Parça Sanayi ve Ticaret Limited Şirketi";
const WORDS = "Dükkânın ocak ayı kirası ile geçen yıldan kalan elektrik borcu";
/** Seven digits before the comma. */
const AMOUNT = 123_456_789;

/** The long words of a row give way to its amounts: they take a second line, in this many columns. */
const givesWay = async (words: string, columns: number): Promise<void> => {
  const [found] = await screen.findAllByText((_, element) =>
    element?.tagName === "TR" ? element.textContent.includes(words) : false
  );
  const cells = [...(found as HTMLTableRowElement).cells];
  const last = cells.findLastIndex(({ className }) =>
    className.includes("cell--money")
  );
  const long = cells
    .slice(0, last)
    .filter(({ textContent }) => textContent.length > 40);
  expect(long).toHaveLength(columns);
  for (const { className } of long)
    expect(className).toContain("cell--wrapped");
  expect(found?.textContent).toContain("1.234.567,89");
};

it("Giriş ve çıkışlar: what is put in a till by hand", async () => {
  const world = createTestWorld({ program: COURSES });
  world.call("core.setup.apply", { kind: "course" });
  const till = world.call<{ id: string }>("treasury.account:save", {
    id: null,
    version: null,
    name: "Kasa",
    kind: "cash",
  });
  world.call("treasury.move", {
    account: till.id,
    isIn: true,
    amount: AMOUNT,
    date: "2026-12-01",
    description: WORDS,
  });
  await openBench(() => <CashPage tab="moves" />, {}, [], {
    program: COURSES,
    world,
  });
  await givesWay(WORDS, 1);
});

it("Banka ekstresi: who sent it and what for", async () => {
  await openBench(() => <BankPage />, {
    "treasury.statement.lines": () => ({
      rows: [
        {
          id: "line",
          date: "2026-12-01",
          description: WORDS,
          sender: NAME,
          amount: AMOUNT,
          remaining: AMOUNT,
          suggested: null,
          status: "waiting",
        },
      ],
      total: 1,
    }),
  });
  await givesWay(WORDS, 2);
});

it("Giderler: whom it was paid to and what for", async () => {
  await openBench(() => <CashPage tab="expenses" />, {
    "treasury.expense:list": () => ({
      rows: [
        {
          id: "expense",
          version: 1,
          date: "2026-12-01",
          category_name: "Kira",
          party_name: NAME,
          description: WORDS,
          amount: AMOUNT,
          account_name: "Kasa",
        },
      ],
      total: 1,
    }),
  });
  await givesWay(WORDS, 2);
});

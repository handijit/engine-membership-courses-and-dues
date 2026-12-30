import { screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { AccountPanel } from "../../lib/react/account";
import { LessonPage } from "../../lib/react/pages/LessonPage";
import { button, openBench } from "../support/bench";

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

const nothing = (): void => undefined;

it("opens an account's statement with every day, a payment of three years ago among them", async () => {
  const bench = await openBench(
    () => <AccountPanel account="a" onInvoice={nothing} onChanged={nothing} />,
    {
      "party.account.state": () => ({ debts: [] }),
      "party.account.statement": () => ({
        opening: 0,
        rows: [
          {
            id: "m",
            date: "2023-05-01",
            type: "Borç",
            no: "",
            about: null,
            description: "Mayıs 2023 aidatı",
            debit: 100,
            credit: 0,
            balance: 100,
            payment: null,
          },
        ],
      }),
    }
  );
  expect(await screen.findByText("Mayıs 2023 aidatı")).toBeTruthy();
  expect(bench.asked("party.account.statement")).toEqual([{ account: "a" }]);
});

it("puts a cancelled lesson back, asking first where its hours were given away", async () => {
  let isTaken = true;
  const bench = await openBench(() => <LessonPage id="l" />, {
    "attendance.list": () => ({
      lesson: {
        id: "l",
        name: "Yüzme",
        startsAt: "2026-12-23T18:00",
        duration: 60,
        status: "cancelled",
        phase: "ahead",
        closedAt: null,
        group: null,
        series: null,
      },
      people: [],
      inLine: [],
    }),
    "schedule.session.reopen": () => {
      if (!isTaken) return null;
      isTaken = false;
      return { ok: false, code: "CONFLICT", message: "Derslik 1 dolu." };
    },
  });
  (await screen.findByRole("button", { name: "İptali geri al" })).click();
  expect(await screen.findByText("Derslik 1 dolu.")).toBeTruthy();
  button("Yine de geri al").click();
  expect(await screen.findByText(/yeniden takvimde/u)).toBeTruthy();
  expect(bench.asked("schedule.session.reopen")).toEqual([
    { session: "l", isSure: false },
    { session: "l", isSure: true },
  ]);
});

it.each([
  ["while somebody is unmarked", null, true],
  ["never once everybody is", "attended", false],
])(
  "says above a lesson's list that only the absent are marked, %s",
  async (_when, status, isSaid) => {
    await openBench(() => <LessonPage id="l" />, {
      "attendance.list": () => ({
        lesson: {
          id: "l",
          name: "Yüzme",
          startsAt: "2026-12-23T18:00",
          duration: 60,
          status: "planned",
          phase: "running",
          closedAt: null,
          group: null,
          series: null,
        },
        people: [
          {
            contact: "c",
            name: "Ada Şahin",
            status,
            remaining: null,
            owed: 0,
          },
        ],
        inLine: [],
      }),
    });
    const table = await screen.findByRole("table");
    const said = screen.queryByText(/^Yalnız gelmeyenleri işaretleyin/u);
    expect(said !== null).toBe(isSaid);
    if (said !== null)
      expect(
        said.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
  }
);

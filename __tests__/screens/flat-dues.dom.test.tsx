import { MembershipProgram } from "@handijitcom/engine-membership-courses-and-dues/react";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import type { TestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { toast } from "@handijitcom/ui";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, onTestFinished, vi } from "vitest";

import { pick } from "../support/bench";
import { SITE } from "../support/programs";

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

type Saved = { readonly id: string };
const LONG = { timeout: 10_000 };

const open = async (world: TestWorld): Promise<void> => {
  const invoke = async (name: string, given?: unknown): Promise<unknown> => {
    if (name === "program:seen") return ["first-run"];
    if (name !== "program:invoke") return undefined;
    const { channel, input } = given as { channel: string; input: unknown };
    return world.answer(channel, input);
  };
  render(<MembershipProgram program={SITE} bridge={{ invoke }} />);
  await screen.findByTestId("today", {}, LONG);
};
const go = (name: string): void => {
  fireEvent.click(screen.getAllByRole("link", { name })[0] as HTMLElement);
};

const cellOf = async (row: RegExp, at: number): Promise<HTMLElement> =>
  within(await screen.findByRole("row", { name: row }, LONG)).getAllByRole(
    "cell"
  )[at] as HTMLElement;

it("starts the dues with a flat let off, and changes its discount in place", async () => {
  const world = createTestWorld({ program: SITE });
  onTestFinished(() => {
    toast.clear();
    world.close();
  });
  const add = (channel: string, values: object): string =>
    world.call<Saved>(`${channel}:save`, { id: null, version: null, ...values })
      .id;
  const item = world.call<{ rows: readonly { id: string }[] }>(
    "catalog.revenue-item:list",
    { limit: 1 }
  ).rows[0]?.id;
  add("catalog.service", {
    name: "Aylık aidat",
    kind: "dues",
    price: 120_000,
    revenue_item: item,
    billing_period: "monthly",
    active: true,
  });
  const unit = add("units.unit", { name: "7", kind: "apartment" });
  const owner = add("party.contact", { name: "Ada Ak", role_owner: true });
  world.call("units.owner.change", {
    unit,
    role: "owner",
    contact: owner,
    on: "2020-01-01",
  });
  await open(world);
  const type = async (cell: HTMLElement, typed: string): Promise<void> => {
    fireEvent.click(cell);
    const input = await within(cell).findByRole("textbox");
    fireEvent.change(input, { target: { value: typed } });
    fireEvent.keyDown(input, { key: "Enter" });
  };
  go("Aidat tanımları");
  fireEvent.click(
    (
      await screen.findAllByRole(
        "button",
        { name: "Dairelere aidat başlat" },
        LONG
      )
    )[0] as HTMLElement
  );
  const form = await screen.findByTestId("units-dues-dialog");
  fireEvent.click(within(form).getAllByRole("combobox")[0] as HTMLElement);
  fireEvent.click(await screen.findByRole("option", { name: /^Aylık aidat/ }));
  await type(await cellOf(/Ada Ak/, 3), "100");
  await waitFor(() => expect(within(form).getByText("Muaf")).toBeTruthy());
  fireEvent.click(
    within(form).getByRole("button", { name: "1 daireye başlat" })
  );
  await waitFor(() =>
    expect(screen.queryByTestId("units-dues-dialog")).toBeNull()
  );

  fireEvent.click(await cellOf(/Ada Ak/, 0));
  await screen.findByTestId("enrollment", {}, LONG);
  expect(await screen.findByText("Muaf")).toBeTruthy();
  await type(await cellOf(/Muaf/, 1), "25");
  expect(await screen.findByText("%25")).toBeTruthy();
  expect(screen.getAllByText(/900,00/).length).toBeGreaterThan(0);
});

it("opens an account with every day of it, and carries over what is before the days chosen", async () => {
  const world = createTestWorld({ program: SITE });
  onTestFinished(() => world.close());
  const { id } = world.call<Saved>("party.contact:save", {
    id: null,
    version: null,
    name: "Ece Er",
    role_owner: true,
  });
  const [account] = world.call<readonly Saved[]>("party.accounts", {
    contact: id,
  });
  world.call("party.openingDebt", {
    account: account?.id,
    amount: 98_700,
    on: "2020-01-05",
  });
  await open(world);
  go("Sakinler");
  fireEvent.click(await screen.findByRole("tab", { name: /^Tümü/ }, LONG));
  fireEvent.click(await cellOf(/Ece Er/, 0));
  fireEvent.click(await screen.findByRole("tab", { name: "Hesap" }, LONG));
  // Years old, and on the list as it opens.
  const old = await screen.findAllByRole("row", { name: /05\.01\.2020/ }, LONG);
  expect(old.at(-1)?.textContent).toContain("987,00");
  expect(screen.queryByRole("row", { name: /devreden/iu })).toBeNull();
  await pick("Dönem", "Tarih seç");
  fireEvent.change(screen.getByLabelText("Başlangıç"), {
    target: { value: "2021-01-01" },
  });
  const row = await screen.findByRole(
    "row",
    { name: /Önceki dönemden devreden/ },
    LONG
  );
  expect(row.textContent).toContain("987,00");
});

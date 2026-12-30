// @vitest-environment jsdom
// A debt written by hand is opened from the statement, however often it was put right, and the
// message of an earlier change never takes back a later one.
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import type { TestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { AccountPanel, useAccountActions } from "../../lib/react/account";
import { button, LONG, openBench, pick } from "../support/bench";
import { COURSES } from "../support/programs";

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

/** The account's tab with "Borç yaz" beside it. */
const Tab = ({ account }: { readonly account: string }) => {
  const [round, setRound] = useState(0);
  const { actions, dialog } = useAccountActions(
    { id: account, name: "Ada", isFlat: false, balance: 0 },
    () => setRound((each) => each + 1)
  );
  return (
    <>
      <button
        type="button"
        onClick={() =>
          void actions.find(({ id }) => id === "charge")?.onSelect()
        }
      >
        Borç yaz
      </button>
      <AccountPanel
        key={round}
        account={account}
        onInvoice={nothing}
        onChanged={nothing}
      />
      {dialog}
    </>
  );
};

type Opened = {
  readonly world: TestWorld;
  readonly balance: () => number;
  readonly idle: () => Promise<void>;
};
const open = async (): Promise<Opened> => {
  const world = createTestWorld({ program: COURSES });
  world.call("core.setup.apply", { kind: "course" });
  const { id: contact } = world.call<{ id: string }>("party.contact:save", {
    id: null,
    version: null,
    name: "Ada",
    role_student: true,
  });
  const account = world.call<readonly { id: string }[]>("party.accounts", {
    contact,
  })[0]?.id as string;
  const { idle } = await openBench(() => <Tab account={account} />, {}, [], {
    program: COURSES,
    world,
  });
  return {
    world,
    idle,
    balance: () =>
      world.call<{ balance: number }>("party.account.state", { account })
        .balance,
  };
};
const undoes = (): HTMLElement[] =>
  screen.queryAllByRole("button", { name: "Geri al" });
const writeBook = async ({ balance }: Opened): Promise<void> => {
  fireEvent.click(
    await screen.findByRole("button", { name: "Borç yaz" }, LONG)
  );
  const form = await screen.findByTestId("charge-dialog", {}, LONG);
  await pick(/kalemi/u, "Kayıt ücreti");
  fireEvent.change(within(form).getByLabelText(/^Tutar/u), {
    target: { value: "70" },
  });
  fireEvent.click(button("Borcu yaz", form));
  await waitFor(() => expect(balance()).toBe(7_000), LONG);
  await screen.findByText("Borç yazıldı.", {}, LONG);
};
/** Opens the debt by the statement's row at that place, the newest first. */
const openRow = async (at = 0): Promise<HTMLElement> => {
  fireEvent.click(
    (await screen.findAllByRole("button", { name: "Aç" }, LONG))[
      at
    ] as HTMLElement
  );
  return screen.findByTestId("debt-dialog", {}, LONG);
};

it("puts a debt right from its row again and again, and takes back the last change alone", async () => {
  const opened = await open();
  await writeBook(opened);
  for (const [typed, amount] of [
    ["60", 6_000],
    ["50", 5_000],
  ] as const) {
    const form = await openRow();
    fireEvent.change(within(form).getByLabelText(/^Tutar/u), {
      target: { value: typed },
    });
    fireEvent.click(button("Kaydet", form));
    await waitFor(() => expect(opened.balance()).toBe(amount), LONG);
    await screen.findByText(`Borç ${typed},00 TL oldu.`, {}, LONG);
    // The message of the change before it is gone.
    await waitFor(() => expect(undoes()).toHaveLength(1), LONG);
  }
  expect(screen.queryByText("Borç yazıldı.")).toBeNull();
  fireEvent.click(undoes()[0] as HTMLElement);
  await waitFor(() => expect(opened.balance()).toBe(6_000), LONG);
});

it("brings back a deleted debt, which no row opens meanwhile", async () => {
  const opened = await open();
  await writeBook(opened);
  const form = await openRow();
  fireEvent.click(within(form).getByLabelText(/Yanlış yazılmış/u));
  fireEvent.click(button("Devam", form));
  fireEvent.click(
    button("Geri al", await screen.findByTestId("reason-dialog", {}, LONG))
  );
  await waitFor(() => expect(opened.balance()).toBe(0), LONG);
  await screen.findByText("Borç geri alındı.", {}, LONG);
  await opened.idle();
  expect(screen.queryByRole("button", { name: "Aç" })).toBeNull();
  expect(undoes()).toHaveLength(1);
  fireEvent.click(undoes()[0] as HTMLElement);
  await waitFor(() => expect(opened.balance()).toBe(7_000), LONG);
});

it("says a debt changed since then stays as it is", async () => {
  const opened = await open();
  await writeBook(opened);
  const { world } = opened;
  // Changed where this page does not see it.
  const [account] = world.call<{ rows: readonly { id: string }[] }>(
    "party.account:list",
    { limit: 1, filters: { debtor: true } }
  ).rows;
  const [debt] = world.call<{ debts: readonly { accrual: string }[] }>(
    "party.account.state",
    { account: account?.id }
  ).debts;
  world.call("billing.charge.change", {
    accrual: debt?.accrual,
    amount: 9_000,
  });
  fireEvent.click(undoes()[0] as HTMLElement);
  await screen.findByText(/sonradan değişti; geri alınmadı/u, {}, LONG);
  expect(opened.balance()).toBe(9_000);
});

it("only takes back a debt that is paid", async () => {
  const opened = await open();
  await writeBook(opened);
  const { world } = opened;
  const [account] = world.call<{ rows: readonly { id: string }[] }>(
    "party.account:list",
    { limit: 1, filters: { debtor: true } }
  ).rows;
  world.call("billing.collect", {
    account: account?.id,
    amount: 7_000,
    method: "cash",
  });
  const form = await openRow();
  expect(within(form).queryByLabelText(/Son ödeme/u)).toBeNull();
  within(form).getByText(/70,00 TL, ödendi/u);
  fireEvent.click(button("Borcu geri al", form));
  fireEvent.click(
    button("Geri al", await screen.findByTestId("reason-dialog", {}, LONG))
  );
  await waitFor(() => expect(opened.balance()).toBe(-7_000), LONG);
});

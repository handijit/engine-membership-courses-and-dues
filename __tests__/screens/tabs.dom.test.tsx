import {
  defineMembershipProgram,
  MENU_ITEMS,
} from "@handijitcom/engine-membership-courses-and-dues";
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

import { LONG, settle } from "../support/bench";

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

const program = defineMembershipProgram({
  id: "test",
  name: "Test",
  glyph: "program-frame",
  menu: MENU_ITEMS,
  bar: ["active", "receivable", "cash"],
});

/** The list of people, as the menu and its tab say it. */
const PEOPLE = "Üyeler";

/** The whole program on a file of two people, at its list of people. */
const openPeople = async (): Promise<TestWorld> => {
  const world = createTestWorld({ program });
  onTestFinished(() => {
    toast.clear();
    world.close();
  });
  for (const name of ["Ada Şahin", "Can Su"])
    world.call("party.contact:save", {
      id: null,
      version: null,
      name,
      // One number for both: either may be the other's second card.
      phone: "05321112233",
      role_member: true,
    });
  const invoke = async (name: string, given?: unknown): Promise<unknown> => {
    if (name === "program:seen") return ["first-run", "tour-offer"];
    if (name !== "program:invoke") return undefined;
    const { channel, input } = given as { channel: string; input: unknown };
    return world.answer(channel, input);
  };
  render(<MembershipProgram program={program} bridge={{ invoke }} />);
  await screen.findByTestId("today", {}, LONG);
  fireEvent.click(
    screen.getAllByRole("link", {
      name: PEOPLE,
    })[0] as HTMLElement
  );
  await screen.findByText("Ada Şahin", {}, LONG);
  return world;
};
const strip = (): HTMLElement =>
  screen.getByRole("navigation", { name: "Açık sekmeler" });
const tabs = (): readonly (string | null)[] =>
  within(strip())
    .getAllByRole("button")
    .filter((each) => !each.hasAttribute("aria-label"))
    .map(({ textContent }) => textContent);
const show = (name: string): void => {
  fireEvent.click(within(strip()).getByRole("button", { name }));
};

it("keeps a list's search in its tab while a record of it is looked at", async () => {
  await openPeople();
  const search = (): HTMLInputElement =>
    screen.getByPlaceholderText<HTMLInputElement>("Ad ya da telefon");
  fireEvent.change(search(), { target: { value: "Ada" } });
  await waitFor(() => expect(screen.queryByText("Can Su")).toBeNull(), LONG);
  fireEvent.click(screen.getByText("Ada Şahin"));
  await waitFor(() => expect(tabs()).toContain("Ada Şahin"), LONG);
  show(PEOPLE);
  await settle();
  expect(search().value).toBe("Ada");
  expect(screen.queryByText("Can Su")).toBeNull();
  // The same person is one tab however often they are opened.
  fireEvent.click(screen.getAllByText("Ada Şahin").at(-1) as HTMLElement);
  await settle();
  expect(tabs().filter((name) => name === "Ada Şahin")).toHaveLength(1);
});

it("leaves no tab of a record that is deleted, and opens it again when that is taken back", async () => {
  await openPeople();
  fireEvent.click(screen.getByText("Ada Şahin"));
  await screen.findByTestId("person", {}, LONG);
  fireEvent.click(
    await screen.findByRole("button", { name: "Diğer işlemler" }, LONG)
  );
  fireEvent.click(await screen.findByRole("menuitem", { name: / sil$/u }));
  fireEvent.click(
    await within(await screen.findByRole("dialog")).findByRole("button", {
      name: /sil/iu,
    })
  );
  await waitFor(() => expect(tabs()).not.toContain("Ada Şahin"), LONG);
  expect(tabs()).toContain(PEOPLE);
  fireEvent.click(await screen.findByRole("button", { name: "Geri al" }, LONG));
  await waitFor(
    () => expect(screen.getAllByText("Ada Şahin").length).toBeGreaterThan(0),
    LONG
  );
});

it("opens the list a figure under the page is of", async () => {
  await openPeople();
  const bar = screen.getByRole("contentinfo", { name: "Durum çubuğu" });
  fireEvent.click(await within(bar).findByRole("button", { name: /Alacak/u }));
  expect(
    await screen.findByRole("tab", { name: /^Borçlu/u, selected: true }, LONG)
  ).toBeTruthy();
});

it("keeps what is typed in an enrolment that came filled while another tab is looked at", async () => {
  await openPeople();
  fireEvent.click(screen.getByText("Ada Şahin"));
  await screen.findByTestId("person", {}, LONG);
  fireEvent.click(
    await screen.findByRole("button", { name: "Diğer işlemler" }, LONG)
  );
  fireEvent.click(
    await screen.findByRole("menuitem", { name: /^Yeni (kayıt|üyelik)$/u })
  );
  await screen.findByTestId("enroll", {}, LONG);
  // Whoever it was opened for is chosen already; the user writes another.
  const [another] = await screen.findAllByRole("radio", { name: /^Yeni/u });
  fireEvent.click(another as HTMLElement);
  const name = (): HTMLInputElement =>
    within(screen.getByTestId("enroll")).getAllByLabelText<HTMLInputElement>(
      /^Ad soyad/u
    )[0]!;
  fireEvent.change(name(), { target: { value: "Ece Güneş" } });
  show(PEOPLE);
  await settle();
  show(tabs().find((each) => each?.startsWith("Yeni ")) ?? "");
  await settle();
  expect(name().value).toBe("Ece Güneş");
});

it("closes the merge before it opens the card that may be the same person", async () => {
  await openPeople();
  fireEvent.click(screen.getByText("Ada Şahin"));
  await screen.findByTestId("person", {}, LONG);
  fireEvent.click(
    await screen.findByRole("button", { name: "Diğer işlemler" }, LONG)
  );
  fireEvent.click(await screen.findByRole("menuitem", { name: /birleştir$/u }));
  fireEvent.click(
    await within(await screen.findByTestId("merge-dialog")).findByRole(
      "button",
      { name: "Can Su" },
      LONG
    )
  );
  await waitFor(() => expect(tabs()).toContain("Can Su"), LONG);
  show("Ada Şahin");
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("closes a new person's window before it opens their page", async () => {
  await openPeople();
  fireEvent.click(
    screen.getAllByRole("button", { name: /^Yeni üye$/u })[0] as HTMLElement
  );
  const window = await screen.findByRole("dialog");
  fireEvent.change(within(window).getAllByLabelText(/^Ad/u)[0] as HTMLElement, {
    target: { value: "Ece Güneş" },
  });
  fireEvent.click(within(window).getByRole("button", { name: "Kaydet" }));
  await waitFor(() => expect(tabs()).toContain("Ece Güneş"), LONG);
  show(PEOPLE);
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
});

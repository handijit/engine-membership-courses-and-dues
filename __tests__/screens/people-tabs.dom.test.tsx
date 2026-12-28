import {
  defineMembershipProgram,
  MENU_ITEMS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { MembershipProgram } from "@handijitcom/engine-membership-courses-and-dues/react";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { toast } from "@handijitcom/ui";
import { fireEvent, render, screen, within } from "@testing-library/react";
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

/** A school of two students, one of them gone, their two parents, one gone, and a teacher. */
const openSchool = async (): Promise<void> => {
  const program = defineMembershipProgram({
    id: "test",
    name: "Test",
    glyph: "program-frame",
    // The day's flow and the door bring boxes of their own in place of these.
    menu: MENU_ITEMS.filter((item) => item !== "flow" && item !== "gate"),
    roles: ["student", "guardian"],
  });
  const world = createTestWorld({ program });
  onTestFinished(() => {
    toast.clear();
    world.close();
  });
  const add = (channel: string, values: object): unknown =>
    world.call(`${channel}:save`, { id: null, version: null, ...values });
  const parent = { role_student: false, role_guardian: true };
  add("attachments.kind", { label: "Kimlik", required: true });
  add("party.contact", { name: "Ada" });
  add("party.contact", { name: "Bora", status: "passive" });
  add("party.contact", { name: "Veli", ...parent });
  add("party.contact", { name: "Eski veli", ...parent, status: "passive" });
  add("staff.employee", { name: "Hoca", title: "Eğitmen" });
  const invoke = async (name: string, given?: unknown): Promise<unknown> => {
    if (/^program:(mark-)?seen$/u.test(name)) return ["first-run"];
    if (name !== "program:invoke") return undefined;
    const { channel, input } = given as { channel: string; input: unknown };
    return world.answer(channel, input);
  };
  render(<MembershipProgram program={program} bridge={{ invoke }} />);
  await screen.findByTestId("today", {}, { timeout: 10_000 });
  // The general tour is offered at the first start.
  fireEvent.click(await screen.findByRole("button", { name: "Sonra" }));
};
/** The box of Bugün that reads so: its name, its count and its way in. */
const box = (name: string, count: number): Promise<HTMLElement> =>
  screen.findByRole(
    "button",
    { name: new RegExp(`^${name} ?${String(count)} ?Listeyi gör`) },
    { timeout: 5_000 }
  );

it.each([
  ["Aktif", "Aktif üye"],
  ["Belgesi eksik", "Belgesi eksik"],
])("the box %s of Bugün counts what its tab lists", async (label, name) => {
  await openSchool();
  fireEvent.click(await box(name, 1));
  const people = await screen.findByTestId("people");
  const tab = await within(people).findByRole("tab", { selected: true });
  expect(tab.textContent).toBe(`${label}1`);
  const counts = within(people)
    .getAllByRole("tab")
    .map(({ textContent }) => textContent);
  expect(counts).toEqual(
    expect.arrayContaining(["Borçlu0", "Ayrılan1", "Tümü2"])
  );
});

it("a new card is one of the business's own unless its mark is taken away", async () => {
  await openSchool();
  fireEvent.click(await box("Aktif üye", 1));
  fireEvent.click(await screen.findByRole("button", { name: /^Yeni / }));
  const form = await screen.findByRole("dialog");
  const marks = within(form).getAllByRole<HTMLInputElement>("switch");
  expect(marks.map(({ checked }) => checked)).toEqual([true, false]);
});

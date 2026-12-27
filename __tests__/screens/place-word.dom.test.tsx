import {
  defineMembershipProgram,
  MENU_ITEMS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { ProgramFace } from "@handijitcom/engine-membership-courses-and-dues";
import { MembershipProgram } from "@handijitcom/engine-membership-courses-and-dues/react";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { toast } from "@handijitcom/ui";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, onTestFinished, vi } from "vitest";

import { FACES } from "../support/programs";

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

const LONG = { timeout: 10_000 };

/** The engine's whole menu in a program's words, with one group that has a place. */
const openWith = async ({ terms }: ProgramFace): Promise<void> => {
  const program = defineMembershipProgram({
    id: "test",
    name: "Test",
    glyph: "program-frame",
    menu: MENU_ITEMS,
    roles: ["student", "guardian"],
    terms,
  });
  const world = createTestWorld({ program });
  onTestFinished(() => {
    toast.clear();
    world.close();
  });
  const add = (channel: string, values: object): string =>
    (
      world.call(`${channel}:save`, { id: null, version: null, ...values }) as {
        id: string;
      }
    ).id;
  const room = add("units.unit", { name: "Mavi oda", kind: "classroom" });
  add("program.group", { name: "Papatyalar", room });
  const invoke = async (name: string, given?: unknown): Promise<unknown> => {
    if (/^program:(mark-)?seen$/u.test(name)) return ["first-run"];
    if (name !== "program:invoke") return undefined;
    const { channel, input } = given as { channel: string; input: unknown };
    return world.answer(channel, input);
  };
  render(<MembershipProgram program={program} bridge={{ invoke }} />);
  await screen.findByTestId("today", {}, LONG);
  // The general tour is offered at the first start.
  fireEvent.click(await screen.findByRole("button", { name: "Sonra" }));
};

const { nursery, course, club, gym, site } = FACES;
it.each(Object.entries({ nursery, course, club, gym, site }))(
  "a group's place is called as the menu calls it: %s",
  async (_id, face) => {
    await openWith(face);
    const [place, group, groups] = [
      face.term("unit"),
      face.term("group").toLocaleLowerCase("tr"),
      face.term("group.plural"),
    ];
    const menu = screen
      .getAllByRole("navigation")
      .find((each) => within(each).queryByText(groups) !== null) as HTMLElement;
    expect(within(menu).getByText(face.term("unit.plural"))).toBeTruthy();
    fireEvent.click(within(menu).getByText(groups));
    const list = await screen.findByTestId("groups", {}, LONG);
    expect(
      await within(list).findByRole("columnheader", { name: place }, LONG)
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: `Yeni ${group}` }));
    const form = await screen.findByRole("dialog", {}, LONG);
    expect(
      within(form).getByLabelText(new RegExp(`^${place}`, "u"))
    ).toBeTruthy();
    fireEvent.click(within(form).getByRole("button", { name: "Vazgeç" }));

    fireEvent.click(await within(list).findByText("Papatyalar"));
    const card = await screen.findByTestId("group", {}, LONG);
    fireEvent.click(await within(card).findByRole("tab", { name: "Bilgiler" }));
    const named = await within(card).findByText("Mavi oda", {}, LONG);
    expect(within(card).getByText(place)).toBeTruthy();
    expect(named).toBeTruthy();
  }
);

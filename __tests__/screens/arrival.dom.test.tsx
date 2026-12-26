import {
  defineMembershipProgram,
  MENU_ITEMS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { MembershipProgram } from "@handijitcom/engine-membership-courses-and-dues/react";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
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

it("Geldi says it is at work until the answer is here, and Geri al puts them back where they were", async () => {
  const program = defineMembershipProgram({
    id: "test",
    name: "Test",
    glyph: "program-frame",
    menu: MENU_ITEMS,
  });
  // A Tuesday: a class without a timetable is waited for.
  const world = createTestWorld({
    program,
    now: () => Date.parse("2026-12-22T09:05:00+03:00"),
  });
  onTestFinished(() => {
    toast.clear();
    world.close();
  });
  const save = (channel: string, values: Record<string, unknown>) =>
    world.call<{ id: string }>(`${channel}:save`, {
      id: null,
      version: null,
      ...values,
    });
  const ada = save("party.contact", { name: "Ada Şahin" });
  const group = save("program.group", {
    name: "Papatyalar",
    arrives_at: "09:00",
  });
  world.call("program.member.move", {
    contact: ada.id,
    from: null,
    to: group.id,
    on: "2026-12-01",
    reason: "Kayıt",
    isSure: true,
  });
  world.call("handover.absent", { contact: ada.id });
  let answer = (): void => undefined;
  const asked: string[] = [];
  const invoke = async (name: string, given?: unknown): Promise<unknown> => {
    if (name === "program:seen") return ["first-run"];
    if (name !== "program:invoke") return undefined;
    const { channel, input } = given as { channel: string; input: unknown };
    if (channel === "handover.arrive") {
      asked.push(channel);
      await new Promise<void>((done) => {
        answer = done;
      });
    }
    return world.answer(channel, input);
  };
  render(<MembershipProgram program={program} bridge={{ invoke }} />);
  await screen.findByTestId("today", {}, { timeout: 10_000 });
  fireEvent.click(
    screen.getAllByRole("link", { name: "Günün akışı" })[0] as HTMLElement
  );
  fireEvent.click(await screen.findByRole("tab", { name: /^Gelmedi/ }));
  const row = await screen.findByRole("row", { name: /Ada Şahin/ });
  const came = within(row).getByRole("button", { name: /Geldi/ });
  fireEvent.click(came);
  await waitFor(() => expect(came.getAttribute("aria-busy")).toBe("true"));
  fireEvent.click(came);
  expect(asked).toHaveLength(1);
  answer();
  await screen.findByText("Ada Şahin geldi.");
  await screen.findByRole("tab", { name: /^Gelmedi.*0/ });
  fireEvent.click(await screen.findByText("Geri al"));
  await screen.findByText("Geri alındı.");
  await screen.findByRole("tab", { name: /^Gelmedi.*1/ });
  await screen.findByRole("row", { name: /Ada Şahin/ });
});

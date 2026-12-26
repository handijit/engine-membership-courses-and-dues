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

it("a press on a day of Gün sonları prints it once, wherever in the row it is", async () => {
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
  const [till] = world.call<{
    tills: { summary: { session: { id: string } } }[];
  }>("treasury.session.read", {}).tills;
  world.call("treasury.session.close", {
    counts: [
      {
        sessionId: till?.summary.session.id,
        counted: 0,
        comparisons: [],
        note: null,
      },
    ],
  });
  let answer = (): void => undefined;
  const asked: string[] = [];
  const invoke = async (name: string, given?: unknown): Promise<unknown> => {
    if (name === "program:seen") return ["first-run"];
    if (name === "outputs:render") {
      asked.push(name);
      await new Promise<void>((done) => {
        answer = done;
      });
      return { document: null, error: "Belge hazırlanamadı." };
    }
    if (name !== "program:invoke") return undefined;
    const { channel, input } = given as { channel: string; input: unknown };
    return world.answer(channel, input);
  };
  render(<MembershipProgram program={program} bridge={{ invoke }} />);
  await screen.findByTestId("today", {}, { timeout: 10_000 });
  fireEvent.click(
    screen.getAllByRole("link", {
      name: "Kasa ve giderler",
    })[0] as HTMLElement
  );
  fireEvent.click(await screen.findByRole("tab", { name: /^Gün sonları/ }));
  const table = await screen.findByRole("table");
  const day = await within(table).findByText(/^\d\d\.\d\d\.\d{4}$/);
  // The day is no link: a link's press would not wait for the paper.
  expect(day.closest("button")).toBeNull();
  fireEvent.click(day);
  await waitFor(() => expect(asked).toHaveLength(1));
  fireEvent.click(day);
  fireEvent.click(day);
  expect(asked).toHaveLength(1);
  answer();
  await screen.findByText("Belge hazırlanamadı.");
  // Answered: the day can be asked for again.
  fireEvent.click(day);
  await waitFor(() => expect(asked).toHaveLength(2));
  answer();
});

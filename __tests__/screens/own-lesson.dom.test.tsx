// @vitest-environment jsdom
// One person's own lesson is written from the timetable without opening a group: once, or every week.
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import type { TestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { SchedulePage } from "../../lib/react/pages/SchedulePage";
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

type Lesson = {
  readonly group: string | null;
  readonly personName: string | null;
  readonly instructorName: string | null;
};

const open = async (): Promise<TestWorld> => {
  const world = createTestWorld({ program: COURSES });
  world.call("core.setup.apply", { kind: "course" });
  for (const [channel, values] of [
    ["party.contact", { name: "Elif Ak", role_student: true }],
    ["staff.employee", { name: "Ayşe Kaya", title: "Öğretmen" }],
  ] as const)
    world.call(`${channel}:save`, { id: null, version: null, ...values });
  await openBench(() => <SchedulePage />, {}, [], { program: COURSES, world });
  return world;
};
const written = (world: TestWorld): readonly Lesson[] => {
  const day = new Date();
  const until = new Date(day.getTime() + 60 * 86_400_000);
  const text = (each: Date): string => each.toLocaleDateString("sv-SE");
  return world.call("schedule.board", { from: text(day), to: text(until) });
};

it("asks whose it is, and writes the lesson of the one who is chosen", async () => {
  const world = await open();
  fireEvent.click(
    await screen.findByRole("button", { name: "Tek ders ekle" }, LONG)
  );
  const dialog = await screen.findByTestId("session-dialog", {}, LONG);
  fireEvent.click(within(dialog).getByText("Bir öğrenci (özel ders)"));
  fireEvent.click(button("Kaydet", dialog));
  await within(dialog).findByText("Öğrenci seçin.", {}, LONG);
  expect(written(world)).toEqual([]);
  await pick(/^Öğrenci/u, /Elif Ak/u);
  await pick(/^Eğitmen/u, /Ayşe Kaya/u);
  fireEvent.click(button("Kaydet", dialog));
  await waitFor(() => expect(written(world)).toHaveLength(1), LONG);
  expect(written(world)).toMatchObject([
    { group: null, personName: "Elif Ak", instructorName: "Ayşe Kaya" },
  ]);
});

it("writes it for every week with its teacher", async () => {
  const world = await open();
  fireEvent.click(
    await screen.findByRole("button", { name: "Seri oluştur" }, LONG)
  );
  const dialog = await screen.findByTestId("series-dialog", {}, LONG);
  fireEvent.click(within(dialog).getByText("Bir öğrenci (özel ders)"));
  await pick(/^Öğrenci/u, /Elif Ak/u);
  await pick(/^Eğitmen/u, /Ayşe Kaya/u);
  fireEvent.click(within(dialog).getByText("Çarşamba"));
  // What it would write is counted before it is written.
  await within(dialog).findByText(/^\d+ ders$/u, {}, LONG);
  fireEvent.click(button("Programa yaz", dialog));
  await waitFor(() => expect(written(world).length).toBeGreaterThan(4), LONG);
  expect(
    written(world).every(
      ({ group, personName, instructorName }) =>
        group === null &&
        personName === "Elif Ak" &&
        instructorName === "Ayşe Kaya"
    )
  ).toBe(true);
});

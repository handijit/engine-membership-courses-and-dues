// @vitest-environment jsdom
// A discount given after the enrolment is typed in its place, on the list and on the page alike, and
// what MEB does not let be taken off is asked first.
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import type { TestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { EnrollmentPage } from "../../lib/react/pages/EnrollmentPage";
import { EnrollmentsPage } from "../../lib/react/pages/EnrollmentsPage";
import { button, LONG, openBench } from "../support/bench";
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

/** An enrolment of 1.000,00 in four instalments. */
const enrolled = (
  values: object = {}
): { readonly world: TestWorld; readonly enrollment: string } => {
  const world = createTestWorld({ program: COURSES });
  world.call("core.setup.apply", { kind: "course" });
  const item = world.call<{ rows: readonly { id: string }[] }>(
    "catalog.revenue-item:list",
    { limit: 1 }
  ).rows[0]?.id;
  const service = world.call<{ id: string }>("catalog.service:save", {
    id: null,
    version: null,
    name: "Gitar",
    kind: "term_course",
    price: 100_000,
    revenue_item: item,
    billing_period: "installments",
    ...values,
  });
  const { enrollment } = world.call<{ enrollment: string }>(
    "enrollment.wizard.submit",
    {
      person: { name: "Elif Ak" },
      service: service.id,
      startsOn: "2026-12-01",
      installments: 4,
      firstDueOn: "2026-12-05",
      isSure: true,
    }
  );
  return { world, enrollment };
};
const rebateOf = (world: TestWorld, enrollment: string): unknown =>
  world
    .call<{ lines: readonly { takenOff: number }[] }>("enrollment.detail", {
      enrollment,
    })
    .lines.reduce((sum, { takenOff }) => sum + takenOff, 0);
/** The discount's own cell, found by its column's heading. */
const cell = async (): Promise<HTMLElement> => {
  const heading = await screen.findByRole(
    "columnheader",
    { name: /İskonto/u },
    LONG
  );
  const table = heading.closest("table") as HTMLElement;
  const at = within(table).getAllByRole("columnheader").indexOf(heading);
  const row = within(table).getAllByRole("row")[1] as HTMLElement;
  return within(row).getAllByRole("cell")[at] as HTMLElement;
};
const type = async (typed: string): Promise<void> => {
  const place = await cell();
  fireEvent.click(place);
  const input = await within(place).findByRole("textbox", {}, LONG);
  fireEvent.change(input, { target: { value: typed } });
  fireEvent.keyDown(input, { key: "Enter" });
};
const SCREENS = [
  ["list", () => <EnrollmentsPage />],
  ["page", (id: string) => <EnrollmentPage id={id} />],
] as const;

it.each(SCREENS)(
  "is typed on the %s, taken off what is left and taken back",
  async (_name, draw) => {
    const { world, enrollment } = enrolled();
    await openBench(() => draw(enrollment), {}, [], {
      program: COURSES,
      world,
    });
    await type("%10");
    await screen.findByText("İskonto kalan borçtan düşüldü.", {}, LONG);
    expect(rebateOf(world, enrollment)).toBe(10_000);
    await waitFor(
      async () => expect((await cell()).textContent).toContain("%10"),
      LONG
    );
    fireEvent.click(button("Geri al"));
    await waitFor(() => expect(rebateOf(world, enrollment)).toBe(0), LONG);
    await waitFor(
      async () => expect((await cell()).textContent).toBe("–"),
      LONG
    );
  }
);

it("is asked first past what MEB lets be taken off", async () => {
  const { world, enrollment } = enrolled({ refund_regime: "meb" });
  await openBench(() => <EnrollmentsPage />, {}, [], {
    program: COURSES,
    world,
  });
  await type("%60");
  const dialog = await screen.findByRole("dialog", {}, LONG);
  expect(rebateOf(world, enrollment)).toBe(0);
  fireEvent.click(button("Evet, iskontoyu uygula", dialog));
  await waitFor(() => expect(rebateOf(world, enrollment)).toBe(60_000), LONG);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), LONG);
});

// A date is typed part by part, and each part is a date of its own on the way: the last day goes
// with the whole first day, not with the farthest day passed.
import { act, fireEvent, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { AbsenceDialog } from "../../lib/react/dialogs/absence";
import { openBench, settle } from "../support/bench";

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
const box = (name: RegExp): HTMLInputElement =>
  screen.getByLabelText<HTMLInputElement>(name);
/** The days the field tells while one is typed over another. */
const typeDays = async (
  name: RegExp,
  days: readonly string[]
): Promise<void> => {
  act(() => box(name).focus());
  for (const value of days) fireEvent.change(box(name), { target: { value } });
  act(() => box(name).blur());
  await settle();
};

it("the last day of a leave is not the farthest day passed while its first is typed", async () => {
  await openBench(() => (
    <AbsenceDialog
      absence={{
        id: "away",
        staff: "someone",
        name: "Ali Deneme",
        from: "2027-01-02",
        to: "2027-01-03",
        start: null,
        end: null,
        note: null,
        lessons: 0,
      }}
      onClose={nothing}
      onSaved={nothing}
    />
  ));
  await screen.findByLabelText(/^İlk gün/u);
  await typeDays(/^İlk gün/u, [
    "2027-01-28",
    "2027-12-28",
    "0002-12-28",
    "0020-12-28",
    "0202-12-28",
    "2026-12-28",
  ]);
  expect([box(/^İlk gün/u).value, box(/^Son gün/u).value]).toEqual([
    "2026-12-28",
    "2027-01-03",
  ]);
  // Past the last day, the leave is that one day.
  await typeDays(/^İlk gün/u, ["2027-01-28", "2027-02-28", "2027-02-05"]);
  expect(box(/^Son gün/u).value).toBe("2027-02-05");
});

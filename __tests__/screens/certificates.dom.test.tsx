import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { AssessmentPage } from "../../lib/react/pages/AssessmentPage";
import { PersonPage } from "../../lib/react/pages/PersonPage";
import { openBench } from "../support/bench";
import { COURSES, NURSERY } from "../support/programs";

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

it.each([
  ["a course", COURSES, true],
  ["a nursery", NURSERY, false],
] as const)(
  "a certificate is offered where one is given: %s",
  async (_name, program, isGiven) => {
    const world = createTestWorld({ program });
    if (isGiven) world.call("core.setup.apply", { kind: "course" });
    const { id } = world.call("party.contact:save", {
      id: null,
      version: null,
      name: "Ada Kaya",
    }) as { id: string };
    await openBench(() => <PersonPage id={id} />, {}, [], { program, world });
    fireEvent.click(
      await screen.findByRole("button", { name: "Diğer işlemler" }, LONG)
    );
    await screen.findByRole("menuitem", { name: "Hatırlatma ekle" }, LONG);
    expect(
      screen.queryByRole("menuitem", { name: "Sertifika bas" }) !== null
    ).toBe(isGiven);
    cleanup();

    await openBench(() => <AssessmentPage />, {}, [], { program, world });
    await screen.findByRole("tab", { name: /^Şablonlar/ }, LONG);
    expect(screen.queryByRole("tab", { name: /^Sertifikalar/ }) !== null).toBe(
      isGiven
    );
  }
);

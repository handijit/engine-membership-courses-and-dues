import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { fireEvent, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { EnrollPage } from "../../lib/react/pages/EnrollPage";
import { PersonPage } from "../../lib/react/pages/PersonPage";
import { openBench } from "../support/bench";
import { COURSES, NURSERY, SITE, SPORT } from "../support/programs";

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

/** Who is marked by a card: a course's students and a club's people; a child and a resident are not. */
it.each([
  ["a course", COURSES, "course", true],
  ["a crammer", COURSES, "crammer", true],
  ["a study centre", COURSES, "study", true],
  ["a club", SPORT, "club", true],
  ["a gym", SPORT, "gym", true],
  ["a nursery", NURSERY, null, false],
  ["a building", SITE, null, false],
] as const)(
  "a card is printed where people are marked: %s",
  async (_name, program, kind, hasCard) => {
    const world = createTestWorld({ program });
    if (kind !== null) world.call("core.setup.apply", { kind });
    const { id } = world.call("party.contact:save", {
      id: null,
      version: null,
      name: "Ada Kaya",
    }) as { id: string };
    const answer = world.answer("outputs.render", {
      output: "card",
      record: id,
    });
    expect((answer as { ok?: boolean }).ok !== false).toBe(hasCard);

    const bench = await openBench(() => <PersonPage id={id} />, {}, [], {
      program,
      world,
    });
    // A gym goes to its door once it is known to be one, before the bench was opened or after.
    if (kind === "gym") {
      await bench.idle();
      fireEvent.click(
        screen.getAllByRole("link", { name: "Tezgâh" })[0] as HTMLElement
      );
    }
    fireEvent.click(
      await screen.findByRole("button", { name: "Diğer işlemler" }, LONG)
    );
    // The menu is open: what every program has stands in it.
    await screen.findByRole("menuitem", { name: "Hatırlatma ekle" }, LONG);
    expect(screen.queryByRole("menuitem", { name: "Kart bas" }) !== null).toBe(
      hasCard
    );
  }
);

it.each([
  ["a course", COURSES, true],
  ["a sports business", SPORT, true],
  ["a nursery", NURSERY, false],
  ["a building", SITE, false],
] as const)(
  "the card is offered with an enrolment where people are marked: %s",
  async (_name, program, hasCard) => {
    await openBench(() => <EnrollPage />, {}, [], { program });
    fireEvent.click(await screen.findByText("Diğer bilgiler", {}, LONG));
    await screen.findByLabelText(/^İlk ödeme günü/, {}, LONG);
    expect(screen.queryByLabelText("Kaydedince kartını bas") !== null).toBe(
      hasCard
    );
  }
);

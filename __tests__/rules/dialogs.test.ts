import { auditDialogs } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

import { screens } from "../support/screens";

/** The shell chooses the first screen; the kit gives the others a navigation that knows they left. */
const SHELL = ["kit.tsx", "program.tsx"];

it("never pulls a user back to a page they left while it was saving", () => {
  expect(
    Object.entries(screens())
      .filter(
        ([path, source]) =>
          !SHELL.includes(path) && /\buseNavigation\b/u.test(source)
      )
      .map(([path]) => path)
  ).toEqual([]);
});

it("asks before a dialog drops what is typed in it", () => {
  expect(auditDialogs({ pages: screens() })).toEqual([]);
});

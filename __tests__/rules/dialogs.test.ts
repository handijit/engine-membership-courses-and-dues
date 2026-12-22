import { auditDialogs } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

import { screens } from "../support/screens";

it("asks before a dialog drops what is typed in it", () => {
  expect(auditDialogs({ pages: screens() })).toEqual([]);
});

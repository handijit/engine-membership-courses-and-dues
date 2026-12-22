import {
  ENGINE_TERMS,
  MEMBERSHIP_CHANNELS,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { auditEngineChannels } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

import { openClub } from "../support/club";
import { screens } from "../support/screens";

const pages = screens();

it("lists, answers and calls the same channels in main, the data process and the screens", () => {
  expect(Object.keys(pages).length).toBeGreaterThan(20);
  expect(
    auditEngineChannels({
      channels: MEMBERSHIP_CHANNELS,
      operations: openClub().engine().ops,
      pages,
      names: [
        ...Object.keys(ENGINE_TERMS.words),
        ...Object.keys(SETTING_DEFAULTS),
      ],
    })
  ).toEqual([]);
});

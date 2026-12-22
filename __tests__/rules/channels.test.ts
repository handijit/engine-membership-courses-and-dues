import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  ENGINE_TERMS,
  MEMBERSHIP_CHANNELS,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { auditEngineChannels } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

import { openClub } from "../support/club";

const SCREENS = join(import.meta.dirname, "../../lib/react");

const pages = Object.fromEntries(
  readdirSync(SCREENS, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.tsx?$/u.test(path))
    .map((path) => [path, readFileSync(join(SCREENS, path), "utf8")])
);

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

import { expect, it } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import { openClub } from "../support/club";

it.each(["course", "site"])("the sample of a %s loads whole", (kind) => {
  const club = openClub({ program: PROGRAM, sector: { sample: SAMPLE } });
  club.call("core.setup.apply", { kind });
  club.call("sample.load");
  expect(club.page("party.contact").total).toBeGreaterThan(2);
});

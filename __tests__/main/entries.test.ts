import {
  ATTACHMENTS_CHANNEL,
  defineMembershipProgram,
  OUTPUT_NAMES,
  MEMBERSHIP_CHANNELS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { membershipProgramOptions } from "@handijitcom/engine-membership-courses-and-dues/main";
import {
  exposeMembershipProgramBridge,
  MEMBERSHIP_PRELOAD_CHANNELS,
} from "@handijitcom/engine-membership-courses-and-dues/preload";
import { contextBridge } from "electron";
import { expect, it } from "vitest";

const program = defineMembershipProgram({
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
});

it("gives startProgram the page's channels, the guarded writes and the outputs' names", () => {
  const options = membershipProgramOptions(program);
  expect(options.channels).toEqual(MEMBERSHIP_CHANNELS.all);
  expect(options.writeChannels).toEqual(
    expect.arrayContaining([...MEMBERSHIP_CHANNELS.writes])
  );
  const { titleOf } = options.outputs(undefined as never);
  for (const [output, name] of Object.entries(OUTPUT_NAMES))
    expect(titleOf?.(output)).toBe(name);
  expect(titleOf?.("unknown")).toBeUndefined();
});

it("ends what is over at night and at every start", () => {
  const jobs = membershipProgramOptions(program).jobs?.(undefined as never);
  expect(JSON.stringify(jobs)).toContain("Süresi dolan haklar ve dondurmalar");
});

it("exposes one bridge, window.desktop", () => {
  exposeMembershipProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
  // Written there by hand, so that the preload bundles nothing else.
  expect(Object.keys(MEMBERSHIP_PRELOAD_CHANNELS.invoke)).toEqual([
    ATTACHMENTS_CHANNEL,
  ]);
});

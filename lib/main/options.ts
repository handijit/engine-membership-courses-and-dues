import { engineProgramOptions } from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { MembershipProgramDefinition } from "@handijitcom/engine-membership-courses-and-dues";
import {
  OUTPUT_NAMES,
  MEMBERSHIP_CHANNELS,
} from "@handijitcom/engine-membership-courses-and-dues";

type MembershipProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "outputs">>;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, and the outputs' names.
 */
const membershipProgramOptions = (
  program: MembershipProgramDefinition
): MembershipProgramOptions => ({
  ...engineProgramOptions({
    channels: MEMBERSHIP_CHANNELS,
    modules: program.modules,
  }),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { MembershipProgramOptions };
export { membershipProgramOptions };

import { engineProgramOptions } from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import { backupAttachments } from "@handijitcom/domain-attachment/node";
import type { MembershipProgramDefinition } from "@handijitcom/engine-membership-courses-and-dues";
import {
  OUTPUT_NAMES,
  MEMBERSHIP_CHANNELS,
} from "@handijitcom/engine-membership-courses-and-dues";

import { ATTACHMENTS_WRITE, createAttachmentExtension } from "./attachments";

type MembershipProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "outputs" | "extension" | "backupAttachments">>;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, the people's documents and the outputs' names.
 */
const membershipProgramOptions = (
  program: MembershipProgramDefinition
): MembershipProgramOptions => ({
  ...engineProgramOptions({
    channels: MEMBERSHIP_CHANNELS,
    mainWrites: [ATTACHMENTS_WRITE],
    modules: program.modules,
  }),
  extension: createAttachmentExtension(),
  backupAttachments: (folder) => backupAttachments({ directory: folder }),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { MembershipProgramOptions };
export { membershipProgramOptions };

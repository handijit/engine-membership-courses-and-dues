import {
  createOperationJobs,
  engineProgramOptions,
} from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import { createAttachmentExtension } from "@handijitcom/domain-attachment/electron";
import { backupAttachments } from "@handijitcom/domain-attachment/node";
import type { MembershipProgramDefinition } from "@handijitcom/engine-membership-courses-and-dues";
import {
  ATTACHMENTS_CHANNEL,
  OUTPUT_NAMES,
  MEMBERSHIP_CHANNELS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { app, nativeImage, shell } from "electron";

type Extension = NonNullable<ProgramOptions["extension"]>;
type MembershipProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<
    Pick<ProgramOptions, "outputs" | "extension" | "backupAttachments" | "jobs">
  >;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode (the sector's among them), the people's documents, the night's jobs and the outputs' names.
 */
const membershipProgramOptions = (
  program: MembershipProgramDefinition
): MembershipProgramOptions => {
  const own = Object.entries(program.channels);
  const names = { ...OUTPUT_NAMES, ...program.outputNames };
  return {
    ...engineProgramOptions({
      channels: {
        ...MEMBERSHIP_CHANNELS,
        all: [...MEMBERSHIP_CHANNELS.all, ...own.map(([channel]) => channel)],
        writes: [
          ...MEMBERSHIP_CHANNELS.writes,
          ...own.flatMap(([channel, access]) =>
            access === "write" ? [channel] : []
          ),
        ],
      },
      mainWrites: [ATTACHMENTS_CHANNEL],
      modules: program.modules,
    }),
    extension: createAttachmentExtension({
      channel: ATTACHMENTS_CHANNEL,
      electron: { app, nativeImage, shell },
    }) as Extension,
    backupAttachments: (folder) => backupAttachments({ directory: folder }),
    // What is over ends by itself, at night and at every start.
    jobs: (data) =>
      createOperationJobs(
        data,
        [
          {
            channel: "enrollment.expire",
            label: "Süresi dolan haklar ve dondurmalar",
            schedule: { kind: "daily", at: "00:10" },
            module: "enrollment",
          },
        ],
        program.modules
      ),
    outputs: () => ({ titleOf: (output: string) => names[output] }),
  };
};

export type { MembershipProgramOptions };
export { membershipProgramOptions };

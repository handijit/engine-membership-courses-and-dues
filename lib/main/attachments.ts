import { join } from "node:path";

import type { ProgramOptions } from "@handijitcom/app-kit/program";
import {
  createAttachmentDispatcher,
  createRecordsOverData,
} from "@handijitcom/domain-attachment";
import {
  createAttachmentPageService,
  createNativeImageCodec,
} from "@handijitcom/domain-attachment/electron";
import {
  createAttachmentService,
  createFileStore,
} from "@handijitcom/domain-attachment/node";
import { ATTACHMENTS_CHANNEL } from "@handijitcom/engine-membership-courses-and-dues";
import { app, nativeImage, shell } from "electron";
import { z } from "zod";

type Extension = NonNullable<ProgramOptions["extension"]>;
type ExtensionContext = Parameters<Extension["handlers"]>[0];
type AttachmentService = ReturnType<typeof createAttachmentService>;

/**
 * What the licence guard knows the files' writes by: reads and writes travel on one channel, and a
 * read-only program still opens its files.
 */
const ATTACHMENTS_WRITE = "attachments:write";

const CONTRACT = {
  invoke: {
    [ATTACHMENTS_CHANNEL]: {
      input: z.object({
        method: z.string().min(1).max(60),
        args: z.array(z.unknown()).max(8),
      }),
      output: z.unknown(),
    },
  },
  events: {},
};

const openService = async ({
  data,
  folders,
}: ExtensionContext): Promise<AttachmentService> => {
  const service = createAttachmentService({
    records: createRecordsOverData({
      request: (message) => data.request(message),
    }),
    files: createFileStore({ directory: folders.attachments }),
    codec: createNativeImageCodec(nativeImage as never, {
      platform: process.platform,
    }),
    openDirectory: join(app.getPath("userData"), "acilan-belgeler"),
  });
  // What a crash left behind: a copy opened outside, files nobody refers to.
  await service.clearOpenCopies();
  await service.cleanup();
  return service;
};

/**
 * Main's half of the documents (`attachments`): the files' folder, the system's dialogs and the
 * copies opened outside, which go at the quit and at the next start. The data process keeps the
 * records, and gives the files to every backup by itself (`ATTACHMENT_MODULE`).
 */
const createAttachmentExtension = (): Extension => {
  let service: Promise<AttachmentService> | undefined;
  return {
    contract: CONTRACT,
    handlers: ((context: ExtensionContext) => ({
      [ATTACHMENTS_CHANNEL]: async ({
        method,
        args,
      }: {
        method: string;
        args: unknown[];
      }) =>
        createAttachmentDispatcher(
          createAttachmentPageService({
            service: await (service ??= openService(context)),
            dialog: context.dialog as never,
            shell,
            window: context.window as never,
          }),
          { readOnly: () => context.guard.check(ATTACHMENTS_WRITE) !== null }
        )(method, args),
    })) as never,
    atQuit: async () => {
      if (service !== undefined) await (await service).clearOpenCopies();
    },
  } as Extension;
};

export { ATTACHMENTS_WRITE, createAttachmentExtension };

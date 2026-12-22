import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { day, id } from "../input";
import type { Logbook } from "../logbook";
import type { MembershipWorld } from "../world";

const sheet = z.object({ group: id, day });

/** `logbook`: the class's day written in one grid, and what each guardian is told of it. */
const logbookModule = (
  { operations }: MembershipWorld,
  logbook: Logbook
): OperationTable =>
  operationTable(operations, "logbook", {
    "logbook.groups": operation({
      input: z.object({ day }),
      run: ({ day: on }) => logbook.groups(on),
    }),
    "logbook.sheet": operation({
      input: sheet,
      run: ({ group, day: on }) => logbook.sheet(group, on),
    }),
    // A cell is put right by writing it again: what stood there is taken back and kept.
    "logbook.enterForGroup": operation({
      input: sheet.extend({
        entries: z
          .array(
            z.object({
              contact: id,
              kind: z.string().min(1).max(40),
              text: z.string().trim().max(200),
            })
          )
          .min(1, "Yazılan bir şey yok.")
          .max(5000),
      }),
      write: true,
      run: ({ group, day: on, entries }) => {
        logbook.enter(group, on, entries);
        return logbook.sheet(group, on);
      },
    }),
    "logbook.summary": operation({
      input: sheet,
      run: ({ group, day: on }) => logbook.summary(group, on),
    }),
    "logbook.told": operation({
      input: z.object({ day, contacts: z.array(id).min(1).max(500) }),
      write: true,
      run: ({ day: on, contacts }) => {
        logbook.told(on, contacts);
      },
    }),
    "logbook.history": operation({
      input: z.object({
        contact: id,
        limit: z.number().int().min(1).max(500).default(100),
        offset: z.number().int().min(0).default(0),
      }),
      run: logbook.history,
    }),
  });

export { logbookModule };

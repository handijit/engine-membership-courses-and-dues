import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { VISITOR } from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import type { Gate } from "../gate";
import { day, id, nothing } from "../input";
import type { MembershipWorld } from "../world";

const code = z.string().trim().min(1, "Kartı okutun.").max(500);
const reason = z
  .string()
  .trim()
  .min(5, "Nedenini birkaç sözcükle yazın.")
  .max(500);

/** `gate`: who comes in and why not, the cards, and the visitors of a flat. */
const gateModule = (
  { bridge, operations }: MembershipWorld,
  gate: Gate
): OperationTable => ({
  ...bridge(VISITOR.id, gate.visitors),
  // A pass is a fact of the door: it is taken back by its own operation, never by "Geri al".
  ...operationTable(operations, "gate", {
    "gate.enter": operation({
      input: z.object({ code }),
      write: true,
      run: (given) => gate.enter(given.code),
    }),
    "gate.override": operation({
      input: z.object({ pass: id, reason }),
      write: true,
      run: (given) => gate.override(given.pass, given.reason),
    }),
    "gate.pass.reverse": operation({
      input: z.object({ pass: id, reason }),
      write: true,
      run: (given) => {
        gate.takeBack(given.pass, given.reason);
      },
    }),
    "gate.inside": operation({ input: nothing, run: gate.inside }),
    "gate.passes": operation({
      input: z.object({
        from: day.optional(),
        to: day.optional(),
        contact: id.optional(),
        isRefused: z.boolean().optional(),
        search: z.string().trim().max(200).default(""),
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().min(0).default(0),
      }),
      run: gate.passes,
    }),
    "gate.visitor.leave": operation({
      input: z.object({ visitor: id }),
      undo: "Ziyaretçinin çıkışı",
      run: ({ visitor }) => {
        gate.leave(visitor);
      },
    }),
  }),
});

export { gateModule };

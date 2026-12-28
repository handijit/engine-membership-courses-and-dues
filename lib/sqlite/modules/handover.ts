import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Handover } from "../handover";
import { id } from "../input";
import type { MembershipWorld } from "../world";

const at = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Saati 08:30 gibi yazın.")
  .optional();
const words = z.string().trim().max(200).nullable().optional();

/** `handover`: the day's flow, from the arrival to whom each is handed to. */
const handoverModule = (
  { operations, program }: MembershipWorld,
  handover: Handover
): OperationTable =>
  operationTable(operations, "handover", {
    "handover.day": operation({
      input: z.object({
        view: z
          .enum(["expected", "late", "arrived", "picked_up", "absent"])
          .optional(),
        search: z.string().trim().max(200).default(""),
        limit: z.number().int().min(1).max(500).default(100),
        offset: z.number().int().min(0).default(0),
      }),
      run: handover.day,
    }),
    "handover.history": operation({
      input: z.object({
        contact: id,
        limit: z.number().int().min(1).max(500).default(100),
        offset: z.number().int().min(0).default(0),
      }),
      run: handover.history,
    }),
    "handover.takers": operation({
      input: z.object({ contact: id }),
      run: ({ contact }) => handover.takers(contact),
    }),
    // An arrival marks the lesson as well, so it is taken back by its own operation.
    "handover.arrive": operation({
      input: z.object({ contact: id, at }),
      write: true,
      run: ({ contact, at: hour }) => {
        handover.arrive(contact, hour);
      },
    }),
    "handover.absent": operation({
      input: z.object({ contact: id }),
      write: true,
      run: ({ contact }) => {
        handover.absent(contact);
      },
    }),
    "handover.pickup": operation({
      input: z.object({
        contact: id,
        by: id.nullable().optional(),
        name: words,
        approval: words,
        at,
      }),
      write: true,
      run: (given) => {
        handover.handTo(given);
      },
    }),
    "handover.takeBack": operation({
      input: z.object({ contact: id }),
      write: true,
      // `undone`: what "Geri al" says in place of its own words.
      run: ({ contact }) =>
        handover.takeBack(contact)
          ? {}
          : {
              undone: `Geri alındı. ${program.term("lesson")} yoklaması sonradan değiştiği için olduğu gibi kaldı.`,
            },
    }),
  });

export { handoverModule };

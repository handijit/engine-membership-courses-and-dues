import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  LEAD,
  LEAD_STAGES,
  LOST_REASONS,
  QUEUE_ENTRY,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { LeadStage } from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import { id } from "../input";
import type { Leads } from "../leads";
import type { Queue } from "../queue";
import type { MembershipWorld } from "../world";

const lead = z.object({ lead: id });
const oneOf = <T extends string>(options: readonly { readonly value: T }[]) =>
  z.enum(options.map(({ value }) => value) as [T, ...T[]]);

/** `leads`: those who asked, their trial lesson, and the line for a full group. */
const leadsModule = (
  { bridge, operations }: MembershipWorld,
  { leads, queue }: { readonly leads: Leads; readonly queue: Queue }
): OperationTable => ({
  ...bridge(LEAD.id, leads.record),
  ...bridge(QUEUE_ENTRY.id, queue.record),
  ...operationTable(operations, "leads", {
    // A file's steps are its history, never taken out: it is moved back by another step.
    "leads.advance": operation({
      input: z.object({
        lead: id,
        stage: oneOf<LeadStage>(LEAD_STAGES),
        note: z.string().trim().max(500).nullable().default(null),
        lostReason: oneOf(LOST_REASONS).nullable().default(null),
        undoes: oneOf<LeadStage>(LEAD_STAGES).nullable().default(null),
      }),
      write: true,
      run: (given) => {
        leads.advance(given);
      },
    }),
    "leads.trial.book": operation({
      input: z.object({ lead: id, session: id }),
      write: true,
      run: ({ lead: who, session }) => leads.bookTrial(who, session),
    }),
    "leads.convert": operation({
      input: lead,
      run: ({ lead: who }) => leads.person(who),
    }),
    "leads.queue.offer": operation({
      input: z.object({ entry: id }),
      undo: "Yer teklifi",
      run: ({ entry }) => queue.offer(entry),
    }),
    "leads.queue.answer": operation({
      input: z.object({ entry: id, isAccepted: z.boolean() }),
      undo: "Teklifin yanıtı",
      run: ({ entry, isAccepted }) => {
        queue.answer(entry, isAccepted);
      },
    }),
  }),
});

export { leadsModule };

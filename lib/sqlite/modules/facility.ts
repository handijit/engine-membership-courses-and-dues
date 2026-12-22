import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  FAULT,
  FAULT_KIND,
  MAINTENANCE,
} from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import type { Facility } from "../facility";
import { day, id, nothing, reason } from "../input";
import type { MembershipWorld } from "../world";

const fault = z.object({ fault: id });

/** `facility`: the faults and the maintenance plans. */
const facilityModule = (
  { bridge, clock, lists, operations }: MembershipWorld,
  facility: Facility
): OperationTable => ({
  ...bridge(FAULT.id, facility.faults),
  ...bridge(MAINTENANCE.id, facility.plans),
  ...bridge(FAULT_KIND.id, lists.record("fault_kind")),
  ...operationTable(operations, "facility", {
    "facility.assign": operation({
      input: fault.extend({
        staff: id.nullable().default(null),
        vendor: z
          .string()
          .trim()
          .max(120)
          .nullable()
          .default(null)
          .transform((text) => text || null),
      }),
      write: true,
      run: ({ fault: of, ...to }) => {
        facility.assign(of, to);
      },
    }),
    "facility.close": operation({
      input: fault.extend({
        workDone: z.string().trim().min(1, "Yapılan işi yazın.").max(1000),
      }),
      write: true,
      run: (given) => {
        facility.close(given.fault, given.workDone);
      },
    }),
    "facility.reopen": operation({
      input: fault.extend({ reason }),
      write: true,
      run: (given) => {
        facility.reopen(given.fault, given.reason);
      },
    }),
    "facility.cancel": operation({
      input: fault.extend({ reason }),
      write: true,
      run: (given) => {
        facility.cancel(given.fault, given.reason);
      },
    }),
    "facility.repeats": operation({
      input: fault,
      run: (given) => facility.repeats(given.fault),
    }),
    "facility.plan.history": operation({
      input: z.object({ plan: id }),
      run: ({ plan }) => facility.history(plan),
    }),
    "facility.plan.done": operation({
      input: z.object({
        plan: id,
        on: day.optional(),
        note: z.string().trim().max(500).default(""),
      }),
      write: true,
      run: ({ on = clock.today(), ...given }) => {
        facility.done({ ...given, on });
        return facility.history(given.plan);
      },
    }),
    "facility.plan.undone": operation({
      input: z.object({ completion: id, reason }),
      write: true,
      run: (given) => {
        facility.undone(given.completion, given.reason);
      },
    }),
    "facility.maintenance.due": operation({
      input: nothing,
      run: () => facility.due(),
    }),
  }),
});

export { facilityModule };

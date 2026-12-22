import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { EQUIPMENT_ITEM } from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import type { Equipment } from "../equipment";
import { day, id } from "../input";
import type { MembershipWorld } from "../world";

const qty = z.number().int().min(1, "En az 1 yazın.").max(1_000);

/** `equipment`: the club's things, handed out and taken back. */
const equipmentModule = (
  { bridge, clock, operations }: MembershipWorld,
  equipment: Equipment
): OperationTable => ({
  ...bridge(EQUIPMENT_ITEM.id, equipment.record),
  ...operationTable(operations, "equipment", {
    "equipment.sizes": operation({
      input: z.object({ item: id }),
      run: ({ item }) => equipment.sizes(item),
    }),
    "equipment.issues": operation({
      input: z.object({
        view: z.enum(["out", "collect", "all"]).default("out"),
        contact: id.optional(),
        search: z.string().max(100).optional(),
        limit: z.number().int().min(1).max(500).default(100),
        offset: z.number().int().min(0).default(0),
      }),
      run: equipment.issues,
    }),
    "equipment.issue": operation({
      input: z.object({
        day: day.optional(),
        rows: z
          .array(z.object({ contact: id, variant: id, qty: qty.default(1) }))
          .min(1, "En az bir kişiye malzeme seçin.")
          .max(500),
      }),
      write: true,
      run: ({ day: on = clock.today(), rows }) =>
        equipment.issue({ day: on, rows }),
    }),
    "equipment.issue.reverse": operation({
      input: z.object({ issues: z.array(id).min(1).max(500) }),
      write: true,
      run: ({ issues }) => {
        equipment.takeBack(issues);
      },
    }),
    "equipment.return": operation({
      input: z.object({ issue: id, qty, day: day.optional() }),
      write: true,
      run: ({ day: on = clock.today(), ...given }) =>
        equipment.receive({ ...given, day: on }),
    }),
    "equipment.return.reverse": operation({
      input: z.object({ issue: id }),
      write: true,
      run: ({ issue }) => {
        equipment.takeBackReturn(issue);
      },
    }),
  }),
});

export { equipmentModule };

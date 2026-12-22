import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { UNIT } from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import { day, id } from "../input";
import type { Units } from "../units";
import type { MembershipWorld } from "../world";

/** `units`: the places, and who owns and lives in a flat since when. */
const unitsModule = (
  { bridge, operations }: MembershipWorld,
  units: Units
): OperationTable => ({
  ...bridge(UNIT.id, units.record),
  ...operationTable(operations, "units", {
    "units.history": operation({
      input: z.object({ unit: id }),
      run: ({ unit }) => units.history(unit),
    }),
    "units.owner.change": operation({
      input: z
        .object({
          unit: id,
          role: z.enum(["owner", "tenant"]),
          /** Null: the tenant left and nobody came. */
          contact: id.nullable(),
          on: day,
        })
        .refine(({ contact, role }) => contact !== null || role === "tenant", {
          path: ["contact"],
          message: "Yeni maliki seçin.",
        }),
      undo: "Daire değişikliği",
      run: (change) => {
        units.setHolder(change);
        return units.history(change.unit);
      },
    }),
    "units.move": operation({
      input: z.object({ contact: id, from: id, to: id, on: day }),
      undo: "Daire değişikliği",
      run: (change) => {
        units.move(change);
        return units.history(change.to);
      },
    }),
  }),
});

export { unitsModule };

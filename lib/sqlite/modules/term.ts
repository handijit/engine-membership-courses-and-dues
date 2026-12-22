import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { day, id } from "../input";
import type { Term } from "../term";
import type { MembershipWorld } from "../world";

const rows = z
  .array(
    z.object({ stay: id, isUp: z.boolean(), target: z.string().nullable() })
  )
  .max(5000);
const ask = z.object({
  period: id,
  next: z
    .union([
      z.object({ id }),
      z
        .object({
          name: z.string().trim().min(1, "Yeni dönemin adını yazın.").max(80),
          startsOn: day,
          endsOn: day,
        })
        .refine(({ endsOn, startsOn }) => endsOn >= startsOn, {
          path: ["endsOn"],
          message: "Bitiş başlangıçtan önce olamaz.",
        }),
    ])
    .nullable()
    .default(null),
});

/** `term`: the closing of a period, seen before it is done. */
const termModule = (
  { operations }: MembershipWorld,
  term: Term
): OperationTable =>
  operationTable(operations, "term", {
    "term.close.preview": operation({
      input: ask.extend({ rows: rows.optional() }),
      run: term.preview,
    }),
    "term.close.run": operation({
      input: ask.extend({ rows }),
      write: true,
      run: term.close,
    }),
  });

export { termModule };

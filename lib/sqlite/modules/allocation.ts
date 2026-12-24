import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  METER_KINDS,
  SHARE_KEY,
  SHARE_PAYERS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  MeterKind,
  SharePayer,
} from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import type { Allocation } from "../allocation";
import type { Budgets } from "../budget";
import { day, id, reason } from "../input";
import type { MembershipWorld } from "../world";

const kind = z.enum(
  METER_KINDS.map(({ value }) => value) as [MeterKind, ...MeterKind[]]
);
const how = z.object({
  key: id,
  payer: z.enum(
    SHARE_PAYERS.map(({ value }) => value) as [SharePayer, ...SharePayer[]]
  ),
  round: day.optional(),
});
const sharing = how.extend({
  expenses: z.array(id).min(1, "Dağıtılacak gideri seçin.").max(100_000),
});
/** A meter's value in thousandths. */
const value = z
  .number()
  .int()
  .min(0, "Okuma sıfırdan küçük olamaz.")
  .max(1_000_000_000_000);
const year = z.string().regex(/^20\d{2}$/, "Yılı yazın.");

/** `allocation`: the keys, the meters, the expenses shared among the flats and the budget. */
const allocationModule = (
  { bridge, operations }: MembershipWorld,
  {
    allocation,
    budgets,
  }: { readonly allocation: Allocation; readonly budgets: Budgets }
): OperationTable => {
  const { meters } = allocation;
  return {
    ...bridge(SHARE_KEY.id, allocation.keys),
    ...operationTable(operations, "allocation", {
      "allocation.expenses": operation({
        input: z.object({
          search: z.string().max(200).default(""),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(5000).default(500),
        }),
        run: (query) => allocation.open(query),
      }),
      "allocation.run.preview": operation({
        input: sharing,
        run: ({ expenses, ...given }) =>
          allocation.preview(allocation.ofExpenses(expenses, given)),
      }),
      "allocation.run.post": operation({
        input: sharing.extend({ token: z.string(), dueOn: day }),
        write: true,
        run: ({ expenses, token, dueOn, ...given }) =>
          allocation.post(allocation.ofExpenses(expenses, given), {
            token,
            dueOn,
          }),
      }),
      "allocation.run.list": operation({
        input: z.object({ source: id.optional() }),
        run: ({ source }) => allocation.list(source),
      }),
      "allocation.run.reverse": operation({
        input: z.object({ runs: z.array(id).min(1).max(200), reason }),
        write: true,
        run: ({ runs, reason: why }) => {
          for (const run of runs) allocation.reverse(run, why);
        },
      }),
      "allocation.meter.sheet": operation({
        input: z.object({ kind }),
        run: (given) => meters.sheet(given.kind),
      }),
      "allocation.meter.rounds": operation({
        input: z.object({ kind }),
        run: (given) => meters.rounds(given.kind),
      }),
      "allocation.meter.enter": operation({
        input: z.object({
          kind,
          on: day,
          rows: z
            .array(z.object({ unit: id, value }))
            .min(1, "En az bir okuma yazın.")
            .max(10_000),
        }),
        // A reading is a ledger row: the same day's again corrects it.
        write: true,
        run: (given) => meters.read(given),
      }),
      "allocation.meter.replace": operation({
        input: z.object({ kind, unit: id, on: day, last: value, first: value }),
        write: true,
        run: (given) => {
          meters.replace(given);
        },
      }),
      "allocation.budget": operation({
        input: z.object({ year }),
        run: (given) => budgets.get(given.year),
      }),
      "allocation.budget.save": operation({
        input: z.object({
          year,
          decisionNo: z.string().trim().max(100).default(""),
          items: z
            .array(
              z.object({
                id,
                amount: z
                  .number()
                  .int()
                  .min(0, "Tutar sıfırdan küçük olamaz.")
                  .max(100_000_000_000)
                  .nullable(),
                key: id.nullable().optional(),
              })
            )
            .max(1000),
        }),
        undo: "Bütçe",
        run: (given) => budgets.save(given),
      }),
    }),
  };
};

export { allocationModule, how };

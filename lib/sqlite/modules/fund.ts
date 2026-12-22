import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { FUND } from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import type { Funds } from "../fund";
import { day, id, kurus } from "../input";
import type { MembershipWorld } from "../world";
import { how } from "./allocation";

const levy = how.omit({ round: true }).extend({ fund: id, amount: kurus });

/** `fund`: the funds, what they ask of the flats and how each stands. */
const fundModule = (
  { bridge, operations }: MembershipWorld,
  funds: Funds
): OperationTable => ({
  ...bridge(FUND.id, funds.record),
  ...operationTable(operations, "fund", {
    "fund.view": operation({
      input: z.object({ fund: id }),
      run: ({ fund }) => funds.view(fund),
    }),
    "fund.levy.preview": operation({
      input: levy,
      run: (given) => funds.preview(given),
    }),
    "fund.levy.post": operation({
      input: levy.extend({
        token: z.string(),
        dueOn: day,
        months: z.number().int().min(1).max(12).default(1),
      }),
      write: true,
      run: ({ token, dueOn, months, ...given }) =>
        funds.levy(given, { token, dueOn, months }),
    }),
  }),
});

export { fundModule };

import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  CONTRACT,
  PARTNER,
} from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import { day, id, kurus, reason } from "../input";
import type { Partners } from "../partners";
import type { MembershipWorld } from "../world";

/** `contracts`: the firms, what is agreed with them, and what a sponsor owes for it. */
const contractsModule = (
  { bridge, operations }: MembershipWorld,
  partners: Partners
): OperationTable => ({
  ...bridge(PARTNER.id, partners.partners),
  ...bridge(CONTRACT.id, partners.contracts),
  ...operationTable(operations, "contracts", {
    "contracts.view": operation({
      input: z.object({ contract: id }),
      run: ({ contract }) => partners.view(contract),
    }),
    "contracts.renew": operation({
      input: z.object({ contract: id, endsOn: day, amount: kurus.nullable() }),
      undo: "Sözleşme yenilendi",
      run: ({ contract, ...term }) => partners.renew(contract, term),
    }),
    "contracts.terminate": operation({
      input: z.object({
        contract: id,
        on: day,
        reason,
      }),
      undo: "Sözleşme sonlandırıldı",
      run: ({ contract, ...given }) => partners.terminate(contract, given),
    }),
    "contracts.accrue": operation({
      input: z.object({
        contract: id,
        amount: kurus,
        dueOn: day,
        months: z.number().int().min(1).max(24).default(1),
      }),
      write: true,
      run: ({ contract, ...given }) => partners.accrue(contract, given),
    }),
    "contracts.expiring": operation({
      input: z.object({ days: z.number().int().min(0).max(365).optional() }),
      run: ({ days }) => partners.expiring(days),
    }),
  }),
});

export { contractsModule };

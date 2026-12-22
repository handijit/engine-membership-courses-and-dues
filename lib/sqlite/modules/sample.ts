import { markSample } from "@handijitcom/data/sqlite";
import { SAMPLE_CHANNELS } from "@handijitcom/engine-kit";
import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { MEMBERSHIP_MIGRATION_CHAIN } from "../chain";
import { keepWhatIsUsed } from "../sample-kept";
import type { MembershipWorld } from "../world";

/** The rights of the sample's people that a night burnt: the program's writes, not the business's. */
const burntOf = ({ db }: MembershipWorld["data"]): readonly string[] =>
  (
    db
      .prepare(
        `SELECT m.id FROM entitlement_movement m JOIN data_sample s ON s.table_name = 'entitlement_package' AND s.row_id = m.package_id
          WHERE m.kind = 'expire'`
      )
      .all() as { id: string }[]
  ).map(({ id }) => id);

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  { clock, data, operations, ops, services, undo }: MembershipWorld,
  script: SampleScript
): OperationTable => {
  const registry = moduleTables(MEMBERSHIP_MIGRATION_CHAIN);
  const sample = sampleOps(operations, {
    data,
    // What ran out by today has ended when the first screen counts it.
    script: (call, tools) => {
      script(call, tools);
      if (tools.has("enrollment")) call("enrollment.expire", {});
    },
    ops,
    registry,
    clock,
    undo,
    // What is left on the accounts and in the tills is what the business moved itself.
    afterClear: () => {
      services.treasury.rebuildBalances();
      services.party.ledger.rebuildBalances();
      services.stock.rebuild();
      services.scheduling.rebuild();
    },
  });
  const clear = sample[SAMPLE_CHANNELS.clear] as OperationTable[string];
  return {
    ...sample,
    [SAMPLE_CHANNELS.clear]: (input) =>
      data.transaction(() => {
        markSample(data, "entitlement_movement", burntOf(data));
        keepWhatIsUsed(data, registry);
        return clear(input);
      }),
  };
};

export { sampleModule };

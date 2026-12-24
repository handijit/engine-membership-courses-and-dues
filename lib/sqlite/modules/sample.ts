import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  OperationTable,
  SamplePart,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { MEMBERSHIP_MIGRATION_CHAIN } from "../chain";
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

/**
 * What a record of this engine is whole with: when the business leans on a sample record, these
 * rows of it stay too.
 */
const PARTS: readonly SamplePart[] = [
  ["entitlement_freeze", "owner_id"],
  ["entitlement_makeup", "owner_id"],
  // A debt under legal follow-up stays under it, and its file with every debt in it.
  ["membership_legal_debt", "file_id"],
  ["membership_legal_debt", "movement_id"],
  ["membership_match_expense", "match_id"],
  ["membership_match_player", "match_id"],
  ["membership_meeting_attendee", "meeting_id"],
  ["membership_person", "contact_id"],
  ["membership_refund", "enrollment_id"],
  ["membership_resolution", "meeting_id"],
  ["membership_service_window", "service_id"],
  ["membership_usage_rule", "service_id"],
];

const NO_SAMPLE: SampleScript = () => undefined;
/** What the sector gives the sample: its script, its tables and what they are whole with. */
type SectorSample = {
  readonly modules?: readonly EngineModule[];
  readonly sample?: SampleScript;
  readonly sampleParts?: readonly SamplePart[];
};

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  { clock, data, operations, ops, services, undo }: MembershipWorld,
  { modules = [], sample: script = NO_SAMPLE, sampleParts = [] }: SectorSample
): OperationTable =>
  sampleOps(operations, {
    data,
    // What ran out by today has ended when the first screen counts it.
    script: (call, tools) => {
      script(call, tools);
      if (tools.has("enrollment")) call("enrollment.expire", {});
    },
    ops,
    registry: moduleTables([...MEMBERSHIP_MIGRATION_CHAIN, ...modules]),
    clock,
    undo,
    alsoCleared: () => ({ entitlement_movement: burntOf(data) }),
    keep: { parts: [...PARTS, ...sampleParts] },
    // What is left on the accounts and in the tills is what the business moved itself.
    afterClear: () => {
      services.treasury.rebuildBalances();
      services.party.ledger.rebuildBalances();
      services.stock.rebuild();
      services.scheduling.rebuild();
    },
  });

export { sampleModule };

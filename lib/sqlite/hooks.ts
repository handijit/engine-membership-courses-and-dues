import type { EventBus } from "@handijitcom/engine-kit";
import type { OwnershipRole } from "@handijitcom/domain-asset";

/** What the engine tells its later modules, inside the write's transaction. */
type MembershipEvent =
  /** A person moved from one unit to another: their enrolment's unit follows. */
  | {
      readonly type: "membership.unit.moved";
      readonly contactId: string;
      readonly from: string;
      readonly to: string;
      readonly on: string;
    }
  /**
   * A unit's owner or tenant is another from this day: new dues go to the new one's account,
   * what was owed stays where it was born (rule 12).
   */
  | {
      readonly type: "membership.unit.owner_changed";
      readonly unitId: string;
      readonly role: OwnershipRole;
      readonly from: string | null;
      readonly to: string | null;
      readonly on: string;
    }
  /** A person joined, left or changed a group. */
  | {
      readonly type: "membership.group.moved";
      readonly contactId: string;
      readonly from: string | null;
      readonly to: string | null;
      readonly on: string;
    };

/** What waits on Bugün, from a module or a sector. */
type Waiting = {
  readonly id: string;
  readonly text: string;
  readonly detail: string;
  /** Whose page it opens. */
  readonly contact: string | null;
};

/**
 * The places a later module or a sector adds to an earlier one (engine document section 2): each
 * a list the earlier module reads when it answers.
 */
type MembershipHooks = {
  readonly events: EventBus<MembershipEvent>;
  /** Why a person's card, a group or a unit may not go; null when it may. */
  readonly inUse: ((type: string, id: string) => string | null)[];
  readonly waiting: (() => readonly Waiting[])[];
};

const createHooks = (events: EventBus): MembershipHooks => ({
  events: events as unknown as EventBus<MembershipEvent>,
  inUse: [],
  waiting: [],
});

export type { MembershipEvent, MembershipHooks, Waiting };
export { createHooks };

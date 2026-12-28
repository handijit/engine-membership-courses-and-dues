import type { EventBus } from "@handijitcom/engine-kit";
import type { OwnershipRole } from "@handijitcom/domain-asset";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";

/** The records asked about before they go, as `hooks.inUse` is told them. */
const STAFF_TYPE = "employee.staff";
const UNIT_TYPE = "units.unit";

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
    }
  /** A group takes another number of people. */
  | {
      readonly type: "membership.group.resized";
      readonly group: string;
      readonly capacity: number | null;
    }
  /** A person was enrolled: a lead becomes a member, one in line has their place. */
  | {
      readonly type: "membership.enrolled";
      readonly enrollment: string;
      readonly contactId: string;
      readonly service: string;
      readonly group: string | null;
    }
  /** A service has another price: what follows it is asked for from the next dues on. */
  | {
      readonly type: "membership.service.repriced";
      readonly service: string;
    }
  /** An enrolment has more rights than before: lessons that found none may take theirs now. */
  | {
      readonly type: "membership.rights.added";
      readonly enrollment: string;
      readonly contactId: string;
    }
  /** A cancellation was taken back: marks corrected since it stood settle their rights now. */
  | {
      readonly type: "membership.enrollment.resumed";
      readonly enrollment: string;
      readonly contactId: string;
      readonly since: string;
    };

/** A line of a person's day that a sector's own record says. */
type LogLine = {
  readonly contact: string;
  readonly day: string;
  readonly kind: string;
  readonly text: string;
  /** When it was written: a summary told before it is no longer whole. */
  readonly at: string;
};

/** What waits on Bugün, from a module or a sector. */
type Waiting = {
  readonly id: string;
  readonly text: string;
  readonly detail: string;
  /** Whose page it opens. */
  readonly contact: string | null;
  /** The tab of that page: a sector's own ("medication"). */
  readonly tab?: string;
  /** The lesson whose attendance it opens instead. */
  readonly lesson?: string;
  /** The lead, or the group whose line, it opens instead. */
  readonly lead?: string;
  readonly queue?: string;
  /** One who is waited for since their hour: the day's flow opens instead. */
  readonly isLate?: true;
  /** The list of enrolments it opens instead. */
  readonly enrollments?: "ending" | "low";
  /** A resolution whose day to be done has come: the book opens instead. */
  readonly isResolution?: true;
  /** A maintenance that is due: the plans open instead. */
  readonly isMaintenance?: true;
  /** A contract that is ending: its page opens instead. */
  readonly contract?: string;
  /** A period that is over and not closed: its closing opens instead. */
  readonly period?: string;
};

/**
 * The places a later module or a sector adds to an earlier one (engine document section 2): each
 * a list the earlier module reads when it answers.
 */
type MembershipHooks = {
  readonly events: EventBus<MembershipEvent>;
  /** Why a person's card, one of the staff, a group or a unit may not go; null when it may. */
  readonly inUse: ((type: string, id: string) => string | null)[];
  readonly waiting: (() => readonly Waiting[])[];
  /** Why a thing may not be written in the day's log (a dose without its instruction); null when it may. */
  readonly logRules: ((entry: {
    readonly contact: string;
    readonly day: string;
    readonly kind: string;
    readonly text: string;
  }) => string | null)[];
  /**
   * What the sector's own records say of a day under a read-only kind (`LogKind.isReadOnly`): of
   * one person, or of everyone on one day.
   */
  readonly logSources: ((
    asked: { readonly contact: string } | { readonly day: string }
  ) => readonly LogLine[])[];
  /**
   * Run after "Geri al" with the tables it wrote back: what a package works out from its rows is
   * worked out anew when they were among them.
   */
  readonly undone: ((tables: ReadonlySet<string>) => void)[];
  /**
   * Who is being given a seat: one of the group already has theirs, so they are not counted
   * against themselves.
   */
  readonly seating: { contact: string | null };
};

const createHooks = (events: EventBus): MembershipHooks => ({
  events: events as unknown as EventBus<MembershipEvent>,
  inUse: [],
  waiting: [],
  logRules: [],
  logSources: [],
  undone: [],
  seating: { contact: null },
});

/** Refuses a record that others name, with what they say of it. */
const refuseUsed = (hooks: MembershipHooks, type: string, id: string): void => {
  for (const check of hooks.inUse) {
    const why = check(type, id);
    if (why !== null) throw membershipError("CONFLICT", why);
  }
};

export type { LogLine, MembershipEvent, MembershipHooks, Waiting };
export { createHooks, refuseUsed, STAFF_TYPE, UNIT_TYPE };

import { decide } from "@handijitcom/domain-entry-control";
import type {
  ChainOutcome,
  DebtPort,
  DecisionStep,
  EntitlementPort,
  HolderFacts,
  ScanFacts,
} from "@handijitcom/domain-entry-control";

/** The hours a membership lets its member in. */
type EntryWindow = {
  /** 1 Monday … 7 Sunday. */
  readonly weekday: number;
  /** `HH:MM`; the end itself is outside. */
  readonly from: string;
  readonly to: string;
};

/** Why a membership does not open the gate. */
type MembershipState = "active" | "none" | "frozen" | "ended";

type GatePorts = {
  /** Whether the holder has an active membership, or lives in the flat. */
  readonly membershipOf: (facts: HolderFacts) => MembershipState;
  /** The hours of the holder's membership; none is any time. */
  readonly windowsOf: (facts: HolderFacts) => readonly EntryWindow[];
  readonly entitlement: Pick<EntitlementPort, "check">;
  readonly debt: DebtPort;
  /** `gate.repeat_sec`. */
  readonly repeatSec: number;
};

const REFUSALS: Readonly<Record<Exclude<MembershipState, "active">, string>> = {
  none: "Geçerli üyeliği yok.",
  frozen: "Üyeliği dondurulmuş.",
  ended: "Üyeliğinin süresi bitti.",
};

/** The engine's own steps between the card's check and the rights left. */
const gateSteps = ({
  membershipOf,
  windowsOf,
}: Pick<GatePorts, "membershipOf" | "windowsOf">): readonly DecisionStep[] => [
  {
    code: "membership",
    order: 200,
    check: (facts) => {
      const state = membershipOf(facts);
      return state === "active"
        ? null
        : { reason: `membership_${state}`, message: REFUSALS[state] };
    },
  },
  {
    code: "window",
    order: 300,
    check: (facts) => {
      const windows = windowsOf(facts);
      const { weekday, time } = facts.local;
      return windows.length === 0 ||
        windows.some(
          (each) =>
            each.weekday === weekday && each.from <= time && time < each.to
        )
        ? null
        : {
            reason: "outside_window",
            message: "Üyelik bu saatte giriş vermiyor.",
          };
    },
  },
];

/**
 * Rule 10: the card, the membership, its hours, the rights left, the debt, the second scan; the
 * first refusal is the answer. A debt warns, and refuses when the setting says so.
 */
const gateDecision = (facts: ScanFacts, ports: GatePorts): ChainOutcome =>
  decide(facts, gateSteps(ports), {
    entitlement: ports.entitlement,
    debt: ports.debt,
    repeatSec: ports.repeatSec,
  });

export type { EntryWindow, GatePorts, MembershipState };
export { gateDecision, gateSteps };

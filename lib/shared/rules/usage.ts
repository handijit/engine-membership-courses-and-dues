import {
  checkAllowance,
  effectiveExpiry,
  frozenDays,
  spanDays,
} from "@handijitcom/domain-entitlement";
import { DEFAULT_STATUS_RULES } from "@handijitcom/domain-scheduling";
import type { AttendanceStatus } from "@handijitcom/domain-scheduling";

/** A person's mark in a lesson. */
type Mark = {
  readonly status: AttendanceStatus;
  /** Whether they came to make up for another lesson. */
  readonly isMakeup?: boolean;
};

/**
 * Rule 6: who came, who came late, who stayed away without a word and who cancelled too late use
 * one right; an excuse, an illness and a cancellation in time do not, nor does making up.
 */
const usesRight = ({ status, isMakeup = false }: Mark): boolean =>
  !isMakeup && DEFAULT_STATUS_RULES[status].deducts;

/** Invariant 1: the rights left of those given, after these marks. */
const rightsLeft = (given: number, marks: readonly Mark[]): number =>
  given - marks.filter(usesRight).length;

type FreezeQuestion = {
  readonly startsOn: string;
  readonly endsOn: string;
  /** The service's quota; null is no limit. */
  readonly allowance: {
    readonly days: number | null;
    readonly count: number | null;
  };
  /** The member's other freezes. */
  readonly used: { readonly days: number; readonly count: number };
  readonly membership: {
    readonly startsOn: string;
    readonly expiresOn: string | null;
  };
};

type FreezeAnswer = {
  readonly days: number;
  readonly isOverQuota: boolean;
  /** The membership's last day after it; null stays without an end. */
  readonly expiresOn: string | null;
};

/** Rule 7: a freeze within the service's days and count puts the end off by its days. */
const freezeOf = ({
  startsOn,
  endsOn,
  allowance,
  used,
  membership,
}: FreezeQuestion): FreezeAnswer => {
  const days = spanDays(startsOn, endsOn);
  return {
    days,
    isOverQuota: checkAllowance(allowance, used, days).exceeded,
    expiresOn: effectiveExpiry(
      membership.expiresOn,
      frozenDays({ startsOn, endsOn }, membership.startsOn)
    ),
  };
};

export type { FreezeAnswer, FreezeQuestion, Mark };
export { freezeOf, rightsLeft, usesRight };

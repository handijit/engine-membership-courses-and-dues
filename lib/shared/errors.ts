import { EngineError } from "@handijitcom/engine-kit";
import type { EngineErrorCode } from "@handijitcom/engine-kit";

/**
 * The engine's own refusal codes beside engine-kit's (engine document section 5): a person twice
 * in one group at a time, a second refund of one enrolment, a gate that stays closed.
 */
type MembershipErrorCode =
  EngineErrorCode | "MEMBER_OVERLAP" | "ALREADY_REFUNDED" | "GATE_DENIED";

/** A refusal of the engine: its sentence, on the field it is about when there is one. */
const membershipError = (
  code: MembershipErrorCode,
  message: string,
  field?: string,
  details?: Readonly<Record<string, string>>
): EngineError<MembershipErrorCode> =>
  new EngineError<MembershipErrorCode>(message, code, {
    fields: field === undefined ? [] : [{ field, message }],
    ...(details === undefined ? {} : { details }),
  });

export type { MembershipErrorCode };
export { membershipError };

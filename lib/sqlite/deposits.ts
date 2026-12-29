import type { Kurus } from "@handijitcom/decimal";
import type {
  Deposit,
  DepositEventId,
  DepositId,
} from "@handijitcom/domain-treasury";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";
import type { PayMethod } from "@handijitcom/engine-membership-courses-and-dues";

import type { Accepted } from "./input";
import { ACCOUNT_TYPE } from "./services";
import type { MembershipWorld } from "./world";

/** Money held for what may break or not come back; never a payment of a debt. */
type HeldDeposit = {
  readonly id: string;
  readonly account: string;
  readonly name: string;
  readonly on: string;
  readonly amount: number;
  readonly remaining: number;
  readonly note: string | null;
  readonly status: Deposit["status"];
  readonly events: readonly {
    readonly id: string;
    readonly kind: string;
    readonly on: string;
    readonly amount: number;
    readonly movement: string | null;
    readonly note: string | null;
    readonly canTakeBack: boolean;
  }[];
};

type Deposits = {
  readonly receive: (given: {
    readonly account: string;
    readonly amount: number;
    readonly method: PayMethod;
    readonly note: string | null;
  }) => { readonly id: string; readonly movement: string };
  readonly refund: (given: {
    readonly deposit: string;
    readonly amount: number;
    readonly method: PayMethod;
    readonly note: string | null;
    readonly accept: readonly Accepted[];
  }) => { readonly movement: string };
  /** Undoes one of its events: the receipt of it, or a refund. */
  readonly reverse: (event: string, reason: string) => void;
  /** An account's, else every one still held. */
  readonly list: (account?: string) => readonly HeldDeposit[];
};

const createDeposits = ({
  clock,
  services: { party, treasury },
}: Pick<MembershipWorld, "clock" | "services">): Deposits => {
  const nameOf = (account: string): string => {
    const found = party.accounts.get(account as never);
    if (found === null)
      throw membershipError(
        "NOT_FOUND",
        "Kayıt bulunamadı; silinmiş olabilir."
      );
    return found.kind === "person"
      ? (party.contacts.get(found.contactId)?.name as string)
      : found.name;
  };
  return {
    receive: ({ account, amount, method, note }) => {
      const { deposit } = treasury.receiveDeposit({
        kind: "deposit",
        accountId: treasury.accountFor({ method }).id,
        amount: amount as Kurus,
        date: clock.today(),
        method,
        // Not on the account: what is held is no payment, and no debt is closed with it.
        sourceType: ACCOUNT_TYPE,
        sourceId: account,
        partyName: nameOf(account),
        note,
      });
      return { id: deposit.id, movement: deposit.movementId };
    },
    refund: ({ deposit, amount, method, note, accept }) => {
      const { events } = treasury.refundDeposit(deposit as DepositId, {
        accountId: treasury.accountFor({ method }).id,
        amount: amount as Kurus,
        date: clock.today(),
        method,
        note,
        accept,
      });
      return {
        movement: events
          .filter(({ kind }) => kind === "refund")
          .map(({ movementId }) => movementId)
          .at(-1) as string,
      };
    },
    reverse: (event, reason) => {
      treasury.reverseDepositEvent(event as DepositEventId, { reason });
    },
    list: (account) =>
      treasury
        .listDeposits(
          account === undefined
            ? { status: "open" }
            : { sourceType: ACCOUNT_TYPE, sourceId: account }
        )
        .map((deposit) => {
          const { events } = treasury.getDeposit(deposit.id);
          const undone = new Set(events.map(({ reverses }) => reverses));
          return {
            id: deposit.id,
            account: deposit.sourceId as string,
            name: deposit.partyName as string,
            on: deposit.date,
            amount: deposit.amount,
            remaining: deposit.remaining,
            note: deposit.note,
            status: deposit.status,
            events: events.map((event) => ({
              id: event.id,
              kind: event.kind,
              on: event.date,
              amount: event.amount,
              movement: event.movementId,
              note: event.note,
              canTakeBack:
                event.reverses === null &&
                !undone.has(event.id) &&
                (event.kind !== "received" ||
                  deposit.remaining === deposit.amount),
            })),
          };
        }),
  };
};

export type { Deposits, HeldDeposit };
export { createDeposits };

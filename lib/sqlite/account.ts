import { BILLING_SCHEDULE_MOVEMENT_KINDS } from "@handijitcom/domain-billing-schedule";
import { daysBetween } from "@handijitcom/date";
import type { AccountId, CustomerStatement } from "@handijitcom/domain-party";
import { movementLabel } from "@handijitcom/domain-party";
import { customerStatement } from "@handijitcom/domain-party/sqlite";

import type { MembershipWorld } from "./world";

/** An open debt of an account, oldest first. */
type OpenDebt = {
  readonly movement: string;
  readonly label: string;
  readonly date: string;
  /** The day it is to be paid by; one written without a day is due the day it was born. */
  readonly dueOn: string;
  readonly open: number;
  readonly isDue: boolean;
  readonly isOverdue: boolean;
};

/** An account now (Güncel borç). */
type AccountState = {
  readonly balance: number;
  readonly overdue: number;
  /** The earliest day a debt still open was to be paid by; null when none is late. */
  readonly dueDate: string | null;
  readonly overdueDays: number;
  readonly lastPayment: string | null;
};

/** The accounts (ORTAK section 17) as the engine's modules read them. */
type Accounts = {
  readonly state: (accountId: string) => AccountState;
  readonly openDebts: (accountId: string) => readonly OpenDebt[];
  readonly statement: (
    accountId: string,
    range?: { readonly from?: string; readonly to?: string }
  ) => CustomerStatement;
  /**
   * Rule 4: what was paid closes the oldest debts, an advance the ones written after it. Called
   * after every write that adds a debt or a payment to an account, or joins two accounts.
   */
  readonly settle: (accountId: string) => void;
};

/** The day of an account's last payment (`a`: the account), as SQL. */
const LAST_PAYMENT = `(SELECT MAX(m.date) FROM party_movement m WHERE m.account_id = a.id
  AND m.side = 'credit' AND m.kind = 'collection' AND m.reversal_of IS NULL AND m.reversed_by IS NULL)`;

/** A debt of dues is late from its charge's own day (party's `terms`), as every list judges it. */
const DUE_BY = "terms";

const createAccounts = ({
  clock,
  data,
  services: { party },
}: Pick<MembershipWorld, "clock" | "data" | "services">): Accounts => {
  const { ledger } = party;
  const openDebts: Accounts["openDebts"] = (accountId) => {
    const today = clock.today();
    return ledger
      .openDebts({ accountId: accountId as AccountId, today })
      .map(({ movement, dueOn }) => {
        // The day put off to, else the charge's own (`dueBy: "terms"`).
        const day = dueOn ?? movement.dueDate;
        return {
          movement: movement.id,
          label: movement.description || movementLabel(movement),
          date: movement.date,
          dueOn: day,
          open: movement.openAmount,
          isDue: day <= today,
          isOverdue: day < today,
        };
      });
  };
  return {
    openDebts,
    state: (accountId) => {
      const late = openDebts(accountId).filter(({ isOverdue }) => isOverdue);
      const dueDate = late.map(({ dueOn }) => dueOn).sort()[0] ?? null;
      return {
        balance: ledger.balance(accountId as AccountId).balance,
        overdue: late.reduce((sum, debt) => sum + debt.open, 0),
        dueDate,
        overdueDays: dueDate === null ? 0 : daysBetween(dueDate, clock.today()),
        lastPayment: (
          data.db
            .prepare(
              `SELECT ${LAST_PAYMENT} AS day FROM party_account a WHERE a.id = ?`
            )
            .get(accountId) as { day: string | null }
        ).day,
      };
    },
    settle: (accountId) => {
      ledger.autoAllocate(accountId as AccountId);
    },
    statement: (accountId, range = {}) => {
      const statement = customerStatement(
        { ledger, sources: new Map() },
        accountId as AccountId,
        range
      );
      // A debt goes by what it is for; a reference alone ("2026-12") says nothing to who pays.
      const said = new Map(
        (
          data.db
            .prepare(
              `SELECT id, description FROM party_movement WHERE account_id = ? AND description <> ''
                 AND kind IN (SELECT value FROM json_each(?))`
            )
            .all(
              accountId,
              JSON.stringify(BILLING_SCHEDULE_MOVEMENT_KINDS)
            ) as {
            id: string;
            description: string;
          }[]
        ).map(({ id, description }) => [id, description])
      );
      return {
        ...statement,
        rows: statement.rows.map((row) => ({
          ...row,
          label: said.get(row.id) ?? row.label,
        })),
      };
    },
  };
};

export type { Accounts, AccountState, OpenDebt };
export { createAccounts, DUE_BY, LAST_PAYMENT };

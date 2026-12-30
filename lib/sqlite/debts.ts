import type { MovementId } from "@handijitcom/domain-party";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";

import { RUN_TYPE } from "./allocation";
import { debtLabel } from "./rows";
import type { MembershipWorld } from "./world";

/** What a debt can be put right in. */
type DebtTerms = { readonly amount: number; readonly dueOn: string };
/** A debt as its row opens it. */
type DebtView = DebtTerms & {
  readonly movement: string;
  /** The charge that wrote it; null for the debt from before the program. */
  readonly accrual: string | null;
  readonly label: string;
  readonly open: number;
  /** Nothing of it was paid and it stands alone: its amount can be put right. */
  readonly isOpenWhole: boolean;
};
type Debts = {
  /**
   * The debt as it is now, found by its charge or by any movement of it: the first one, the one that
   * took it off, the one it was written again as. Null once it is deleted.
   */
  readonly now: (debt: string) => DebtView | null;
  /** The last charge of a debt `now` found deleted. */
  readonly deleted: (debt: string) => string;
  /** The movements of an account that open a debt of its own: none of a plan, a sharing or a refund. */
  readonly movementsOf: (account: string) => ReadonlySet<string>;
  readonly isOpenWhole: (movement: string, open: number) => boolean;
};

/** What a debt put right is written again under, so that each of its movements finds it. */
const debtKey = ({
  id,
  key,
}: {
  readonly id: string;
  readonly key: string | null;
}): string => key ?? `debt:${id}`;
const KEY = "COALESCE(r.accrual_key, 'debt:' || r.id)";
/** A debt of its own (`r`): one written in the parts of something else goes by that one's way. */
const OWN = `r.plan_id IS NULL AND COALESCE(r.accrual_key, '') NOT LIKE 'refund:%' AND r.source_type IS NOT '${RUN_TYPE}'`;

const createDebts = (
  data: MembershipWorld["data"],
  party: MembershipWorld["services"]["party"]
): Debts => {
  /** The newest writing of a debt: the live one, else the last one taken off. */
  const newestOf = (
    debt: string
  ):
    | { readonly id: string; readonly movement: string; readonly live: number }
    | undefined =>
    data.db
      .prepare(
        `SELECT l.id, l.party_movement_id AS movement, l.reversed_by IS NULL AS live FROM billingschedule_accrual a
         JOIN billingschedule_accrual r ON r.id = COALESCE(a.reversal_of, a.id)
         JOIN billingschedule_accrual l ON l.reversal_of IS NULL AND (l.id = r.id OR l.accrual_key = ${KEY})
         WHERE a.id = ?1 OR a.party_movement_id = ?1 ORDER BY live DESC, l.rowid DESC LIMIT 1`
      )
      .get(debt) as { id: string; movement: string; live: number } | undefined;
  const isOpenWhole: Debts["isOpenWhole"] = (movement, open) =>
    data.db
      .prepare(
        `SELECT 1 FROM billingschedule_accrual r WHERE r.party_movement_id = ? AND r.amount = ? AND ${OWN}
           AND NOT EXISTS (SELECT 1 FROM billingschedule_charge h WHERE h.accrual_id = r.id AND h.kind = 'late')`
      )
      .get(movement, open) !== undefined;
  return {
    now: (debt) => {
      const newest = newestOf(debt);
      if (newest?.live === 0) return null;
      const movement = party.ledger.get(
        (newest?.movement ?? debt) as MovementId
      );
      if (movement === null)
        throw membershipError("NOT_FOUND", "Borç satırı bulunamadı.");
      const { dueOn } = data.db
        .prepare(
          `SELECT COALESCE(d.due_on, m.due_date) AS dueOn FROM party_movement m
           LEFT JOIN party_item_due d ON d.movement_id = m.id AND d.deleted_at IS NULL WHERE m.id = ?`
        )
        .get(movement.id) as { dueOn: string };
      return {
        movement: movement.id,
        accrual: newest?.id ?? null,
        label: debtLabel(movement),
        amount: movement.amount,
        dueOn,
        open: movement.openAmount,
        isOpenWhole: isOpenWhole(movement.id, movement.openAmount),
      };
    },
    deleted: (debt) => (newestOf(debt) as { id: string }).id,
    movementsOf: (account) =>
      new Set(
        (
          data.db
            .prepare(
              `SELECT a.party_movement_id AS movement FROM billingschedule_accrual a
               JOIN billingschedule_accrual r ON r.id = COALESCE(a.reversal_of, a.id)
               WHERE a.account_id = ? AND r.side = 'debit' AND ${OWN}
                 AND EXISTS (SELECT 1 FROM billingschedule_accrual l WHERE l.reversal_of IS NULL AND l.reversed_by IS NULL
                   AND (l.id = r.id OR l.accrual_key = ${KEY}))`
            )
            .all(account) as { movement: string }[]
        ).map(({ movement }) => movement)
      ),
    isOpenWhole,
  };
};

export type { Debts, DebtTerms, DebtView };
export { createDebts, debtKey };

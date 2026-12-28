import type { DataContext } from "@handijitcom/data/sqlite";

import { ENROLLMENT_TYPE } from "./dues";

/** What a charge written by hand for somebody is written about: the person, on whichever account it stands. */
const PERSON_TYPE = "party.contact";

/**
 * Whom a charge (`r`: billingschedule_accrual) is for, as SQL: the one enrolled, or the one it was
 * written for by hand; a late charge is of whom its debt is. Null: it is the account's own.
 */
const WHOSE = `(SELECT CASE x.source_type WHEN '${PERSON_TYPE}' THEN x.source_id
    WHEN '${ENROLLMENT_TYPE}' THEN (SELECT e.contact_id FROM membership_enrollment e WHERE e.id = x.source_id) END
  FROM billingschedule_accrual x WHERE x.id = COALESCE((SELECT h.base_id FROM billingschedule_charge h
    WHERE h.accrual_id = r.id AND h.kind = 'late'), r.id))`;

/**
 * What a person (`contact`) owes on these accounts (`accounts`: an SQL set of ids), as SQL: all of
 * their own account, and of another's what is written for them; `until`: only what is due by then.
 */
const openForSql = (
  accounts: string,
  contact: string,
  until?: string
): string =>
  `COALESCE((SELECT SUM(i.open_amount) FROM party_open_item i JOIN party_account k ON k.id = i.account_id
      LEFT JOIN billingschedule_accrual r ON r.party_movement_id = i.movement_id
    WHERE i.account_id IN (${accounts}) AND i.side = 'debit'${until === undefined ? "" : ` AND i.due_date <= ${until}`}
      AND (k.contact_id = ${contact} OR ${WHOSE} = ${contact})), 0)`;

type Whose = { readonly contact: string; readonly name: string };

/** Whom each of these debts of the ledger is for; one that is nobody's is left out. */
const whoseOf = (
  { db }: Pick<DataContext, "db">,
  movements: readonly string[]
): ReadonlyMap<string, Whose> =>
  new Map(
    (
      db
        .prepare(
          `SELECT w.movement, c.id AS contact, c.name FROM (SELECT r.party_movement_id AS movement, ${WHOSE} AS contact
             FROM billingschedule_accrual r WHERE r.party_movement_id IN (SELECT value FROM json_each(?))) w
           JOIN party_contact c ON c.id = w.contact`
        )
        .all(JSON.stringify(movements)) as (Whose & { movement: string })[]
    ).map(({ movement, contact, name }) => [movement, { contact, name }])
  );

export type { Whose };
export { openForSql, PERSON_TYPE, WHOSE, whoseOf };

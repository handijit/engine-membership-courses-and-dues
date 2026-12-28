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

/** How many debts a receipt names; the rest are counted. */
const NAMED_DEBTS = 4;

/** What a payment (`credit`: its row in the ledger) closed, whose first: "Ece: tam gün · Aralık 2026". */
const paidFor = (
  { db }: Pick<DataContext, "db">,
  credit: string
): string | null => {
  const closed = db
    .prepare(
      `SELECT DISTINCT d.id, d.description AS text FROM party_allocation x JOIN party_movement d ON d.id = x.debit_id
       WHERE x.credit_id = ? AND x.deleted_at IS NULL AND x.reversal_of IS NULL AND x.reversed_by IS NULL
         AND d.description <> '' ORDER BY d.due_date, d.id`
    )
    .all(credit) as { id: string; text: string }[];
  const whose = whoseOf(
    { db },
    closed.map(({ id }) => id)
  );
  const names = closed.map(({ id }) => whose.get(id)?.name);
  // A name is said once for the debts of theirs that follow each other.
  const said = closed.map(({ text }, index) => {
    const name = names[index];
    return name === undefined || name === names[index - 1]
      ? text
      : `${name}: ${text}`;
  });
  const more = said.length - NAMED_DEBTS;
  return said.length === 0
    ? null
    : [
        ...said.slice(0, NAMED_DEBTS),
        ...(more > 0 ? [`${String(more)} borç daha`] : []),
      ].join("; ");
};

export type { Whose };
export { openForSql, paidFor, PERSON_TYPE, WHOSE, whoseOf };

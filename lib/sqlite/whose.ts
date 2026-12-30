import type { DataContext } from "@handijitcom/data/sqlite";
import { DUE, dueOnSql } from "@handijitcom/engine-membership-courses-and-dues";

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
  `COALESCE((SELECT SUM(${until === undefined ? "o.open_amount" : DUE.open}) FROM ${until === undefined ? "party_open_item o" : DUE.from}
      JOIN party_account k ON k.id = o.account_id
      LEFT JOIN billingschedule_accrual r ON r.party_movement_id = o.movement_id
    WHERE o.account_id IN (${accounts}) AND o.side = 'debit'${until === undefined ? "" : ` AND ${DUE.day} <= ${until}`}
      AND (k.contact_id = ${contact} OR ${WHOSE} = ${contact})), 0)`;

/**
 * A person's (`contact`) own part of what is open on an account (`a`), as SQL: what names nobody is
 * its holder's, and what is written for a child is the child's alone.
 */
const shareSql = (contact: string): string =>
  `COALESCE((SELECT SUM(i.open_amount) FROM party_open_item i
      LEFT JOIN billingschedule_accrual r ON r.party_movement_id = i.movement_id
    WHERE i.account_id = a.id AND i.side = 'debit' AND COALESCE(${WHOSE}, a.contact_id) = ${contact}), 0)`;

/** The debts (`r`) of an enrolment (`e`: its alias), as SQL: dues by its id, a plan's by the plan. */
const ofEnrollment = (e: string): string =>
  `(r.source_type = '${ENROLLMENT_TYPE}' AND r.source_id = ${e}.id OR r.plan_id = ${e}.billing_plan_id)`;

/** Of the debts (`r`) a condition picks, those that stand. */
const standing = (debts: string): string =>
  `${debts} AND r.side = 'debit' AND r.reversal_of IS NULL AND r.reversed_by IS NULL`;

/** What money closed of these debts, as SQL: what a freeze or a discount took off was not paid. */
const paidOfSql = (debts: string): string =>
  `COALESCE((SELECT SUM(x.amount) FROM billingschedule_accrual r JOIN party_allocation x ON x.debit_id = r.party_movement_id
     AND x.deleted_at IS NULL AND x.reversal_of IS NULL AND x.reversed_by IS NULL
   WHERE ${standing(debts)} AND NOT EXISTS (SELECT 1 FROM billingschedule_accrual k
     WHERE k.party_movement_id = x.credit_id AND k.side = 'credit')), 0)`;

/** What is still to be paid of these debts, as SQL. */
const leftOfSql = (debts: string): string =>
  `COALESCE((SELECT SUM(i.open_amount) FROM billingschedule_accrual r
     JOIN party_open_item i ON i.movement_id = r.party_movement_id WHERE ${standing(debts)}), 0)`;

/** The day each of these debts of the ledger is to be paid by. */
const dueDaysOf = (
  { db }: Pick<DataContext, "db">,
  movements: readonly string[]
): ReadonlyMap<string, string> =>
  new Map(
    (
      db
        .prepare(
          `SELECT m.id AS movement, ${dueOnSql("m.id", "m.due_date")} AS dueOn FROM party_movement m
           WHERE m.id IN (SELECT value FROM json_each(?)) AND m.side = 'debit' AND m.reversal_of IS NULL`
        )
        .all(JSON.stringify(movements)) as { movement: string; dueOn: string }[]
    ).map(({ dueOn, movement }) => [movement, dueOn])
  );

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

/** The flat an account is of, the one held now first; undefined: it is of none. */
const flatOf = (
  { db }: Pick<DataContext, "db">,
  account: string | null
): { readonly code: string; readonly role: string } | undefined =>
  db
    .prepare(
      `SELECT o.code, w.role FROM asset_ownership w JOIN asset_object o ON o.id = w.object_id
       WHERE w.party_id = ? AND w.deleted_at IS NULL AND o.deleted_at IS NULL
       ORDER BY w.to_date IS NOT NULL, w.from_date DESC, w.id LIMIT 1`
    )
    .get(account) as { code: string; role: string } | undefined;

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
export {
  dueDaysOf,
  flatOf,
  leftOfSql,
  ofEnrollment,
  openForSql,
  shareSql,
  paidFor,
  paidOfSql,
  PERSON_TYPE,
  WHOSE,
  whoseOf,
};

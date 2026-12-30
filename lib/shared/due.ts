import { duePartsSql } from "@handijitcom/domain-party";

/** A debt of dues is late from its charge's own day (party's `terms`), as every list judges it. */
const DUE_BY = "terms";

const { day, join, open } = duePartsSql(DUE_BY);

/**
 * What is due and when, as SQL: the one place it is read from. `from`: the open items (`o`), a debt
 * paid in parts once for each; `day`: the day the user put it off to, else its own; `open`: what is
 * open of it, 0 for a part that is paid.
 */
const DUE = {
  from: `party_open_item o
    LEFT JOIN party_item_due d ON d.movement_id = o.movement_id AND d.deleted_at IS NULL ${join}`,
  day,
  open,
} as const;

/** The day a debt (`movement`: its id, `own`: its first day) is to be paid by, as SQL, paid or not. */
const dueOnSql = (movement: string, own: string): string =>
  `COALESCE((SELECT MIN(${day}) FROM ${DUE.from} WHERE o.movement_id = ${movement} AND ${open} > 0),
    (SELECT d.due_on FROM party_item_due d WHERE d.movement_id = ${movement} AND d.deleted_at IS NULL), ${own})`;

export { DUE, DUE_BY, dueOnSql };

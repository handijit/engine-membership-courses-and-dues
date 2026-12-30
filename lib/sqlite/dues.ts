import type {
  Accrual,
  RevenueItemId,
} from "@handijitcom/domain-billing-schedule";
import type { AccountId } from "@handijitcom/domain-party";
import {
  duesOf,
  monthLabel,
  periodIn,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  Days,
  DuesLine,
  DuesPeriod,
  FirstMonth,
} from "@handijitcom/engine-membership-courses-and-dues";

import type { MembershipWorld } from "./world";

/** What an enrolment's charges and rights are written about. */
const ENROLLMENT_TYPE = "membership.enrollment";

/** An enrolment as its charges are worked out from. */
type DuesPayer = {
  readonly id: string;
  readonly number: string;
  readonly contact: string;
  readonly account: string;
  readonly unit: string | null;
  readonly service: string;
  readonly serviceName: string;
  readonly revenueItem: string;
  readonly billing: string;
  readonly amount: number;
  readonly startsOn: string;
  readonly endsOn: string | null;
  /** How the month it began in is asked for; null: by its days. */
  readonly first: FirstMonth | null;
};

const PAYER_SQL = `SELECT e.id, e.enrollment_no AS number, e.contact_id AS contact, e.account_id AS account,
    e.unit_object_id AS unit, e.service_id AS service, s.name AS serviceName,
    s.revenue_item_id AS revenueItem, s.billing_period AS billing, e.net_amount AS amount,
    e.starts_on AS startsOn, e.ends_on AS endsOn, e.first_month AS first
  FROM membership_enrollment e JOIN membership_service s ON s.id = e.service_id
  WHERE e.deleted_at IS NULL`;

type Dues = {
  readonly payer: (enrollment: string) => DuesPayer;
  /** The stretches an enrolment is frozen in. */
  readonly frozen: (enrollment: string) => readonly Days[];
  readonly lineOf: (
    payer: DuesPayer,
    month: string,
    frozen: readonly Days[]
  ) => DuesLine | null;
  /** Writes a period's dues; a period already charged answers what is there. */
  readonly charge: (
    payer: DuesPayer,
    line: DuesLine,
    days: {
      readonly month: string;
      readonly on: string;
      readonly dueOn: string;
      /** Left out: the month, which marks the lines of a run. */
      readonly reference?: string;
    }
  ) => Accrual;
  /** Every live line of an enrolment: its plan's instalments, its dues and what was sold beside. */
  readonly accruals: (enrollment: string) => readonly Accrual[];
  /**
   * Makes the periods already charged ask only for the days that are not frozen: the difference
   * comes off as a credit, and a freeze that is shortened gives it back.
   */
  readonly recharge: (enrollment: string, on: string) => void;
};

const duesKey = (enrollment: string, from: string): string =>
  `dues:${enrollment}:${from}`;
const creditKey = (enrollment: string, from: string): string =>
  `frozen:${enrollment}:${from}`;

/** The credit of the discount given on an enrolment after it was written. */
const rebateKey = (enrollment: string): string => `rebate:${enrollment}`;

/** What of a charge (its movement) the discount given on the whole of its enrolment took off, as SQL. */
const rebateOfSql = (movement: string): string =>
  `COALESCE((SELECT SUM(x.amount) FROM party_allocation x
    JOIN billingschedule_accrual k ON k.party_movement_id = x.credit_id AND k.side = 'credit' AND k.accrual_key LIKE 'rebate:%'
  WHERE x.debit_id = ${movement} AND k.reversal_of IS NULL AND k.reversed_by IS NULL
    AND x.deleted_at IS NULL AND x.reversal_of IS NULL AND x.reversed_by IS NULL), 0)`;

const createDues = ({
  data,
  services: { billingSchedule },
}: MembershipWorld): Dues => {
  const payer: Dues["payer"] = (enrollment) =>
    data.db.prepare(`${PAYER_SQL} AND e.id = ?`).get(enrollment) as DuesPayer;
  const frozen: Dues["frozen"] = (enrollment) =>
    data.db
      .prepare(
        `SELECT starts_on AS "from", COALESCE(ended_on, ends_on) AS "to" FROM entitlement_freeze
         WHERE owner_type = '${ENROLLMENT_TYPE}' AND owner_id = ? AND status <> 'cancelled'
           AND deleted_at IS NULL ORDER BY starts_on`
      )
      .all(enrollment) as Days[];
  const lineOf: Dues["lineOf"] = (
    { billing, amount, startsOn, endsOn, first },
    month,
    stretches
  ) =>
    duesOf({
      period: billing as DuesPeriod,
      amount,
      startsOn,
      endsOn,
      first,
      month,
      frozen: stretches,
    });
  /** What a period asked for when a line was charged: a price changed since is of the next ones. */
  const priceAt = (enrollment: string, at: string, now: number): number =>
    (
      data.db
        .prepare(
          `SELECT j.value ->> '$.was' AS was FROM membership_enrollment e, json_each(e.past_json) j
           WHERE e.id = ? AND j.value ->> '$.what' = 'net_amount' AND j.value ->> '$.at' > ? ORDER BY j.key LIMIT 1`
        )
        .get(enrollment, at) as { was: number } | undefined
    )?.was ?? now;
  const accruals: Dues["accruals"] = (enrollment) =>
    (
      data.db
        .prepare(
          `SELECT id FROM billingschedule_accrual WHERE reversal_of IS NULL AND reversed_by IS NULL AND
             ((source_type = '${ENROLLMENT_TYPE}' AND source_id = ?1)
              OR plan_id = (SELECT billing_plan_id FROM membership_enrollment WHERE id = ?1))
           ORDER BY due_date, created_at, id`
        )
        .all(enrollment) as { id: Accrual["id"] }[]
    ).map(({ id }) => billingSchedule.getAccrual(id));

  return {
    payer,
    frozen,
    lineOf,
    charge: (who, line, { month, on, dueOn, reference = month }) =>
      billingSchedule.accrue({
        accountId: who.account as AccountId,
        amount: line.amount as never,
        date: on,
        dueDate: dueOn,
        key: duesKey(who.id, line.key),
        period: month,
        reference,
        sourceType: ENROLLMENT_TYPE,
        sourceId: who.id,
        revenueItemId: who.revenueItem as RevenueItemId,
        description: `${who.serviceName} · ${monthLabel(month)}`,
      }),
    accruals,
    recharge: (enrollment, on) => {
      const who = payer(enrollment);
      const stretches = frozen(enrollment);
      const lines = accruals(enrollment);
      const byKey = new Map(lines.map((line) => [line.key, line]));
      for (const charged of lines) {
        const month = charged.period;
        if (
          month === null ||
          charged.key?.startsWith(duesKey(enrollment, "")) !== true
        )
          continue;
        const { from } = periodIn({
          period: who.billing as DuesPeriod,
          startsOn: who.startsOn,
          month,
        }) as Days;
        const amount = priceAt(enrollment, charged.createdAt, who.amount);
        const wanted =
          lineOf({ ...who, amount }, month, stretches)?.amount ?? 0;
        const credit = Math.max(0, charged.amount - wanted);
        const key = creditKey(enrollment, from);
        const written = byKey.get(key);
        if ((written?.amount ?? 0) === credit) continue;
        if (written !== undefined)
          billingSchedule.reverseAccrual(written.id, "Dondurma değişti", on);
        if (credit > 0)
          billingSchedule.accrue({
            accountId: charged.accountId,
            amount: credit as never,
            side: "credit",
            date: on,
            key,
            period: month,
            sourceType: ENROLLMENT_TYPE,
            sourceId: enrollment,
            revenueItemId: charged.revenueItemId,
            description: `Dondurulan günler · ${monthLabel(month)}`,
          });
      }
    },
  };
};

export type { Dues, DuesPayer };
export {
  createDues,
  duesKey,
  ENROLLMENT_TYPE,
  PAYER_SQL,
  rebateKey,
  rebateOfSql,
};

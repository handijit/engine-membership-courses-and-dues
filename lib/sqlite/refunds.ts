import { newId } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import { addMonths, daysBetween } from "@handijitcom/date";
import type {
  Accrual,
  AccrualId,
  RevenueItemId,
} from "@handijitcom/domain-billing-schedule";
import type { AccountId } from "@handijitcom/domain-party";
import type { MovementId } from "@handijitcom/domain-treasury";
import {
  membershipError,
  periodIn,
  refundOf,
  sharedDays,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  Days,
  DuesPeriod,
  RefundAnswer,
  RefundPayout,
  RefundRegime,
} from "@handijitcom/engine-membership-courses-and-dues";

import type { Accounts } from "./account";
import type { Dues } from "./dues";
import type { Enrollments } from "./enrollment";
import type { Accepted } from "./input";
import { MEMBERSHIP_TABLE } from "./schema";
import { takeBackRow } from "./take-back";
import { usageTotal } from "./usage";
import type { Usage, UsageLine } from "./usage";
import type { MembershipWorld } from "./world";

const REFUND_TYPE = "membership.refund";

/**
 * What a refund is measured in; `amount`: nothing says how much was used (no last day, no rights,
 * no lessons), so the user says it in money.
 */
type RefundBasis = "rights" | "lesson_minutes" | "days" | "amount";

type RefundPreview = RefundAnswer & {
  readonly regime: RefundRegime;
  readonly basis: RefundBasis;
  readonly used: number;
  readonly total: number;
  readonly contract: number;
  /** Of dues: the days whose fee is counted. A period that is over is settled and is not in it. */
  readonly counted: readonly Days[];
  readonly paid: number;
  /** The meals not eaten that were not settled yet: a credit on the account, never paid out. */
  readonly absence: { readonly units: number; readonly amount: number };
  /** The half days come that were not charged yet: a debt on the account. */
  readonly halfDay: { readonly units: number; readonly amount: number };
};

/** Whether it is asked for period by period. */
const isDues = (billing: string): boolean =>
  ["monthly", "quarterly", "yearly"].includes(billing);

type Refunds = {
  /** `usedAmount`: what was used, in kuruş, where nothing else says it (`basis: "amount"`). */
  readonly preview: (
    enrollment: string,
    on: string,
    usedAmount?: number | null
  ) => RefundPreview;
  readonly cancel: (given: {
    readonly enrollment: string;
    readonly on: string;
    readonly reason: string;
    readonly payout: RefundPayout;
    readonly usedAmount?: number | null;
    readonly accept?: readonly Accepted[];
  }) => RefundPreview;
  /** The debts of the periods that began after the leaving: a paid one was given back. */
  readonly unused: (enrollment: string) => ReadonlySet<string>;
  /** Takes the cancellation back whole: the refund, the money paid out and the rights closed. */
  readonly reverse: (enrollment: string, reason: string) => void;
  /** Settles the last days of who ran out by their own end; a second run writes nothing new. */
  readonly settleEnded: () => number;
  /** The refund that stands for a cancelled enrolment. */
  readonly standing: (
    enrollment: string
  ) => Readonly<Record<string, unknown>> | null;
};

/** A stay in a group as it was before a cancellation ended it. */
type EndedStay = {
  readonly id: string;
  /** It was still to begin, and went whole. */
  readonly isGone: boolean;
  readonly to: string | null;
  readonly why: string | null;
};

const signed = ({ side, amount }: Accrual): number =>
  side === "debit" ? amount : -amount;

const createRefunds = (
  world: MembershipWorld,
  {
    accounts,
    dues,
    enrollments,
    usage,
  }: {
    readonly accounts: Accounts;
    readonly dues: Dues;
    readonly enrollments: Enrollments;
    readonly usage: Usage;
  }
): Refunds => {
  const { clock, data, services } = world;
  const { billingSchedule, entitlements, party, treasury } = services;
  const refunds = createStore(data, MEMBERSHIP_TABLE.refund);
  const events = createStore(data, MEMBERSHIP_TABLE.member_event);
  const members = createStore(data, MEMBERSHIP_TABLE.group_member);
  const rows = createStore(data, MEMBERSHIP_TABLE.enrollment);

  /** The lines a leaving member is refunded from: a plan's all, of dues the periods not over yet. */
  const linesOf = (
    enrollment: string,
    on: string
  ): {
    readonly lines: readonly Accrual[];
    readonly periods: readonly Days[];
  } => {
    const { billing, startsOn, endsOn } = dues.payer(enrollment);
    const every = dues.accruals(enrollment);
    if (!isDues(billing))
      return {
        lines: every,
        periods: endsOn === null ? [] : [{ from: startsOn, to: endsOn }],
      };
    const open = every.flatMap((line) => {
      if (line.period === null) return [];
      const period = periodIn({
        period: billing as DuesPeriod,
        startsOn,
        month: line.period,
      }) as Days;
      const active: Days = {
        from: period.from > startsOn ? period.from : startsOn,
        to: endsOn !== null && endsOn < period.to ? endsOn : period.to,
      };
      return active.to >= on ? [{ line, active }] : [];
    });
    return {
      lines: open.map(({ line }) => line),
      periods: open
        .filter(({ line }) => line.side === "debit")
        .map(({ active }) => active),
    };
  };

  /** The lessons a course had, in minutes, up to the day and in all; none planned: null. */
  const lessonsOf = (
    group: string | null,
    {
      startsOn,
      endsOn,
      on,
    }: { startsOn: string; endsOn: string | null; on: string }
  ): { used: number; total: number } | null => {
    if (group === null) return null;
    const { used, total } = data.db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN date(starts_at) <= ? THEN duration_min END), 0) AS used,
           COALESCE(SUM(duration_min), 0) AS total
         FROM scheduling_session WHERE group_type = 'membership.group' AND group_id = ?
           AND status <> 'cancelled' AND deleted_at IS NULL AND date(starts_at) >= ? AND date(starts_at) <= ?`
      )
      .get(on, group, startsOn, endsOn ?? "9999-12-31") as {
      used: number;
      total: number;
    };
    return total === 0 ? null : { used, total };
  };

  /**
   * The meals not eaten and the half days come in the month somebody leaves and in the one before
   * it, where no run has settled them. What is given back never passes what the business keeps of the same days.
   */
  const absencesOf = (
    enrollment: string,
    until: string,
    kept: number
  ): readonly {
    readonly month: string;
    readonly lines: readonly UsageLine[];
  }[] => {
    const isMonthly = dues.payer(enrollment).billing === "monthly";
    const last = until.slice(0, 7);
    let left = kept;
    return [last, addMonths(`${last}-01`, -1).slice(0, 7)].flatMap((month) => {
      const isKept = !isMonthly || month === last;
      const lines = usage.within(
        enrollment,
        month,
        usage.read({ month, enrollment, until }).get(enrollment) ?? [],
        isKept ? { most: left } : {}
      );
      if (isKept)
        left += usageTotal(lines.filter(({ kind }) => kind === "refund"));
      return lines.length === 0 ? [] : [{ month, lines }];
    });
  };
  const writeAbsences = (
    enrollment: string,
    account: string,
    months: ReturnType<typeof absencesOf>
  ): readonly string[] =>
    months.flatMap(({ month, lines }) =>
      usage.write({
        enrollment,
        account,
        month,
        lines,
        on: clock.today(),
        dueOn: clock.today(),
        isEnded: true,
      })
    );

  const preview: Refunds["preview"] = (enrollment, on, usedAmount = null) => {
    const row = enrollments.needActive(enrollment);
    const startsOn = row["starts_on"] as string;
    const endsOn = row["ends_on"] as string | null;
    const service = world.record("service").get(row["service"] as string);
    // Without a rule of the ministry the unused days go back whole, as in a subscription.
    const regime = (service?.["refund_regime"] ??
      world.definition.offer.regime ??
      "subscription") as RefundRegime;
    const { lines, periods } = linesOf(enrollment, on);
    const contract = Math.max(
      0,
      lines.reduce((sum, line) => sum + signed(line), 0)
    );
    // What money closed of the debts: a freeze's credit that closed some of them was not paid.
    const paid = lines.reduce((sum, { side, amount, partyMovementId }) => {
      const { openAmount } = party.ledger.get(partyMovementId) as {
        openAmount: number;
      };
      return sum + (side === "debit" ? 1 : -1) * (amount - openAmount);
    }, 0);
    const packages = enrollments.packages(enrollment);
    const granted = packages.reduce((sum, each) => sum + each.granted, 0);
    const lessons =
      regime === "meb"
        ? lessonsOf(row["group"] as string | null, { startsOn, endsOn, on })
        : null;
    const frozen = dues.frozen(enrollment);
    const daysOf = (until: string | null): number =>
      periods.reduce((sum, period) => {
        const part = {
          from: period.from,
          to: until !== null && until < period.to ? until : period.to,
        };
        if (part.from > part.to) return sum;
        return (
          sum +
          daysBetween(part.from, part.to) +
          1 -
          frozen.reduce((off, stretch) => off + sharedDays(part, stretch), 0)
        );
      }, 0);
    const isByRights = granted > 0 && (regime === "meb" || endsOn === null);
    const { basis, used, total } = ((): Pick<
      RefundPreview,
      "basis" | "used" | "total"
    > => {
      if (isByRights)
        return {
          basis: "rights",
          used: packages.reduce((sum, each) => sum + each.used, 0),
          total: granted,
        };
      if (lessons !== null) return { basis: "lesson_minutes", ...lessons };
      const days = daysOf(null);
      if (days > 0) return { basis: "days", used: daysOf(on), total: days };
      // Nothing counts it: before its first day none was used, from then on the user says how much.
      if (on < startsOn || contract === 0)
        return { basis: "days", used: 0, total: 1 };
      if ((usedAmount ?? 0) > contract)
        throw membershipError(
          "INVALID",
          "Kullanılan kısım ücretten çok olamaz.",
          "usedAmount"
        );
      return { basis: "amount", used: usedAmount ?? 0, total: contract };
    })();
    const discount =
      (row["list_price"] as number) - (row["net_amount"] as number);
    const answer = refundOf({
      regime,
      contract,
      paid,
      used,
      total,
      leftOn: on,
      ...(discount > 0 && endsOn !== null
        ? {
            commitment: {
              usedDiscount: Math.round((discount * used) / total),
              remainingFee: contract - Math.round((contract * used) / total),
            },
          }
        : {}),
    });
    const missed = absencesOf(enrollment, on, answer.kept).flatMap(
      ({ lines: each }) => each
    );
    const sumOf = (which: UsageLine["kind"]): RefundPreview["absence"] =>
      missed
        .filter(({ kind }) => kind === which)
        .reduce(
          (sum, { settled, settledUnits, unitAmount, units }) => ({
            units: sum.units + units - settledUnits,
            amount: sum.amount + units * unitAmount - settled,
          }),
          { units: 0, amount: 0 }
        );
    return {
      regime,
      counted: isDues(dues.payer(enrollment).billing) ? periods : [],
      basis,
      used,
      total,
      contract,
      paid,
      absence: sumOf("refund"),
      halfDay: sumOf("charge"),
      ...answer,
    };
  };

  /** A stay the cancellation ended, as it was; one the user changed since stays as they left it. */
  const putBack = ({ id, isGone, to, why }: EndedStay, on: string): void => {
    // A stay is never erased, only marked as removed: it is there.
    const stay = members.get(id, { deleted: true }) as Record<string, unknown>;
    const isAsLeft = isGone
      ? stay["deleted_at"] !== null
      : stay["deleted_at"] === null && stay["ends_on"] === on;
    const isTaken = members
      .list({
        where:
          "contact_id = ? AND group_id = ? AND makeup = 0 AND id <> ? AND starts_on > ?",
        params: [
          stay["contact_id"] as string,
          stay["group_id"] as string,
          id,
          on,
        ],
      })
      .some(({ starts_on: from }) => to === null || (from as string) <= to);
    if (!isAsLeft || isTaken) return;
    if (isGone) members.restore(id, stay["version"] as number);
    else
      members.update(id, stay["version"] as number, {
        ends_on: to,
        reason: why,
      });
  };

  const standing: Refunds["standing"] = (enrollment) =>
    refunds.list({
      where: "enrollment_id = ? AND reversed_by IS NULL",
      params: [enrollment],
    })[0] ?? null;

  const unused: Refunds["unused"] = (enrollment) => {
    const refund = standing(enrollment);
    const { billing, startsOn } = dues.payer(enrollment);
    if (refund === null || !isDues(billing)) return new Set();
    return new Set(
      dues.accruals(enrollment).flatMap(({ id, period }) => {
        if (period === null) return [];
        const { from } = periodIn({
          period: billing as DuesPeriod,
          startsOn,
          month: period,
        }) as Days;
        return from > (refund["refund_on"] as string) ? [id] : [];
      })
    );
  };

  return {
    preview,
    standing,
    unused,
    settleEnded: () => {
      let count = 0;
      for (const { enrollment, account, endsOn } of usage.ended()) {
        const months = absencesOf(enrollment, endsOn, Number.POSITIVE_INFINITY);
        if (months.length === 0) continue;
        writeAbsences(enrollment, account, months);
        accounts.settle(account);
        count += 1;
      }
      return count;
    },
    cancel: ({
      enrollment,
      on,
      reason,
      payout,
      usedAmount = null,
      accept = [],
    }) => {
      if (on > clock.today())
        throw membershipError(
          "INVALID",
          "Ayrılış günü bugünden sonra olamaz.",
          "on"
        );
      if (standing(enrollment) !== null)
        throw membershipError(
          "ALREADY_REFUNDED",
          "Bu kayıt iptal edilmiş, iadesi yazılmış."
        );
      const row = enrollments.needActive(enrollment);
      const account = row["account"] as AccountId;
      const answer = preview(enrollment, on, usedAmount);
      if (answer.basis === "amount" && usedAmount === null)
        throw membershipError(
          "INVALID",
          "Bu kaydın bitişi yok. Kullanılan kısmın tutarını yazın; hiç kullanılmadıysa 0 yazın.",
          "usedAmount"
        );
      const { lines } = linesOf(enrollment, on);
      const { contract, kept, refund, paid } = answer;
      const today = clock.today();
      let cash: string | null = null;
      const absences = absencesOf(enrollment, on, kept);
      const isPaidOut = refund > 0 && payout !== "credit_left";
      const debts = lines.filter(({ side }) => side === "debit");
      const refundId = newId();
      const ended = members.list({
        where: "enrollment_id = ? AND (ends_on IS NULL OR ends_on > ?)",
        params: [enrollment, on],
      });
      if (contract > kept) {
        const { partyMovementId } = billingSchedule.accrue({
          accountId: account,
          amount: (contract - kept) as never,
          side: "credit",
          date: today,
          key: `refund:${refundId}`,
          sourceType: REFUND_TYPE,
          sourceId: refundId,
          revenueItemId: dues.payer(enrollment).revenueItem as RevenueItemId,
          description: `${row["service_name"] as string} · iptal`,
        });
        // The credit first closes what is still owed of this enrolment, the last instalment first:
        // what is kept stays due on its own day.
        let left = contract - kept;
        for (const debt of [...debts].reverse()) {
          const part = Math.min(left, debt.openAmount as number);
          if (part === 0) continue;
          party.ledger.allocate(
            debt.partyMovementId,
            partyMovementId,
            part as never
          );
          left -= part;
        }
        if (isPaidOut) {
          const method = payout;
          const paidOut = party.ledger.pay({
            accountId: account,
            date: today,
            amount: refund as never,
            cashAccountId: treasury.accountFor({ method }).id,
            method,
            description: `${row["service_name"] as string} · ücret iadesi`,
            allocate: "none",
            accept: [...accept],
          });
          cash = paidOut.cash.sourceId;
          if (left > 0)
            party.ledger.allocate(
              paidOut.movement.id,
              partyMovementId,
              Math.min(left, refund) as never
            );
        }
      }
      refunds.insert({
        id: refundId,
        absences: writeAbsences(enrollment, account, absences),
        enrollment_id: enrollment,
        refund_on: on,
        basis: `${answer.regime}:${answer.basis}`,
        net_amount: contract,
        non_refundable: answer.nonRefundable,
        earned: answer.earned,
        deduction: answer.deduction,
        kept,
        paid,
        refund_amount: paid - kept,
        used: answer.used,
        total: answer.total,
        payout: refund === 0 ? "none" : payout,
        treasury_movement_id: cash,
        stays: ended.map(
          ({ id, starts_on: from, ends_on: to, reason: why }) => ({
            id,
            isGone: (from as string) > on,
            to,
            why,
          })
        ),
        reason,
      });
      for (const each of enrollments.packages(enrollment))
        entitlements.packages.close(each.id, {
          reason,
          sourceType: REFUND_TYPE,
          sourceId: refundId,
        });
      rows.update(enrollment, row.version as number, {
        status: "cancelled",
        end_reason: reason,
      });
      for (const stay of ended) {
        if ((stay["starts_on"] as string) > on)
          members.remove(stay["id"] as string, stay["version"] as number);
        else
          members.update(stay["id"] as string, stay["version"] as number, {
            ends_on: on,
            reason,
          });
      }
      events.insert({
        contact_id: row["contact"],
        enrollment_id: enrollment,
        kind: "leave",
        occurred_on: on,
        reason,
      });
      accounts.settle(account);
      return answer;
    },
    reverse: (enrollment, reason) => {
      const row = enrollments.need(enrollment);
      const refund = standing(enrollment);
      if (row["state"] !== "cancelled" || refund === null)
        throw membershipError("WRONG_STATUS", "Bu kayıt iptal edilmemiş.");
      const refundId = refund["id"] as string;
      const cash = refund["treasury_movement_id"] as string | null;
      if (cash !== null) treasury.takeBack(cash as MovementId, { reason });
      for (const credit of billingSchedule.listAccruals({
        sourceType: REFUND_TYPE,
        sourceId: refundId,
      }).rows)
        billingSchedule.reverseAccrual(credit.id, reason, clock.today());
      for (const credit of JSON.parse(
        refund["absences"] as string
      ) as readonly AccrualId[])
        billingSchedule.reverseAccrual(credit, reason, clock.today());
      // The marks corrected since: the enrolment goes on, and its next dues settle them.
      usage.takeBack(
        enrollment,
        { since: refund["created_at"] as string },
        reason
      );
      for (const each of enrollments.packages(enrollment)) {
        const [closing] = entitlements.ledger.list({
          packageId: each.id,
          kinds: ["close"],
          sourceType: REFUND_TYPE,
          sourceId: refundId,
        });
        entitlements.ledger.reverse(
          (closing as NonNullable<typeof closing>).id,
          { reason }
        );
      }
      takeBackRow(data, "refund", refundId);
      const [left] = events.list({
        where: "enrollment_id = ? AND kind = 'leave' AND reversed_by IS NULL",
        params: [enrollment],
      });
      takeBackRow(data, "member_event", (left as { id: string }).id);
      rows.update(enrollment, row.version as number, {
        status: "active",
        end_reason: null,
      });
      for (const stay of JSON.parse(
        refund["stays"] as string
      ) as readonly EndedStay[])
        putBack(stay, refund["refund_on"] as string);
      world.hooks.events.emit({
        type: "membership.enrollment.resumed",
        enrollment,
        contactId: row["contact"] as string,
        since: refund["created_at"] as string,
      });
      accounts.settle(row["account"] as string);
    },
  };
};

export type { RefundBasis, RefundPreview, Refunds };
export { createRefunds, REFUND_TYPE };

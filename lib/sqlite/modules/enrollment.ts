import type { Discount } from "@handijitcom/app-kit";
import type { PlanId } from "@handijitcom/domain-billing-schedule";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  ENROLLMENT,
  FIRST_MONTHS,
  isPhoneOrEmpty,
  PHONE_PROBLEM,
} from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import type { Dues } from "../dues";
import { ENROLLMENT_TYPE } from "../dues";
import type { Enrollments } from "../enrollment";
import { accept, day, id, nothing, reason } from "../input";
import { UNIT_TYPE } from "../hooks";
import type { Rebates } from "../rebate";
import type { Refunds } from "../refunds";
import { CONTACT_TYPE } from "../services";
import { dueDaysOf } from "../whose";
import type { MembershipWorld } from "../world";

const person = z.union([
  z.object({ id }),
  z.object({
    name: z.string().trim().min(1, "Adını yazın.").max(200),
    phone: z
      .string()
      .trim()
      .max(40)
      // The card's store takes any text and shows only what can be dialled.
      .refine(isPhoneOrEmpty, PHONE_PROBLEM)
      .nullable()
      .default(null),
    birthDate: day.nullable().default(null),
    nationalId: z.string().trim().max(20).nullable().default(null),
  }),
]);
const amount = z.number().int().min(0).max(100_000_000_000);
/** A part of a price, in hundredths of a percent. */
const rate = z.number().int().min(1).max(10_000);
/** How a month begun in its middle is asked for. */
const firstMonth = z.enum(FIRST_MONTHS).default("days");
const count = z.number().int().min(1).max(3660);
/** What was used of an enrolment nothing counts, as the user says it. */
const usedAmount = amount.nullable().default(null);

/** `enrollment`: who takes what, from when to when, at which price; its freezing and its end. */
const enrollmentModule = (
  world: MembershipWorld,
  {
    dues,
    enrollments,
    rebates,
    refunds,
  }: {
    readonly dues: Dues;
    readonly enrollments: Enrollments;
    readonly rebates: Rebates;
    readonly refunds: Refunds;
  }
): OperationTable => {
  const { bridge, clock, data, hooks, operations, program, services } = world;
  const enrolled = (where: string, target: string): boolean =>
    data.db
      .prepare(
        `SELECT 1 FROM membership_enrollment WHERE ${where} AND deleted_at IS NULL`
      )
      .get(target) !== undefined;
  hooks.inUse.push((type, target) =>
    type === CONTACT_TYPE && enrolled("contact_id = ?", target)
      ? "Kaydı olan kişi silinmez; durumunu “Ayrıldı” yapın."
      : null
  );
  // One that ended was of an owner or a tenant of the flat, whose own row keeps the flat.
  hooks.inUse.push((type, target) =>
    type === UNIT_TYPE &&
    enrolled("unit_object_id = ? AND status IN ('active','frozen')", target)
      ? `Aidat kaydı olan ${program.lower("unit")} silinmez.`
      : null
  );
  // Who is to be asked whether they go on: one line each, the list behind it.
  hooks.waiting.push(() =>
    (
      [
        ["ending", "kaydın bitmesine bir haftadan az kaldı"],
        ...(world.program.face().hasRights
          ? ([["low", "kaydın hakkı azaldı"]] as const)
          : []),
      ] as const
    ).flatMap(([filter, text]) => {
      const { total } = enrollments.record.list({
        search: "",
        filters: { [filter]: true },
        sort: { field: "ends_on", direction: "asc" },
        offset: 0,
        limit: 1,
      });
      return total === 0
        ? []
        : [
            {
              id: filter,
              text: `${String(total)} ${text}`,
              detail: "Yenileyip yenilemeyeceğini sorun",
              contact: null,
              enrollments: filter,
            },
          ];
    })
  );
  /** What of a debt a credit written by the program closed, and not a payment. */
  const takenOff = (movement: string): number =>
    (
      data.db
        .prepare(
          `SELECT COALESCE(SUM(x.amount), 0) AS n FROM party_allocation x
             JOIN billingschedule_accrual c ON c.party_movement_id = x.credit_id
           WHERE x.debit_id = ? AND x.deleted_at IS NULL AND x.reversal_of IS NULL AND x.reversed_by IS NULL`
        )
        .get(movement) as { n: number }
    ).n;
  return {
    ...bridge(ENROLLMENT.id, enrollments.record),
    ...operationTable(operations, "enrollment", {
      "enrollment.detail": operation({
        input: z.object({ enrollment: id }),
        run: ({ enrollment }) => {
          const row = enrollments.need(enrollment);
          const plan = row["billing_plan"] as PlanId | null;
          const unused = refunds.unused(enrollment);
          const lines = dues.accruals(enrollment);
          const dueOf = dueDaysOf(
            data,
            lines.map(({ partyMovementId }) => partyMovementId)
          );
          return {
            row,
            hasPlan: plan !== null,
            lines: lines.map((line) => ({
              id: line.id,
              movement: line.partyMovementId,
              label: line.description as string,
              isUnused: unused.has(line.id),
              date: line.date,
              dueOn: dueOf.get(line.partyMovementId) ?? line.dueDate,
              amount: line.side === "debit" ? line.amount : -line.amount,
              open: line.side === "debit" ? line.openAmount : 0,
              takenOff:
                line.side === "debit" ? takenOff(line.partyMovementId) : 0,
            })),
            rights: enrollments.packages(enrollment),
            freezes: enrollments.freezes(enrollment),
            discounts: services.promotions
              .applied({ type: ENROLLMENT_TYPE, id: enrollment })
              .map(({ ruleId, ruleName, amount: off }) => ({
                id: ruleId,
                name: ruleName,
                amount: off,
              })),
            refund: refunds.standing(enrollment),
            events: enrollments.history(enrollment),
          };
        },
      }),
      "enrollment.wizard.submit": operation({
        input: z.object({
          person,
          guardian: person.nullable().default(null),
          service: id,
          group: id.nullable().default(null),
          startsOn: day,
          endsOn: day.nullable().default(null),
          discounts: z.array(id).max(20).default([]),
          agreed: amount.nullable().default(null),
          downPayment: amount.default(0),
          installments: z.number().int().min(1).max(60).default(1),
          firstDueOn: day.optional(),
          hasContract: z.boolean().default(true),
          isSure: z.boolean().default(false),
          isFirstCharged: z.boolean().default(true),
          firstMonth,
        }),
        write: true,
        run: ({ firstDueOn, ...given }) =>
          enrollments.submit({
            ...given,
            firstDueOn: firstDueOn ?? clock.today(),
          }),
      }),
      "enrollment.units.enroll": operation({
        input: z.object({
          service: id,
          units: z.array(id).max(5000).nullable().default(null),
          startsOn: day,
          firstMonth,
          discounts: z
            .array(z.object({ unit: id, pct2: rate }))
            .max(5000)
            .default([]),
        }),
        write: true,
        run: enrollments.enrolUnits,
      }),
      "enrollment.units.without": operation({
        input: z.object({ service: id, startsOn: day }),
        run: enrollments.unitsWithout,
      }),
      "enrollment.units.discount": operation({
        input: z.object({ enrollment: id, pct2: rate.nullable() }),
        write: true,
        run: (given) => {
          enrollments.discountUnit(given);
          return enrollments.need(given.enrollment);
        },
      }),
      "enrollment.discount": operation({
        input: z.object({
          enrollment: id,
          discount: z
            .union([z.object({ amount: amount.min(1) }), z.object({ rate })])
            .nullable(),
          isSure: z.boolean().default(false),
        }),
        write: true,
        run: ({ discount, ...given }) => {
          rebates.set({ ...given, discount: discount as Discount | null });
          return enrollments.need(given.enrollment);
        },
      }),
      "enrollment.renew": operation({
        input: z.object({
          enrollments: z.array(id).min(1).max(5000),
          startsOn: day,
        }),
        write: true,
        run: enrollments.renew,
      }),
      "enrollment.freeze": operation({
        input: z.object({
          enrollment: id,
          startsOn: day,
          endsOn: day,
          reason,
          isSure: z.boolean().default(false),
        }),
        write: true,
        run: (given) => {
          enrollments.freeze(given);
          return enrollments.need(given.enrollment);
        },
      }),
      "enrollment.freeze.end": operation({
        input: z.object({ enrollment: id, freeze: id, endsOn: day }),
        write: true,
        run: (given) => {
          enrollments.endFreeze(given);
          return enrollments.need(given.enrollment);
        },
      }),
      "enrollment.freeze.cancel": operation({
        input: z.object({ enrollment: id, freeze: id, reason }),
        write: true,
        run: (given) => {
          enrollments.cancelFreeze(given);
          return enrollments.need(given.enrollment);
        },
      }),
      "enrollment.takeBack": operation({
        input: z.object({ enrollments: z.array(id).min(1).max(5000) }),
        write: true,
        run: ({ enrollments: ids }) => {
          enrollments.takeBack(ids);
          return { count: ids.length };
        },
      }),
      "enrollment.extra.reverse": operation({
        input: z.object({ event: id, reason }),
        write: true,
        run: ({ event, reason: why }) => {
          enrollments.takeBackExtra(event, why);
          return {};
        },
      }),
      "enrollment.extend": operation({
        input: z.object({
          enrollment: id,
          days: count,
          amount: amount.default(0),
          reason,
        }),
        write: true,
        run: (given) => {
          enrollments.extend(given);
          return enrollments.need(given.enrollment);
        },
      }),
      "enrollment.addEntitlement": operation({
        input: z.object({
          enrollment: id,
          units: count,
          amount: amount.default(0),
        }),
        write: true,
        run: (given) => {
          enrollments.addEntitlement(given);
          return enrollments.need(given.enrollment);
        },
      }),
      // Run by the night and at every start: writing it twice writes nothing new.
      "enrollment.expire": operation({
        input: nothing,
        write: true,
        run: () => {
          const { entitlements } = services;
          return {
            freezes: entitlements.freezes.endDue().freezes.length,
            rights: entitlements.expire(clock.today()).movements.length,
            absences: refunds.settleEnded(),
          };
        },
      }),
      "enrollment.cancel.preview": operation({
        input: z.object({ enrollment: id, on: day, usedAmount }),
        run: ({ enrollment, on, usedAmount: used }) =>
          refunds.preview(enrollment, on, used),
      }),
      "enrollment.cancel": operation({
        input: z.object({
          enrollment: id,
          on: day,
          reason,
          payout: z.enum(["cash", "wire_transfer", "credit_left"]),
          usedAmount,
          accept,
        }),
        write: true,
        run: refunds.cancel,
      }),
      "enrollment.cancel.reverse": operation({
        input: z.object({ enrollment: id, reason }),
        write: true,
        run: ({ enrollment, reason: why }) => {
          refunds.reverse(enrollment, why);
          return enrollments.need(enrollment);
        },
      }),
    }),
  };
};

export { enrollmentModule };

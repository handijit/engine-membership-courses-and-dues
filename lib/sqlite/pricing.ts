import { addDays } from "@handijitcom/date";
import type { Evaluation } from "@handijitcom/domain-promotion";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import {
  discountInput,
  membershipError,
  paymentPlan,
  SERVICE,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { Instalment } from "@handijitcom/engine-membership-courses-and-dues";

import type { People } from "./people";
import type { MembershipWorld } from "./world";

type PriceAsk = {
  readonly service: string;
  readonly contact: string | null;
  /** Whose child a person not written yet is. */
  readonly guardian?: string | null;
  readonly on: string;
  readonly discounts?: readonly string[];
  /** The price agreed by word, in place of what the list and the discounts come to. */
  readonly agreed?: number | null;
  /** What of it is paid at once, before the instalments. */
  readonly downPayment?: number;
  readonly installments?: number;
  readonly firstDueOn?: string;
  /** People who count as enrolled beside those who are: they go on to the new period together. */
  readonly together?: ReadonlySet<string>;
};

type Price = {
  readonly service: RecordServiceRow;
  readonly list: number;
  readonly net: number;
  readonly evaluation: Evaluation;
  readonly plan: readonly Instalment[];
  /** More is taken off than MEB lets, but for the child of who works there (md. 54). */
  readonly isTight: boolean;
};

type Pricing = {
  /** A service that is there, as its record reads. */
  readonly need: (service: string) => RecordServiceRow;
  readonly price: (ask: PriceAsk) => Price;
  /** The last day an enrolment runs to when nobody says one: the service's length, else the group's period. */
  readonly lastDay: (
    service: RecordServiceRow,
    group: string | null,
    startsOn: string
  ) => string | null;
};

/** Whether dues are charged every period, by the billing run, and not once at the start. */
const isPeriodic = (service: Readonly<Record<string, unknown>>): boolean =>
  ["monthly", "quarterly", "yearly"].includes(
    service["billing_period"] as string
  );

/** The most instalments a service is sold in. */
const mostInstalments = (service: RecordServiceRow): number =>
  isPeriodic(service)
    ? 1
    : ((service["max_installments"] as number | null) ??
      (service["billing_period"] === "installments" ? 60 : 1));

const createPricing = (world: MembershipWorld, people: People): Pricing => {
  const { data, services } = world;
  const isEnrolled = (contact: string): boolean =>
    data.db
      .prepare(
        `SELECT 1 FROM membership_enrollment WHERE contact_id = ? AND status = 'active'
           AND (ends_on IS NULL OR ends_on >= ?) AND deleted_at IS NULL`
      )
      .get(contact, world.clock.today()) !== undefined;
  const need: Pricing["need"] = (service) => {
    const row = world.record(SERVICE.id).get(service);
    if (row === null)
      throw membershipError(
        "NOT_FOUND",
        "Hizmet bulunamadı; silinmiş olabilir."
      );
    return row;
  };
  const hasSibling = (
    contact: string | null,
    guardian: string | null,
    together: ReadonlySet<string> | undefined
  ) =>
    [
      ...(contact === null ? [] : people.siblings(contact)),
      ...(guardian === null
        ? []
        : people
            .bonds(guardian)
            .filter(({ kind, isTheirs }) => kind === "guardian" && !isTheirs)
            .map(({ contact: child }) => child)
            .filter((child) => child !== contact)),
    ].some((each) => together?.has(each) === true || isEnrolled(each));
  return {
    need,
    lastDay: (service, group, startsOn) => {
      const days = service["duration_days"] as number | null;
      if (days !== null) return addDays(startsOn, days - 1);
      if (group === null || isPeriodic(service)) return null;
      const period = data.db
        .prepare(
          `SELECT p.ends_on AS day FROM membership_group g JOIN membership_period p ON p.id = g.period_id WHERE g.id = ?`
        )
        .get(group) as { day: string } | undefined;
      return period === undefined || period.day < startsOn ? null : period.day;
    },
    price: ({
      service: serviceId,
      contact,
      guardian = null,
      on,
      discounts = [],
      agreed = null,
      downPayment = 0,
      installments = 1,
      firstDueOn = on,
      together,
    }) => {
      const service = need(serviceId);
      const most = mostInstalments(service);
      if (installments > most)
        throw membershipError(
          "INVALID",
          most === 1
            ? "Bu hizmette taksit yok."
            : `Bu hizmette en çok ${most} taksit olur.`,
          "installments"
        );
      const list = service["price"] as number;
      const evaluation = services.promotions.evaluate(
        discountInput({
          service: serviceId,
          listPrice: list,
          at: `${on}T12:00`,
          facts: {
            sibling: hasSibling(contact, guardian, together),
            cash:
              installments === 1 && downPayment === 0 && !isPeriodic(service),
          },
          selected: discounts,
        })
      );
      const net = agreed ?? evaluation.total;
      if (downPayment > 0 && (isPeriodic(service) || downPayment >= net))
        throw membershipError(
          "INVALID",
          isPeriodic(service)
            ? "Her ay ya da yılda bir ödenen hizmette peşinat yok."
            : "Peşinat ücretten az olmalı.",
          "downPayment"
        );
      return {
        service,
        list,
        net,
        evaluation,
        isTight: service["refund_regime"] === "meb" && (list - net) * 2 > list,
        plan: isPeriodic(service)
          ? []
          : paymentPlan(
              net,
              installments,
              firstDueOn,
              downPayment === 0 ? null : { on, amount: downPayment }
            ),
      };
    },
  };
};

export type { Price, PriceAsk, Pricing };
export { createPricing, isPeriodic, mostInstalments };

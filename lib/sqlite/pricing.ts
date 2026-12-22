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
  readonly installments?: number;
  readonly firstDueOn?: string;
};

type Price = {
  readonly service: RecordServiceRow;
  readonly list: number;
  readonly net: number;
  readonly evaluation: Evaluation;
  readonly plan: readonly Instalment[];
};

type Pricing = {
  /** A service that is there, as its record reads. */
  readonly need: (service: string) => RecordServiceRow;
  readonly price: (ask: PriceAsk) => Price;
};

/** Whether dues are charged every period, by the billing run, and not once at the start. */
const isPeriodic = (service: Readonly<Record<string, unknown>>): boolean =>
  ["monthly", "quarterly", "yearly"].includes(
    service["billing_period"] as string
  );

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
  const hasSibling = (contact: string | null, guardian: string | null) =>
    [
      ...(contact === null ? [] : people.siblings(contact)),
      ...(guardian === null
        ? []
        : people
            .bonds(guardian)
            .filter(({ kind, isTheirs }) => kind === "guardian" && !isTheirs)
            .map(({ contact: child }) => child)
            .filter((child) => child !== contact)),
    ].some(isEnrolled);
  return {
    need,
    price: ({
      service: serviceId,
      contact,
      guardian = null,
      on,
      discounts = [],
      installments = 1,
      firstDueOn = on,
    }) => {
      const service = need(serviceId);
      const most = isPeriodic(service)
        ? 1
        : ((service["max_installments"] as number | null) ??
          (service["billing_period"] === "installments" ? 60 : 1));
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
            sibling: hasSibling(contact, guardian),
            cash: installments === 1 && !isPeriodic(service),
          },
          selected: discounts,
        })
      );
      return {
        service,
        list,
        net: evaluation.total,
        evaluation,
        plan: isPeriodic(service)
          ? []
          : paymentPlan(evaluation.total, installments, firstDueOn),
      };
    },
  };
};

export type { Price, PriceAsk, Pricing };
export { createPricing, isPeriodic };

import { createSequences, createStore } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";
import type {
  PlanId,
  RevenueItemId,
} from "@handijitcom/domain-billing-schedule";
import type {
  EntitlementPackage,
  Freeze,
  Owner,
} from "@handijitcom/domain-entitlement";
import type { AccountId, ContactId } from "@handijitcom/domain-party";
import type { Rule } from "@handijitcom/domain-promotion";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  chargedAccount,
  CONTACT,
  membershipError,
  rebateText,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  FirstMonth,
  PersonRole,
} from "@handijitcom/engine-membership-courses-and-dues";

import type { Accounts } from "./account";
import type { Dues } from "./dues";
import { ENROLLMENT_TYPE, rebateKey } from "./dues";
import type { Groups } from "./groups";
import type { People } from "./people";
import { familyAccountName } from "./names";
import { isPeriodic, mostInstalments } from "./pricing";
import type { Price, Pricing } from "./pricing";
import { MEMBERSHIP_TABLE } from "./schema";
import {
  flagClause,
  rangeClause,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import { takeBackRow } from "./take-back";
import { EVERY_UNIT } from "./units";
import type { Units } from "./units";
import { leftOfSql, ofEnrollment, paidOfSql } from "./whose";
import type { MembershipWorld } from "./world";

/** A person of the wizard: one there is, or a new card. */
type PersonGiven =
  | { readonly id: string }
  | {
      readonly name: string;
      readonly phone?: string | null;
      readonly birthDate?: string | null;
      readonly nationalId?: string | null;
      readonly role?: PersonRole;
    };

type EnrollmentStart = {
  readonly service: string;
  readonly contact: string;
  readonly account: string;
  readonly group: string | null;
  readonly unit: string | null;
  readonly startsOn: string;
  /** Null: the service's own length says it. */
  readonly endsOn: string | null;
  readonly price: Price;
  /** What a flat's dues are lowered by. */
  readonly discount?: number | null;
  readonly hasContract: boolean;
  readonly isSure: boolean;
  /** Dues are charged for the first month at once, not with the month's run. */
  readonly isFirstCharged: boolean;
  /** How a month begun in its middle is asked for, now or by the month's run; default by its days. */
  readonly firstMonth?: FirstMonth;
  readonly source?: { readonly type: string; readonly id: string };
};

type WizardSubmit = {
  readonly person: PersonGiven;
  readonly guardian: PersonGiven | null;
  readonly service: string;
  readonly group: string | null;
  readonly startsOn: string;
  readonly endsOn: string | null;
  readonly discounts: readonly string[];
  /** The price agreed by word; null: the list's, less the discounts. */
  readonly agreed: number | null;
  readonly downPayment: number;
  readonly installments: number;
  readonly firstDueOn: string;
  readonly hasContract: boolean;
  readonly isSure: boolean;
  readonly isFirstCharged: boolean;
  readonly firstMonth?: FirstMonth;
  readonly source?: { readonly type: string; readonly id: string };
};

type Enrolled = {
  readonly enrollment: string;
  readonly contact: string;
  readonly account: string;
};

/** What a flat's dues are lowered by, in hundredths of a percent. */
type FlatDiscount = { readonly unit: string; readonly pct2: number };

type Enrollments = {
  readonly record: RecordService;
  readonly need: (id: string) => RecordServiceRow;
  /** Refuses an enrolment that was cancelled. */
  readonly needActive: (id: string) => RecordServiceRow;
  readonly packages: (id: string) => readonly EntitlementPackage[];
  readonly freezes: (id: string) => readonly Freeze[];
  /** Sets columns of an enrolment's row. */
  readonly put: (
    id: string,
    columns: Readonly<Record<string, unknown>>
  ) => void;
  readonly submit: (given: WizardSubmit) => Enrolled;
  readonly renew: (given: {
    readonly enrollments: readonly string[];
    readonly startsOn: string;
  }) => readonly Enrolled[];
  /** Writes the enrolment that follows one of a closed period, in its new group. */
  readonly carry: (given: {
    readonly enrollment: string;
    readonly group: string;
    readonly service: string;
    readonly startsOn: string;
    readonly together: ReadonlySet<string>;
  }) => Enrolled;
  /** The price of what follows an enrolment: today's, in as many instalments as the old one. */
  readonly nextPrice: (
    old: RecordServiceRow,
    given: {
      readonly service: string;
      readonly startsOn: string;
      readonly together?: ReadonlySet<string>;
    }
  ) => Price;
  readonly enrolUnits: (given: {
    readonly service: string;
    /** Null: every flat someone lives in. */
    readonly units: readonly string[] | null;
    readonly startsOn: string;
    readonly firstMonth?: FirstMonth;
    /** What some of them pay less, in hundredths of a percent; the whole of it is let off. */
    readonly discounts?: readonly FlatDiscount[];
  }) => { readonly added: readonly string[]; readonly skipped: number };
  /** The flats a service's dues would start in on a day, with who would pay them. */
  readonly unitsWithout: (given: {
    readonly service: string;
    readonly startsOn: string;
  }) => readonly {
    readonly unit: string;
    readonly name: string;
    /** Who would pay: the person and their name. */
    readonly contact: string;
    readonly payer: string;
  }[];
  /** Another discount of a flat, from its next dues on; null: none. */
  readonly discountUnit: (given: {
    readonly enrollment: string;
    readonly pct2: number | null;
  }) => void;
  readonly freeze: (given: {
    readonly enrollment: string;
    readonly startsOn: string;
    readonly endsOn: string;
    readonly reason: string;
    readonly isSure: boolean;
  }) => void;
  readonly endFreeze: (given: {
    readonly enrollment: string;
    readonly freeze: string;
    readonly endsOn: string;
  }) => void;
  readonly extend: (given: {
    readonly enrollment: string;
    readonly days: number;
    readonly amount: number;
    readonly reason: string;
  }) => void;
  readonly addEntitlement: (given: {
    readonly enrollment: string;
    readonly units: number;
    readonly amount: number;
  }) => void;
  /** Takes back the days or the rights sold beside an enrolment, with their charge. */
  readonly takeBackExtra: (event: string, reason: string) => void;
  readonly cancelFreeze: (given: {
    readonly enrollment: string;
    readonly freeze: string;
    readonly reason: string;
  }) => void;
  /** Takes back enrolments nothing was paid for or used of yet, as if they never were. */
  readonly takeBack: (enrollments: readonly string[]) => void;
  /** What happened to an enrolment beside its charges, the newest first. */
  readonly history: (enrollment: string) => readonly EnrollmentEvent[];
};

type EnrollmentEvent = {
  readonly id: string;
  readonly kind: string;
  readonly on: string;
  readonly days: number | null;
  readonly reason: string | null;
};

const EVENT_TYPE = "membership.member_event";

const ownerOf = (id: string): Owner => ({ type: ENROLLMENT_TYPE, id });

/** What is left of an enrolment's rights (`t`) on a day, as SQL; null when it gives none. */
const remainingSql = (today: string): string =>
  `(SELECT SUM(CASE WHEN p.expires_on IS NULL OR date(p.expires_on, '+' || x.days || ' days') >= '${today}'
       THEN x.units ELSE 0 END)
    FROM entitlement_package p JOIN (SELECT v.package_id, SUM(v.units) AS units, SUM(v.extend_days) AS days
      FROM entitlement_movement v JOIN entitlement_package q ON q.id = v.package_id
      WHERE q.owner_type = '${ENROLLMENT_TYPE}' AND q.owner_id = t.id GROUP BY v.package_id) x ON x.package_id = p.id
    WHERE p.deleted_at IS NULL)`;

/** Whether an enrolment (`t`) is frozen on a day, as SQL. */
const frozenSql = (today: string): string =>
  `EXISTS (SELECT 1 FROM entitlement_freeze z WHERE z.owner_type = '${ENROLLMENT_TYPE}' AND z.owner_id = t.id
     AND z.status <> 'cancelled' AND z.deleted_at IS NULL AND z.starts_on <= '${today}'
     AND COALESCE(z.ended_on, z.ends_on) >= '${today}')`;

/** How many days before its last day an enrolment waits to be renewed. */
const ENDING_DAYS = 7;

/** What the reports ask the past of (`keptOn`). */
const KEPT = ["ends_on", "contact_id", "group_id", "net_amount"] as const;
/** Whether an enrolment (`t`) has not been renewed: nothing of the same service follows it, as SQL. */
const LAST_OF_ITS_KIND = `NOT EXISTS (SELECT 1 FROM membership_enrollment n WHERE n.contact_id = t.contact_id
  AND n.service_id = t.service_id AND n.starts_on > t.starts_on AND n.status <> 'cancelled' AND n.deleted_at IS NULL)`;

/** Whether an enrolment (`t`) goes on today and ends within the week, as SQL. */
const endingSql = (today: string): string =>
  `t.ends_on BETWEEN '${today}' AND '${addDays(today, ENDING_DAYS)}' AND t.status = 'active'
     AND t.starts_on <= '${today}' AND ${LAST_OF_ITS_KIND}`;

/** Whether an enrolment (`t`) of today that counts rights has few of them left, as SQL. */
const lowSql = (today: string, limit: number): string =>
  `t.entitlement_package_id IS NOT NULL AND t.status = 'active' AND t.starts_on <= '${today}'
     AND COALESCE(t.ends_on, '${today}') >= '${today}' AND COALESCE(${remainingSql(today)}, 0) <= ${String(limit)}
     AND ${LAST_OF_ITS_KIND}`;

/** Where an enrolment (`t`) stands on a day, as SQL. */
const stateSql = (today: string): string =>
  `CASE WHEN t.status = 'cancelled' THEN 'cancelled' WHEN t.ends_on < '${today}' THEN 'ended'
     WHEN t.starts_on > '${today}' THEN 'waiting' WHEN ${frozenSql(today)} THEN 'frozen' ELSE 'active' END`;

const createEnrollments = (
  world: MembershipWorld,
  {
    accounts,
    dues,
    groups,
    people,
    pricing,
    units,
  }: {
    readonly accounts: Accounts;
    readonly dues: Dues;
    readonly groups: Groups;
    readonly people: People;
    readonly pricing: Pricing;
    readonly units: Units;
  }
): Enrollments => {
  const { clock, data, hooks, services } = world;
  const { billingSchedule, entitlements, party, promotions } = services;
  const rows = createStore(data, MEMBERSHIP_TABLE.enrollment);
  const events = createStore(data, MEMBERSHIP_TABLE.member_event);
  const stays = createStore(data, MEMBERSHIP_TABLE.group_member);
  /** An enrolment's past with what it had until now, for the reports of the days gone by (`wasOn`). */
  const pastOf = (
    id: string,
    had: readonly (readonly [what: string, was: unknown])[]
  ): string =>
    JSON.stringify([
      ...(JSON.parse(rows.get(id)?.["past_json"] as string) as unknown[]),
      ...had.map(([what, was]) => ({ at: data.now(), what, was })),
    ]);
  /** What a write changes of what the reports ask the past of. */
  const keeping = (
    id: string,
    columns: Readonly<Record<string, unknown>>
  ): { past_json?: string } => {
    const asked = KEPT.filter((what) => what in columns);
    if (asked.length === 0) return {};
    const row = rows.get(id);
    const had = asked
      .filter((what) => columns[what] !== row?.[what])
      .map((what) => [what, row?.[what] ?? null] as const);
    return had.length === 0 ? {} : { past_json: pastOf(id, had) };
  };
  const numbers = createSequences(data);
  const numberOf = (): string =>
    numbers.next("membership.enrollment", { prefix: "K", width: 5 }).text;

  /** The period an enrolment belongs to: its group's. */
  const periodOf = (group: string | null): string | null =>
    group === null
      ? null
      : ((world.record("group").get(group)?.["period"] as
          string | null | undefined) ?? null);

  const lowLimit = (): number =>
    world.settings.read("entitlement.low_threshold") as number;

  /** Gives rights to an enrolment, usable from its first day to the day they expire. */
  const grant = (
    enrollment: string,
    service: RecordServiceRow,
    {
      amount,
      startsOn,
      endsOn,
      event,
    }: {
      amount: number;
      startsOn: string;
      endsOn: string | null;
      event?: string;
    }
  ): string => {
    const kind = data.db
      .prepare(
        `SELECT k.code, k.unit FROM membership_service s JOIN entitlement_kind k ON k.id = s.entitlement_kind_id WHERE s.id = ?`
      )
      .get(service.id) as { code: string; unit: string } | undefined;
    if (kind === undefined)
      throw membershipError(
        "INVALID",
        `Bu hizmet ${world.program.lower("lesson")} ya da giriş hakkı vermiyor.`
      );
    const days = service["expires_after_days"] as number | null;
    return entitlements.packages.grant({
      ownerType: ENROLLMENT_TYPE,
      ownerId: enrollment,
      kind: kind.code,
      unit: kind.unit as never,
      amount,
      startsOn,
      expiresOn: days === null ? endsOn : addDays(startsOn, days - 1),
      ...(event === undefined
        ? {}
        : { sourceType: EVENT_TYPE, sourceId: event }),
    }).id;
  };

  const record = tableRecord(data, {
    table: MEMBERSHIP_TABLE.enrollment,
    joins: `JOIN party_contact c ON c.id = t.contact_id JOIN membership_service s ON s.id = t.service_id
      LEFT JOIN membership_group g ON g.id = t.group_id LEFT JOIN asset_object u ON u.id = t.unit_object_id
      JOIN party_account a ON a.id = t.account_id JOIN party_contact y ON y.id = a.contact_id`,
    read: ({ is_ending: ending, is_low: low, ...row }) => ({
      ...row,
      is_ending: ending === 1,
      is_low: low === 1,
      rebate: rebateText(row),
    }),
    select: () => {
      const today = clock.today();
      return `(${endingSql(today)}) AS is_ending, (${lowSql(today, lowLimit())}) AS is_low, t.enrollment_no AS number, t.contact_id AS contact, c.name AS contact_name,
        t.account_id AS account, t.service_id AS service, s.name AS service_name,
        t.group_id AS "group", g.name AS group_name, t.unit_object_id AS unit, u.code AS unit_name,
        t.starts_on AS starts_on, t.ends_on AS ends_on, t.net_amount AS net_amount,
        ${paidOfSql(ofEnrollment("t"))} AS paid, ${leftOfSql(ofEnrollment("t"))} AS owed, COALESCE(NULLIF(c.phone, ''), NULLIF(y.phone, '')) AS phone,
        t.list_price AS list_price, t.discount_pct2 AS discount_pct2, t.rebate_amount AS rebate_amount, t.rebate_pct2 AS rebate_pct2,
        s.billing_period AS billing, t.contract_no AS contract_no, t.end_reason AS end_reason,
        t.billing_plan_id AS billing_plan, ${remainingSql(today)} AS remaining, ${stateSql(today)} AS state`;
    },
    search: "(t.search || ' ' || c.search)",
    name: "c.name_sort",
    sorts: { starts_on: "t.starts_on", ends_on: "t.ends_on" },
    filters: {
      service: "t.service_id",
      group: "t.group_id",
      contact: "t.contact_id",
      "ends-on": (value) => rangeClause("t.ends_on", value),
      ending: (value) => flagClause(endingSql(clock.today()), value),
      low: (value) => flagClause(lowSql(clock.today(), lowLimit()), value),
      state: (value) => {
        const wanted = value as readonly string[];
        return {
          sql:
            wanted.length === 0
              ? ""
              : `${stateSql(clock.today())} IN (${wanted.map(() => "?").join(", ")})`,
          params: [...wanted],
        };
      },
    },
    write: ({ value, previous }) => {
      const service = pricing.need(value("service") as string);
      const startsOn = value("starts_on") as string;
      if (previous !== null) {
        if (
          ["contact", "service", "remaining"].some(
            (field) => value(field) !== previous[field]
          )
        )
          throw membershipError(
            "INVALID",
            "Kişi, hizmet ve kalan hak sonradan değişmez; yeni bir kayıt yapın."
          );
        const ends_on = value("ends_on");
        const net_amount = value("net_amount") ?? previous["net_amount"];
        return {
          starts_on: startsOn,
          ends_on,
          net_amount,
          ...keeping(previous.id, { ends_on, net_amount }),
        };
      }
      const contact = value("contact") as ContactId;
      return {
        enrollment_no: numberOf(),
        contact_id: contact,
        account_id: party.accounts.ensure(contact).id,
        service_id: service.id,
        group_id: value("group"),
        period_id: periodOf(value("group") as string | null),
        starts_on: startsOn,
        ends_on: value("ends_on"),
        status: "active",
        list_price: service["price"],
        net_amount: value("net_amount") ?? service["price"],
      };
    },
    // An enrolment carried over: its rights left come with it, its debt is the opening one.
    saved: (id, { value, previous }) => {
      if (previous !== null) return;
      const contact = value("contact") as string;
      const startsOn = value("starts_on") as string;
      const endsOn = value("ends_on") as string | null;
      const left = value("remaining") as number | null;
      if (left !== null && left > 0)
        put(id, {
          entitlement_package_id: grant(
            id,
            pricing.need(value("service") as string),
            { amount: left, startsOn, endsOn }
          ),
        });
      join(id, contact, value("group") as string | null, startsOn, true);
    },
    canRemove: ({ id }) => {
      if (
        dues.accruals(id).length > 0 ||
        entitlements.ledger.list({ owner: ownerOf(id), kinds: ["consume"] })
          .length > 0
      )
        throw membershipError(
          "CONFLICT",
          "Borcu ya da kullanılmış hakkı olan kayıt silinmez; geri alın ya da iptal edin."
        );
      const isNamed = data.db
        .prepare(
          `SELECT 1 FROM membership_member_event WHERE enrollment_id = ?1 AND reversed_by IS NULL
           UNION ALL SELECT 1 FROM membership_refund WHERE enrollment_id = ?1 AND reversed_by IS NULL
           UNION ALL SELECT 1 FROM membership_level_move WHERE enrollment_id = ?1 AND reversed_by IS NULL
           UNION ALL SELECT 1 FROM membership_certificate WHERE enrollment_id = ?1 AND deleted_at IS NULL LIMIT 1`
        )
        .get(id);
      if (isNamed !== undefined)
        throw membershipError(
          "CONFLICT",
          "Üzerine işlem yazılmış ya da belge verilmiş kayıt silinmez; iptal edin."
        );
    },
    removed: ({ id, created_at: since }) => {
      undone(id, since as string, "Kayıt silindi");
    },
  });
  const need: Enrollments["need"] = (id) => {
    const row = record.get(id);
    if (row === null)
      throw membershipError(
        "NOT_FOUND",
        "Kayıt bulunamadı; silinmiş olabilir."
      );
    return row;
  };
  const needActive: Enrollments["needActive"] = (id) => {
    const row = need(id);
    if (row["state"] === "cancelled")
      throw membershipError("WRONG_STATUS", "Bu kayıt iptal edilmiş.");
    return row;
  };
  const put: Enrollments["put"] = (id, columns) => {
    rows.update(id, need(id).version as number, {
      ...columns,
      ...keeping(id, columns),
    });
  };
  /** What an enrolment brought goes with it: its rights, and its places but for those held before it. */
  const undone = (enrollment: string, since: string, reason: string): void => {
    for (const { id, version } of packages(enrollment))
      entitlements.packages.cancel(id, { reason, version });
    for (const stay of stays.list({
      where: "enrollment_id = ?",
      params: [enrollment],
    })) {
      const [id, version] = [stay["id"] as string, stay["version"] as number];
      if ((stay["created_at"] as string) < since)
        stays.update(id, version, { enrollment_id: null });
      else stays.remove(id, version);
    }
  };
  /** Puts the person in the group from a day on; one who is there already stays, by this enrolment now. */
  const join = (
    enrollment: string,
    contact: string,
    group: string | null,
    on: string,
    isSure: boolean
  ): void => {
    if (group === null) return;
    const there = stays.list({
      where:
        "contact_id = ? AND group_id = ? AND makeup = 0 AND (ends_on IS NULL OR ends_on >= ?)",
      params: [contact, group, on],
    });
    if (there.length > 0) {
      for (const stay of there)
        if (stay["enrollment_id"] === null)
          stays.update(stay["id"] as string, stay["version"] as number, {
            enrollment_id: enrollment,
          });
      return;
    }
    groups.move({
      contact,
      from: null,
      to: group,
      on,
      reason: "",
      isSure,
      enrollment,
    });
  };

  /** The person given, their card made when there is none. */
  const personOf = (given: PersonGiven, role: string): string => {
    if ("id" in given) return people.need(given.id).id;
    return world.record(CONTACT.id).save(
      {
        id: null,
        version: null,
        values: {
          name: given.name,
          [`role_${given.role ?? role}`]: true,
          phone: given.phone ?? null,
          birth_date: given.birthDate ?? null,
          tax_number: given.nationalId ?? null,
        },
      },
      null
    );
  };
  /** Whose account a child's fees go to: the guardian's family account, opened when there is none. */
  const accountOf = (contact: string, guardian: string | null): string => {
    if (guardian === null) {
      const family = party.members
        .ofContact(contact as ContactId)
        .map(({ accountId }) => party.accounts.get(accountId))
        .find((account) => account?.kind === "family");
      return (family ?? party.accounts.ensure(contact as ContactId)).id;
    }
    const payer = people.need(guardian);
    const account =
      party.accounts
        .forContact(payer.id)
        .find(({ kind }) => kind === "family") ??
      party.accounts.save({
        contactId: payer.id,
        name: familyAccountName(payer.name),
        kind: "family",
      });
    if (
      !party.members
        .list(account.id)
        .some(({ contactId }) => contactId === contact)
    )
      party.members.save({
        accountId: account.id,
        contactId: contact as ContactId,
      });
    return account.id;
  };

  /** Writes an enrolment with its plan, its rights and its place in the group. */
  const start = ({
    contact,
    account,
    group,
    unit,
    startsOn,
    endsOn: given,
    price,
    discount = null,
    hasContract,
    isSure,
    isFirstCharged,
    firstMonth = "days",
    source,
  }: EnrollmentStart): Enrolled => {
    const { service, list, net, plan, evaluation, isTight } = price;
    const endsOn = given ?? pricing.lastDay(service, group, startsOn);
    if (endsOn !== null && endsOn < startsOn)
      throw membershipError(
        "INVALID",
        "Bitiş başlangıçtan önce olamaz.",
        "endsOn"
      );
    if (isTight && !isSure)
      throw membershipError(
        "BLOCKED",
        "İndirim ilan edilen ücretin yarısını aşıyor. MEB yalnız kurum personelinin çocuğunda buna izin verir (md. 54).",
        "discounts"
      );
    if (unit === null) people.enter(contact);
    const today = clock.today();
    const enrollment = rows.insert({
      enrollment_no: numberOf(),
      contact_id: contact,
      account_id: account,
      service_id: service.id,
      group_id: group,
      unit_object_id: unit,
      period_id: periodOf(group),
      starts_on: startsOn,
      ends_on: endsOn,
      status: "active",
      list_price: list,
      net_amount: net,
      first_month: firstMonth === "days" ? null : firstMonth,
      discount_pct2: discount,
      contract_no: hasContract
        ? numbers.next("membership.contract", { prefix: "S", width: 5 }).text
        : null,
      source_type: source?.type ?? null,
      source_id: source?.id ?? null,
    }).id as string;
    if (evaluation.applied.length > 0)
      promotions.apply({ type: ENROLLMENT_TYPE, id: enrollment }, evaluation);
    const rights = service["entitlement_amount"] as number | null;
    put(enrollment, {
      billing_plan_id:
        plan.length === 0
          ? null
          : billingSchedule.createPlan({
              accountId: account as AccountId,
              sourceType: ENROLLMENT_TYPE,
              sourceId: enrollment,
              revenueItemId: service["revenue_item"] as RevenueItemId,
              name: service["name"] as string,
              date: today,
              total: net as never,
              method: "manual",
              lines: plan.map(({ dueOn, amount }) => ({
                dueDate: dueOn,
                amount: amount as never,
              })),
              accrue: "on_create",
            }).id,
      entitlement_package_id:
        rights === null
          ? null
          : grant(enrollment, service, { amount: rights, startsOn, endsOn }),
    });
    if (isFirstCharged && isPeriodic(service)) {
      const payer = dues.payer(enrollment);
      const month = startsOn.slice(0, 7);
      const line = dues.lineOf(payer, month, []);
      if (line !== null && line.amount > 0)
        dues.charge(payer, line, {
          month,
          on: today,
          dueOn: startsOn > today ? startsOn : today,
          reference: payer.number,
        });
    }
    join(enrollment, contact, group, startsOn, isSure);
    events.insert({
      contact_id: contact,
      enrollment_id: enrollment,
      kind: "join",
      occurred_on: startsOn,
    });
    if (rights !== null)
      hooks.events.emit({
        type: "membership.rights.added",
        enrollment,
        contactId: contact,
      });
    accounts.settle(account);
    return { enrollment, contact, account };
  };

  /**
   * The discount a flat's rate is written as: what is given stands in the ledger of discounts and
   * its report like any other. One the user changed or put away since is as it says again.
   */
  const flatDiscount = (pct2: number): string => {
    const name =
      pct2 === 10_000
        ? "Muaf"
        : `Daire indirimi %${(pct2 / 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;
    const wanted = {
      code: `daire-${String(pct2)}`,
      name,
      active: true,
      mode: "optional",
      effect: { kind: "percent", pct2 },
      condition: {},
      combine: "sequential",
      order: 0,
    } as const;
    const [bin] = promotions.rules
      .list({ search: wanted.code, deleted: true })
      .rows.filter(({ code }) => code === wanted.code);
    if (bin !== undefined) promotions.rules.restore(bin.id, bin.version);
    const [rule] = promotions.rules.ensure([wanted]) as [Rule];
    const isAsSaid =
      rule.active &&
      rule.mode === "optional" &&
      rule.condition.validTo === null &&
      rule.condition.items.length === 0 &&
      rule.condition.facts.length === 0 &&
      (rule.effect as { pct2?: number }).pct2 === pct2;
    return isAsSaid
      ? rule.id
      : promotions.rules.save({
          ...wanted,
          id: rule.id,
          version: rule.version,
        }).id;
  };
  /** What a flat's dues are today: its service's price less its own discount. */
  const flatPrice = (service: string, pct2: number | null): Price =>
    pricing.price({
      service,
      contact: null,
      on: clock.today(),
      discounts: pct2 === null ? [] : [flatDiscount(pct2)],
    });
  const repriceUnit = (row: RecordServiceRow, price: Price): void => {
    const subject = { type: ENROLLMENT_TYPE, id: row.id };
    const reason = "Aidat ya da indirim değişti";
    if (price.evaluation.applied.length > 0)
      promotions.apply(subject, price.evaluation, { replaceReason: reason });
    else promotions.revoke(subject, reason);
    put(row.id, { list_price: price.list, net_amount: price.net });
  };

  const nextPrice: Enrollments["nextPrice"] = (
    old,
    { service, startsOn, together = new Set() }
  ) => {
    const plan = old["billing_plan"] as PlanId | null;
    return pricing.price({
      service,
      contact: old["contact"] as string,
      on: clock.today(),
      installments: Math.min(
        plan === null ? 1 : billingSchedule.getPlan(plan).installments.length,
        mostInstalments(pricing.need(service))
      ),
      firstDueOn: startsOn,
      together,
      ...(old["discount_pct2"] === null
        ? {}
        : { discounts: [flatDiscount(old["discount_pct2"] as number)] }),
    });
  };
  /** Writes the enrolment that follows another: the same person and payer. */
  const follow = (
    old: RecordServiceRow,
    {
      group,
      isFirstCharged,
      price,
      startsOn,
    }: Pick<EnrollmentStart, "group" | "isFirstCharged" | "price" | "startsOn">
  ): Enrolled =>
    start({
      service: price.service.id,
      contact: old["contact"] as string,
      account: old["account"] as string,
      group,
      unit: old["unit"] as string | null,
      startsOn,
      endsOn: null,
      price,
      discount: old["discount_pct2"] as number | null,
      hasContract: true,
      isSure: true,
      isFirstCharged,
      source: { type: ENROLLMENT_TYPE, id: old.id },
    });

  const activeUnits = (service: string): ReadonlySet<string> =>
    new Set(
      (
        data.db
          .prepare(
            `SELECT unit_object_id AS unit FROM membership_enrollment WHERE service_id = ? AND status = 'active'
               AND unit_object_id IS NOT NULL AND deleted_at IS NULL AND (ends_on IS NULL OR ends_on >= ?)`
          )
          .all(service, clock.today()) as { unit: string }[]
      ).map(({ unit }) => unit)
    );
  const everyUnit = (): readonly string[] =>
    (data.db.prepare(EVERY_UNIT).all() as { id: string }[]).map(({ id }) => id);
  /** The account and the person a flat's dues are written to on a day; null for an empty one. */
  const payerOf = (
    unit: string,
    on: string
  ): { account: string; contact: string } | null => {
    const holdings = units.history(unit);
    const account = chargedAccount(
      holdings.map(({ role, account: held, from, to }) => ({
        role: role as "owner" | "tenant",
        account: held,
        from,
        to,
      })),
      on,
      "occupant"
    );
    return account === null
      ? null
      : {
          account,
          contact: (
            holdings.find((row) => row.account === account) as {
              contact: string;
            }
          ).contact,
        };
  };
  // Rule 12: a flat's next dues are its new holder's; what was charged stays where it was born.
  hooks.events.on("membership.unit.owner_changed", ({ unitId, on }) => {
    const payer = payerOf(unitId, on);
    if (payer === null) return;
    const held = rows.list({
      where: "unit_object_id = ? AND status = 'active'",
      params: [unitId],
    });
    for (const row of held)
      if (row["account_id"] !== payer.account)
        put(row["id"] as string, {
          account_id: payer.account,
          contact_id: payer.contact,
        });
  });

  // A flat's dues are its service's: a raise is asked for from the next dues on, what was charged stays.
  hooks.events.on("membership.service.repriced", ({ service }) => {
    const prices = new Map<number | null, Price>();
    for (const { id } of rows.list({
      where:
        "service_id = ? AND unit_object_id IS NOT NULL AND status = 'active'",
      params: [service],
    })) {
      const row = need(id as string);
      const pct2 = row["discount_pct2"] as number | null;
      const price = prices.get(pct2) ?? flatPrice(service, pct2);
      prices.set(pct2, price);
      repriceUnit(row, price);
    }
  });

  const history: Enrollments["history"] = (enrollment) =>
    data.db
      .prepare(
        `SELECT id, kind, occurred_on AS "on", days, reason FROM membership_member_event
         WHERE enrollment_id = ? AND reversed_by IS NULL ORDER BY occurred_on DESC, id DESC`
      )
      .all(enrollment) as EnrollmentEvent[];
  const packages: Enrollments["packages"] = (id) =>
    entitlements.packages.list({ owner: ownerOf(id) });
  const freezes: Enrollments["freezes"] = (id) =>
    entitlements.freezes.list({ owner: ownerOf(id) });
  /** Moves an enrolment's last day; one without an end stays so. */
  const shift = (row: RecordServiceRow, days: number): void => {
    if (row["ends_on"] !== null && days !== 0)
      put(row.id, { ends_on: addDays(row["ends_on"] as string, days) });
  };
  /** Notes what is sold beside an enrolment, more days or more rights, and charges it. */
  const sell = (
    row: RecordServiceRow,
    {
      kind,
      days = null,
      reason,
      amount,
      description,
    }: {
      kind: "extend" | "add_rights";
      days?: number | null;
      reason: string | null;
      amount: number;
      description: string;
    }
  ): string => {
    const today = clock.today();
    const event = events.insert({
      contact_id: row["contact"],
      enrollment_id: row.id,
      kind,
      occurred_on: today,
      days,
      reason,
    }).id as string;
    if (amount > 0)
      billingSchedule.accrue({
        accountId: row["account"] as AccountId,
        amount: amount as never,
        date: today,
        key: `extra:${event}`,
        sourceType: ENROLLMENT_TYPE,
        sourceId: row.id,
        revenueItemId: dues.payer(row.id).revenueItem as RevenueItemId,
        description: `${row["service_name"] as string} · ${description}`,
      });
    accounts.settle(row["account"] as string);
    return event;
  };
  const freezeOf = (enrollment: string, freeze: string): Freeze => {
    const found = freezes(enrollment).find(({ id }) => id === freeze);
    if (found === undefined)
      throw membershipError("NOT_FOUND", "Dondurma bulunamadı.");
    return found;
  };

  return {
    record,
    need,
    needActive,
    packages,
    freezes,
    put,
    submit: ({
      person,
      guardian,
      startsOn,
      discounts,
      agreed,
      downPayment,
      installments,
      firstDueOn,
      ...given
    }) => {
      const contact = personOf(person, world.program.mainRole());
      const parent = guardian === null ? null : personOf(guardian, "guardian");
      if (parent === contact)
        throw membershipError(
          "INVALID",
          "Kişi kendi velisi olamaz.",
          "guardian"
        );
      if (
        parent !== null &&
        !people
          .bonds(contact)
          .some(
            ({ kind, isTheirs, contact: other }) =>
              kind === "guardian" && isTheirs && other === parent
          )
      )
        party.links.save({
          contactId: contact as ContactId,
          relatedId: parent as ContactId,
          kind: "guardian",
          isPrimary: true,
        });
      const enrolled = start({
        ...given,
        contact,
        account: accountOf(contact, parent),
        unit: null,
        startsOn,
        price: pricing.price({
          service: given.service,
          contact,
          guardian: parent,
          on: clock.today(),
          discounts,
          agreed,
          downPayment,
          installments,
          firstDueOn,
        }),
      });
      hooks.events.emit({
        type: "membership.enrolled",
        enrollment: enrolled.enrollment,
        contactId: contact,
        service: given.service,
        group: given.group,
      });
      return enrolled;
    },
    renew: ({ enrollments, startsOn }) =>
      enrollments.map((id) => {
        const old = needActive(id);
        if (old["ends_on"] !== null && startsOn <= (old["ends_on"] as string))
          throw membershipError(
            "INVALID",
            "Yeni süre, eskisi bittikten sonra başlar.",
            "startsOn"
          );
        return follow(old, {
          price: nextPrice(old, {
            service: old["service"] as string,
            startsOn,
          }),
          group: old["group"] as string | null,
          startsOn,
          isFirstCharged: true,
        });
      }),
    // Dues of the new period come with its months' runs.
    carry: ({ enrollment, group, ...given }) => {
      const old = needActive(enrollment);
      return follow(old, {
        price: nextPrice(old, given),
        group,
        startsOn: given.startsOn,
        isFirstCharged: false,
      });
    },
    nextPrice,
    unitsWithout: ({ service, startsOn }) => {
      const taken = activeUnits(service);
      // Who lives there pays: the tenant, else the owner (`payerOf`), read of every flat at once.
      return (
        data.db
          .prepare(
            `SELECT f.id AS unit, f.code AS name,
               (SELECT json_object('contact', c.id, 'payer', c.name)
                FROM asset_ownership w JOIN party_account a ON a.id = w.party_id
                  JOIN party_contact c ON c.id = a.contact_id
                WHERE w.object_id = f.id AND w.role IN ('owner', 'tenant') AND w.deleted_at IS NULL
                  AND w.from_date <= ? AND (w.to_date IS NULL OR w.to_date >= ?)
                ORDER BY w.role = 'tenant' DESC LIMIT 1) AS holder
             FROM (${EVERY_UNIT}) f`
          )
          .all(startsOn, startsOn) as {
          unit: string;
          name: string;
          holder: string | null;
        }[]
      ).flatMap(({ unit, name, holder }) =>
        holder === null || taken.has(unit)
          ? []
          : [
              {
                unit,
                name,
                ...(JSON.parse(holder) as { contact: string; payer: string }),
              },
            ]
      );
    },
    discountUnit: ({ enrollment, pct2 }) => {
      const row = needActive(enrollment);
      if (row["unit"] === null)
        throw membershipError(
          "INVALID",
          "Bu indirim yalnız daireye yazılan aidattadır."
        );
      if (row["discount_pct2"] === pct2) return;
      put(enrollment, { discount_pct2: pct2 });
      repriceUnit(row, flatPrice(row["service"] as string, pct2));
    },
    enrolUnits: ({
      service,
      units: asked,
      startsOn,
      firstMonth,
      discounts = [],
    }) => {
      const taken = activeUnits(service);
      const every = asked ?? everyUnit();
      const rates = new Map(discounts.map(({ unit, pct2 }) => [unit, pct2]));
      const prices = new Map<number | null, Price>();
      const added: string[] = [];
      for (const unit of every) {
        const payer = taken.has(unit) ? null : payerOf(unit, startsOn);
        if (payer === null) continue;
        const discount = rates.get(unit) ?? null;
        const price = prices.get(discount) ?? flatPrice(service, discount);
        prices.set(discount, price);
        const { enrollment } = start({
          ...payer,
          service,
          group: null,
          unit,
          startsOn,
          endsOn: null,
          price,
          discount,
          hasContract: false,
          isSure: true,
          isFirstCharged: false,
          firstMonth,
        });
        added.push(enrollment);
      }
      return { added, skipped: every.length - added.length };
    },
    freeze: ({ enrollment, startsOn, endsOn, reason, isSure }) => {
      const row = needActive(enrollment);
      if (
        startsOn < (row["starts_on"] as string) ||
        (row["ends_on"] !== null && startsOn > (row["ends_on"] as string))
      )
        throw membershipError(
          "INVALID",
          "Dondurma, kaydın günleri içinde başlar.",
          "startsOn"
        );
      const service = pricing.need(row["service"] as string);
      const { days } = entitlements.freezes.add({
        owner: ownerOf(enrollment),
        startsOn,
        endsOn,
        reason,
        allowance: {
          days: service["freeze_allowance_days"] as number | null,
          count: service["freeze_allowance_count"] as number | null,
        },
        overrideReason: isSure ? reason : null,
      });
      shift(row, days);
      dues.recharge(enrollment, clock.today());
      accounts.settle(row["account"] as string);
    },
    endFreeze: ({ enrollment, freeze, endsOn }) => {
      const row = needActive(enrollment);
      const current = freezeOf(enrollment, freeze);
      const { usedDays } = entitlements.freezes.end(current.id, {
        endsOn,
        version: current.version,
      });
      put(enrollment, {
        past_json: pastOf(enrollment, [
          [freeze, current.endedOn ?? current.endsOn],
        ]),
      });
      shift(row, usedDays - current.usedDays);
      dues.recharge(enrollment, clock.today());
      accounts.settle(row["account"] as string);
    },
    extend: ({ enrollment, days, amount, reason }) => {
      const row = needActive(enrollment);
      if (row["ends_on"] === null)
        throw membershipError("INVALID", "Bitişi olmayan kayıt uzatılmaz.");
      shift(row, days);
      const event = sell(row, {
        kind: "extend",
        days,
        reason,
        amount,
        description: `${days} gün uzatma`,
      });
      // Rights of an enrolment that ends run out too (`grant`).
      for (const each of packages(enrollment))
        entitlements.packages.extend(each.id, { days, reason: event });
    },
    addEntitlement: ({ enrollment, units: count, amount }) => {
      const row = needActive(enrollment);
      const event = sell(row, {
        kind: "add_rights",
        reason: null,
        amount,
        description: `ek ${count} hak`,
      });
      grant(enrollment, pricing.need(row["service"] as string), {
        amount: count,
        startsOn: row["starts_on"] as string,
        endsOn: row["ends_on"] as string | null,
        event,
      });
      hooks.events.emit({
        type: "membership.rights.added",
        enrollment,
        contactId: row["contact"] as string,
      });
    },
    takeBackExtra: (eventId, reason) => {
      const event = events.get(eventId);
      if (
        event === undefined ||
        event["reversed_by"] !== null ||
        !["extend", "add_rights"].includes(event["kind"] as string)
      )
        throw membershipError(
          "WRONG_STATUS",
          "Bu işlem geri alınmış ya da geri alınamaz."
        );
      const enrollment = event["enrollment_id"] as string;
      const row = needActive(enrollment);
      for (const line of dues.accruals(enrollment))
        if (line.key === `extra:${eventId}`)
          billingSchedule.reverseAccrual(line.id, reason, clock.today());
      for (const each of packages(enrollment)) {
        if (each.sourceId === eventId)
          entitlements.packages.cancel(each.id, {
            reason,
            version: each.version,
          });
        else
          for (const { id, note, reversedBy } of entitlements.ledger.list({
            packageId: each.id,
            kinds: ["extend"],
          }))
            if (note === eventId && reversedBy === null)
              entitlements.ledger.reverse(id, { reason });
      }
      shift(row, -((event["days"] as number | null) ?? 0));
      takeBackRow(data, "member_event", eventId);
      accounts.settle(row["account"] as string);
    },
    cancelFreeze: ({ enrollment, freeze, reason }) => {
      const row = needActive(enrollment);
      const { id, version, usedDays } = freezeOf(enrollment, freeze);
      entitlements.freezes.cancel(id, { reason, version });
      shift(row, -usedDays);
      dues.recharge(enrollment, clock.today());
      accounts.settle(row["account"] as string);
    },
    takeBack: (enrollments) => {
      for (const enrollment of enrollments) {
        const row = needActive(enrollment);
        // A discount given since is no payment: it goes first.
        for (const { id, key } of dues.accruals(enrollment))
          if (key === rebateKey(enrollment))
            billingSchedule.reverseAccrual(
              id,
              "Kayıt geri alındı",
              clock.today()
            );
        const lines = dues.accruals(enrollment);
        if (
          lines.some(
            ({ side, amount, openAmount }) =>
              side === "debit" && openAmount !== amount
          ) ||
          packages(enrollment).some(({ used }) => used > 0)
        )
          throw membershipError(
            "CONFLICT",
            "Ödemesi alınmış ya da hakkı kullanılmış kayıt geri alınmaz; iptal edin."
          );
        const reason = "Kayıt geri alındı";
        const plan = row["billing_plan"] as PlanId | null;
        if (plan !== null)
          billingSchedule.cancelPlan(
            plan,
            billingSchedule.getPlan(plan).version,
            reason,
            clock.today()
          );
        // A late charge goes with the debt it is of: it may be back already when its turn comes.
        for (const { id, planId } of lines)
          if (
            planId === null &&
            billingSchedule.getAccrual(id).reversedBy === null
          )
            billingSchedule.reverseAccrual(id, reason, clock.today());
        promotions.revoke({ type: ENROLLMENT_TYPE, id: enrollment }, reason);
        for (const { id } of history(enrollment))
          takeBackRow(data, "member_event", id);
        undone(enrollment, row["created_at"] as string, reason);
        rows.remove(enrollment, row.version as number);
      }
    },
    history,
  };
};

export type {
  Enrolled,
  EnrollmentEvent,
  Enrollments,
  PersonGiven,
  WizardSubmit,
};
export { createEnrollments, frozenSql, ownerOf, remainingSql, stateSql };

import type { SampleCall } from "@handijitcom/engine-kit/sqlite";
import { SETUP_KIND } from "@handijitcom/engine-membership-courses-and-dues";
import type { PersonRole } from "@handijitcom/engine-membership-courses-and-dues";

/** A saved record, as the next write names it. */
type SectorRow = { readonly id: string; readonly version: number };
type Values = Readonly<Record<string, unknown>>;

type SectorWriterOptions = {
  /** The day the sample is loaded on; its days are counted from it. */
  readonly today: string;
  /** The role a new card of the program has, the first of its `roles`. */
  readonly role: PersonRole;
};

/** What `createSectorWriter` answers. */
type SectorWriter = {
  /** Saves a record by its channel. */
  readonly add: (channel: string, values: Values) => SectorRow;
  /** A record's row by its name (or label), among those already there. */
  readonly named: (channel: string, name: string) => SectorRow;
  /** The kind of business chosen at the first start; null where there is no choice. */
  readonly kind: () => string | null;
  /** The day of the load moved by whole days. */
  readonly day: (count: number) => string;
  /** A service of the item "Aidat", paid monthly, unless `more` says otherwise. */
  readonly service: (name: string, lira: number, more?: Values) => SectorRow;
  readonly person: (
    name: string,
    phone: string | null,
    role: PersonRole,
    more?: Values
  ) => SectorRow;
  /** `related` is the contact's parent (or as `kind` says); the first one is the one called. */
  readonly bond: (
    contact: SectorRow,
    related: SectorRow,
    kind?: string,
    isPrimary?: boolean
  ) => void;
  /** The account a person pays by, as an enrolment chooses it: the family's, if there is one. */
  readonly accountOf: (contact: SectorRow) => string;
  /** A debt from before the program, `days` from the day of the load. */
  readonly owes: (account: string, lira: number, days: number) => void;
  /** Enrols someone who is already written; answers the enrolment. */
  readonly enroll: (contact: SectorRow, given: Values) => string;
  readonly collect: (
    account: string,
    lira: number,
    method?: "card" | "cash" | "wire_transfer"
  ) => void;
  /** An expense of a category, by its name. */
  readonly spend: (
    category: string,
    from: SectorRow,
    lira: number,
    days: number,
    of: string
  ) => SectorRow;
};

const kurus = (lira: number): number => Math.round(lira * 100);
/** `day` moved by whole days. */
const daysFrom = (day: string, count: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000)
    .toISOString()
    .slice(0, 10);

const FIRST =
  "Zeynep Emir Elif Kerem Defne Yusuf Azra Ömer Ece Miraç Nehir Çınar Duru Poyraz Asya Alp Lina Ege İpek Kaan Masal Doruk Nil Toprak Beren Rüzgâr Mina Atlas Ela Demir".split(
    " "
  );
const LAST =
  "Yılmaz Kaya Demir Şahin Çelik Yıldız Aydın Öztürk Arslan Doğan Kılıç Aslan Çetin Kara Koç Kurt Özkan Şimşek Polat Erdem Güneş Aksoy Tekin".split(
    " "
  );

/** `count` invented people, the same at every load: no two share a name or a telephone. */
const samplePeople = (
  count: number
): readonly (readonly [name: string, phone: string])[] =>
  Array.from({ length: count }, (_, at) => [
    // Both lists are walked at once; their lengths share no divisor, so a pair comes back only
    // after every other has been.
    `${FIRST[at % FIRST.length] as string} ${LAST[at % LAST.length] as string}`,
    `0538 ${String(200 + Math.floor(at / 90))} ${String(10 + (at % 90))} 41`,
  ]);

/**
 * How a sector's sample writes (engine document section 10): the engine's own operations in liras,
 * days and names, so that a sector file reads as its lists do.
 */
const createSectorWriter = (
  call: SampleCall,
  { today, role: first }: SectorWriterOptions
): SectorWriter => {
  const add = (channel: string, values: Values): SectorRow => {
    const answer = call<SectorRow | { readonly row: SectorRow }>(
      `${channel}:save`,
      values
    );
    return "row" in answer ? answer.row : answer;
  };
  const day = (count: number): string => daysFrom(today, count);
  const named = (channel: string, name: string): SectorRow => {
    const row = call<{
      rows: (SectorRow & { name?: string; label?: string })[];
    }>(`${channel}:list`, { limit: 200 }).rows.find(
      (each) => (each.name ?? each.label) === name
    );
    if (row === undefined) throw new Error(`${channel}: no "${name}"`);
    return row;
  };
  return {
    add,
    named,
    day,
    kind: () =>
      (call<Record<string, { value: unknown } | undefined>>(
        "core.settings.get",
        { keys: [SETUP_KIND] }
      )[SETUP_KIND]?.value ?? null) as string | null,
    service: (name, lira, more = {}) =>
      add("catalog.service", {
        name,
        kind: "dues",
        price: kurus(lira),
        vat_pct2: 1_000,
        revenue_item: named("catalog.revenue-item", "Aidat").id,
        billing_period: "monthly",
        ...more,
      }),
    person: (name, phone, role, more = {}) =>
      add("party.contact", {
        name,
        ...(phone === null ? {} : { phone }),
        [`role_${first}`]: role === first,
        [`role_${role}`]: true,
        ...more,
      }),
    bond: (contact, related, kind = "guardian", isPrimary = true) => {
      call("party.link", {
        contact: contact.id,
        related: related.id,
        kind,
        isPrimary,
      });
    },
    accountOf: (contact) => {
      const accounts = call<{ id: string; kind: string }[]>("party.accounts", {
        contact: contact.id,
      });
      const own = accounts[0] as { id: string };
      return (accounts.find(({ kind }) => kind === "family") ?? own).id;
    },
    owes: (account, lira, days) => {
      call("party.openingDebt", {
        account,
        amount: kurus(lira),
        on: day(days),
      });
    },
    enroll: (contact, given) =>
      call<{ enrollment: string }>("enrollment.wizard.submit", {
        person: { id: contact.id },
        isSure: true,
        ...given,
      }).enrollment,
    collect: (account, lira, method = "cash") => {
      call("billing.collect", { account, amount: kurus(lira), method });
    },
    spend: (category, from, lira, days, of) =>
      add("treasury.expense", {
        category: named("treasury.category", category).id,
        account: from.id,
        amount: kurus(lira),
        date: day(days),
        description: of,
      }),
  };
};

export type { SectorRow, SectorWriter, SectorWriterOptions };
export { createSectorWriter, daysFrom, kurus, samplePeople };

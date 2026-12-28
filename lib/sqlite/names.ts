import type { AccountId, Contact, ContactId } from "@handijitcom/domain-party";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import type { Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import { COMMERCIAL_DOCUMENT_TABLES } from "@handijitcom/domain-commercial-document/sqlite";
import { TREASURY_TABLES } from "@handijitcom/domain-treasury/sqlite";
import type { EmployeeService } from "@handijitcom/domain-employee/sqlite";

/** What the engine calls the account of a flat, and of a family, when it opens one. */
const unitAccountName = (code: string, person: string): string =>
  `${code} · ${person}`;
const familyAccountName = (person: string): string => `${person} ailesi`;

/** What a draft says of whom it will be cut to, as their card says it. */
const BUYER = {
  party_name: "name",
  party_tax_number: "taxNumber",
  party_tax_office: "taxOffice",
  party_address: "address",
  party_district: "district",
  party_city: "city",
  party_country: "country",
  party_postal_code: "postalCode",
  party_email: "email",
  party_phone: "phoneE164",
} as const satisfies Record<string, keyof Contact>;

/** Makes what is not cut yet say what the card says now, where it said what the card said. */
type FollowDrafts = (account: string, from: Contact, to: Contact) => void;

const createDraftBuyers = (data: DataContext): FollowDrafts => {
  const store = createStore(data, COMMERCIAL_DOCUMENT_TABLES.document);
  const draftsOf = data.db.prepare(
    `SELECT * FROM commercialdocument_document
     WHERE account_id = ? AND status IN ('draft', 'approved') AND deleted_at IS NULL`
  );
  return (account, from, to) => {
    for (const draft of draftsOf.all(account) as Row[]) {
      const isTheirs = draft["party_name"] === from.name;
      const patch = Object.fromEntries(
        Object.entries(BUYER).flatMap(([column, field]) => {
          const said = from[field] || null;
          const says = to[field] || null;
          // What is empty on someone else's invoice is not this card's to fill.
          return draft[column] === said &&
            said !== says &&
            (said !== null || isTheirs)
            ? [[column, says]]
            : [];
        })
      );
      if (Object.keys(patch).length > 0)
        store.update(draft["id"] as string, draft["version"] as number, patch);
    }
  };
};

/** Money still held is given back to who they are now; the receipt of the day it came stays. */
const createHeldNames = (
  data: DataContext
): ((account: string, from: string, to: string) => void) => {
  const deposits = createStore(data, TREASURY_TABLES.deposit);
  const heldOf = data.db.prepare(
    `SELECT id, version FROM treasury_deposit
     WHERE source_type = 'party.account' AND source_id = ? AND status = 'open' AND party_name = ? AND deleted_at IS NULL`
  );
  return (account, from, to) => {
    for (const { id, version } of heldOf.all(account, from) as {
      id: string;
      version: number;
    }[])
      deposits.update(id, version, { party_name: to });
  };
};

/** The accounts named by the engine, kept beside the names they are made of. */
type AccountNames = {
  /** The person is called `to` now, or the account went to someone called so. */
  readonly followPerson: (contact: string, from: string, to: string) => void;
  /** The flat's code was `from`. */
  readonly followUnit: (unit: string, from: string, to: string) => void;
};

/** An account the user named themselves is never touched: its name is not the one the engine made. */
const createAccountNames = (
  data: DataContext,
  accounts: PartyStore["accounts"]
): AccountNames => {
  const unitsOf = data.db.prepare(
    `SELECT DISTINCT o.code AS code FROM asset_ownership w JOIN asset_object o ON o.id = w.object_id
     WHERE w.party_id = ? AND w.deleted_at IS NULL`
  );
  const holdersOf = data.db.prepare(
    `SELECT DISTINCT a.id AS id, c.name AS person FROM asset_ownership w
       JOIN party_account a ON a.id = w.party_id AND a.deleted_at IS NULL
       JOIN party_contact c ON c.id = a.contact_id
     WHERE w.object_id = ? AND w.deleted_at IS NULL`
  );
  const rename = (id: string, from: string, to: string): void => {
    const account = accounts.get(id as AccountId);
    if (account?.name !== from) return;
    accounts.save({
      id: account.id,
      version: account.version,
      contactId: account.contactId,
      name: to,
    });
  };
  return {
    followPerson: (contact, from, to) => {
      for (const { id, kind } of accounts.forContact(contact as ContactId)) {
        if (kind === "family")
          rename(id, familyAccountName(from), familyAccountName(to));
        if (kind === "unit")
          for (const { code } of unitsOf.all(id) as { code: string }[])
            rename(id, unitAccountName(code, from), unitAccountName(code, to));
      }
    },
    followUnit: (unit, from, to) => {
      if (from === to) return;
      for (const { id, person } of holdersOf.all(unit) as {
        id: string;
        person: string;
      }[])
        rename(id, unitAccountName(from, person), unitAccountName(to, person));
    },
  };
};

/**
 * The party store whose cards take their names along: a person renamed, made one with another or
 * parted again is called the same on the staff's card, on the accounts the engine named after them,
 * on the money held for them and on their drafts, whose address and tax number follow the card too.
 * What was printed or cut keeps what it said on its day.
 */
const withLivingNames = (
  data: DataContext,
  party: PartyStore,
  staff: () => EmployeeService["staff"]
): PartyStore => {
  const followDrafts = createDraftBuyers(data);
  const renameHeld = createHeldNames(data);
  const accounts: PartyStore["accounts"] = {
    ...party.accounts,
    save: (input) =>
      data.transaction(() => {
        const before =
          input.id == null ? null : party.accounts.get(input.id as AccountId);
        const saved = party.accounts.save(input);
        if (before !== null && before.name !== saved.name)
          renameHeld(saved.id, before.name, saved.name);
        return saved;
      }),
  };
  const names = createAccountNames(data, accounts);
  /** The card was `from`: what is made of it says what the card says now. */
  const follow = (from: Contact, to: Contact): void => {
    const held = accounts.forContact(to.id);
    for (const { id } of held) followDrafts(id, from, to);
    if (from.name === to.name) return;
    // A person's own account goes by the card's name; another's is renamed below.
    for (const { id, kind } of held)
      if (kind === "person") renameHeld(id, from.name, to.name);
    names.followPerson(to.id, from.name, to.name);
    if (staff().byContact(to.id)?.name === from.name)
      staff().refreshName(to.id);
  };
  return {
    ...party,
    accounts,
    contacts: {
      ...party.contacts,
      save: (input) =>
        data.transaction(() => {
          const before =
            input.id == null ? null : party.contacts.get(input.id as ContactId);
          const saved = party.contacts.save(input);
          if (before !== null) follow(before, saved);
          return saved;
        }),
      // After the merge and not inside it: taking it back asks that what it wrote still stands.
      merge: (input) =>
        data.transaction(() => {
          const gone = party.contacts.get(input.mergeId) as Contact;
          const result = party.contacts.merge(input);
          follow(gone, result.contact);
          return result;
        }),
      unmerge: (input) =>
        data.transaction(() => {
          const result = party.contacts.unmerge(input);
          follow(result.kept, result.contact);
          return result;
        }),
    },
  };
};

export {
  createAccountNames,
  familyAccountName,
  unitAccountName,
  withLivingNames,
};

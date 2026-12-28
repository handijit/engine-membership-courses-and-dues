import { uniqueKey } from "@handijitcom/data";
import type { ContactId } from "@handijitcom/domain-party";
import {
  membershipError,
  ownRoles,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  BondKind,
  PersonRole,
} from "@handijitcom/engine-membership-courses-and-dues";

import type { MembershipWorld } from "./world";

/** A bond of a person, seen from them. */
type Bond = {
  readonly id: string;
  readonly version: number;
  readonly kind: BondKind;
  /** The other person. */
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
  /** Whether the other is this to them (their guardian), or they are to the other. */
  readonly isTheirs: boolean;
  /** The guardian to write to first. */
  readonly isPrimary: boolean;
};

/** Whom a message about a person is written to. */
type Recipient = {
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
};

type People = {
  readonly need: (contactId: string) => {
    readonly id: ContactId;
    readonly version: number;
    readonly name: string;
    readonly phoneE164: string;
    readonly birthDate: string | null;
    readonly roles: readonly string[];
    readonly kind: string;
  };
  /** Whose card a read code is: the card's number, the QR, or the number printed on it. */
  readonly byCard: (code: string) => string | null;
  readonly bonds: (contactId: string) => readonly Bond[];
  /** The brothers and sisters: said so, or children of one guardian. */
  readonly siblings: (contactId: string) => readonly string[];
  /** The guardian of a child who has one, else the person. */
  readonly recipient: (contactId: string) => Recipient;
  /** Marks a person with a role they did not have (a flat's new tenant). */
  readonly wear: (contactId: string, role: PersonRole) => void;
  /** Makes a guardian or one of the staff who takes part one of the business's own people. */
  readonly enter: (contactId: string) => void;
};

const createPeople = ({
  data,
  definition: { roles },
  program,
  services: { party },
}: Pick<
  MembershipWorld,
  "data" | "definition" | "program" | "services"
>): People => {
  const need: People["need"] = (contactId) => {
    const contact = party.contacts.get(contactId as ContactId);
    if (contact === null)
      throw membershipError(
        "NOT_FOUND",
        "Kayıt bulunamadı; silinmiş olabilir."
      );
    return contact as unknown as ReturnType<People["need"]>;
  };
  const phoneOf = (contactId: string): string | null =>
    need(contactId).phoneE164 || null;
  const bonds: People["bonds"] = (contactId) => {
    need(contactId);
    const id = contactId as ContactId;
    return [
      ...party.links
        .list(id)
        .map((link) => ({ link, other: link.relatedId, isTheirs: true })),
      ...party.links
        .relatedTo(id)
        .map((link) => ({ link, other: link.contactId, isTheirs: false })),
    ].map(({ link, other, isTheirs }) => ({
      id: link.id,
      version: link.version,
      kind: link.kind as BondKind,
      contact: other,
      name: link.otherName,
      phone: phoneOf(other),
      isTheirs,
      isPrimary: link.isPrimary,
    }));
  };
  const wear: People["wear"] = (contactId, role) => {
    const person = need(contactId);
    if (person.roles.includes(role)) return;
    party.contacts.save({
      id: person.id,
      version: person.version,
      kind: person.kind as never,
      roles: [...person.roles, role],
    });
  };
  const byName = (kind: BondKind, isTheirs: boolean) => (bond: Bond) =>
    bond.kind === kind && bond.isTheirs === isTheirs;
  return {
    need,
    byCard: (code) => {
      const holder =
        party.contacts.findByCard(code)?.id ??
        (
          data.db
            .prepare(
              `SELECT id FROM party_contact WHERE deleted_at IS NULL
                 AND (person_no_key = ?1 OR code_key = ?1) ORDER BY person_no_key = ?1 DESC LIMIT 1`
            )
            .get(uniqueKey(code)) as { id: string } | undefined
        )?.id;
      return holder ?? null;
    },
    bonds,
    siblings: (contactId) => {
      const own = bonds(contactId);
      const family = own
        .filter(byName("guardian", true))
        .flatMap((guardian) =>
          bonds(guardian.contact).filter(byName("guardian", false))
        );
      return [
        ...new Set(
          [...own.filter(({ kind }) => kind === "sibling"), ...family].map(
            ({ contact }) => contact
          )
        ),
      ].filter((other) => other !== contactId);
    },
    recipient: (contactId) => {
      const guardians = bonds(contactId).filter(byName("guardian", true));
      const reachable = guardians.filter(({ phone }) => phone !== null);
      const first =
        reachable.find(({ isPrimary }) => isPrimary) ??
        reachable[0] ??
        guardians[0];
      const person = need(contactId);
      return first === undefined
        ? {
            contact: contactId,
            name: person.name,
            phone: person.phoneE164 || null,
          }
        : { contact: first.contact, name: first.name, phone: first.phone };
    },
    wear,
    enter: (contactId) => {
      const worn = need(contactId).roles;
      if (!ownRoles(roles).some((role) => worn.includes(role)))
        wear(contactId, program.mainRole());
    },
  };
};

/** Whose phone a table shows: the guardian's card, or their own. */
type Reached = { readonly phone: string | null; readonly phoneOf: string };
const reachedAt = ({ contact, phone }: Recipient): Reached => ({
  phone,
  phoneOf: contact,
});

export type { Bond, People, Reached, Recipient };
export { createPeople, reachedAt };

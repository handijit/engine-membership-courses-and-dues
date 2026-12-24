import { contactFields, contactFilters } from "@handijitcom/domain-party";
import { defineRecord } from "@handijitcom/engine-kit";
import type {
  FieldMap,
  RecordDefinition,
  TextRef,
} from "@handijitcom/engine-kit";

import { omit } from "../omit";

/**
 * What a person is to the business (engine document section 4.2), each a mark on one card: a
 * coach may be a member and a parent too. The words are the program's (`role.<value>`).
 */
const ROLES = Object.freeze([
  "student",
  "child",
  "athlete",
  "member",
  "guardian",
  "owner",
  "tenant",
] as const);

type PersonRole = (typeof ROLES)[number];

const roleOption = (role: PersonRole): { value: string; label: TextRef } => ({
  value: role,
  label: { term: `role.${role}` },
});

const ACCOUNT_KIND_OPTIONS = [
  { value: "person", label: { term: "person" } },
  { value: "family", label: { term: "account" } },
  { value: "unit", label: { term: "apartment" } },
  { value: "company", label: "Firma" },
] as const;

/** The columns whose word differs by program: who the groups and the flats are shown to. */
type ContactOptions = {
  /** The roles the program offers, the first a new card's. */
  readonly roles: readonly PersonRole[];
  /** The sector's own fields (allergies, the school), kept with the person. */
  readonly fields?: FieldMap;
  readonly hasGroups?: boolean;
  /** Whether the card says it plainly; a sector may keep consents as records of its own. */
  readonly hasPhotoConsent?: boolean;
};

/** What the engine adds to every card, the last ones worked out when it is read. */
const ENGINE_FIELDS: FieldMap = {
  photo_consent: { kind: "boolean", label: "Fotoğraf izni var" },
  notes: { kind: "text", label: "Not", multiline: true, maxLength: 2000 },
  group: {
    kind: "ref",
    label: { term: "group" },
    record: "group",
    display: "name",
    table: "membership_group",
    readOnly: true,
  },
  units: { kind: "text", label: { term: "unit" }, readOnly: true },
  owed: { kind: "number", label: "Borç", scale: "kurus", readOnly: true },
  is_missing_document: {
    kind: "boolean",
    label: "Belgesi eksik",
    readOnly: true,
  },
};

/**
 * Kişi (`party.contact`): domain-party's contact with its roles and the engine's own row beside
 * it (`membership_person`). What it owes is its own account and the family accounts it is in.
 */
const contactRecord = ({
  roles,
  fields = {},
  hasGroups = true,
  hasPhotoConsent = true,
}: ContactOptions): RecordDefinition => {
  const card = omit(
    contactFields({
      kinds: [{ value: "person", label: { term: "person" } }],
      person: true,
      status: true,
      roles: roles.map(roleOption),
    }),
    "kind",
    "balance",
    "overdue",
    "is_overdue",
    "last_movement",
    "preferred_channel",
    "source"
  );
  const cardFields: FieldMap = {
    ...card,
    // The words of the list's tabs.
    status: {
      ...card["status"],
      options: [
        { value: "active", label: "Aktif" },
        { value: "passive", label: "Ayrıldı" },
      ],
    } as FieldMap[string],
    [`role_${roles[0] as string}`]: {
      ...card[`role_${roles[0] as string}`],
      default: true,
    } as FieldMap[string],
    ...fields,
    ...(hasPhotoConsent ? ENGINE_FIELDS : omit(ENGINE_FIELDS, "photo_consent")),
    role: {
      kind: "choice",
      label: "Rolü",
      readOnly: true,
      options: roles.map(roleOption),
    },
  };
  return defineRecord({
    id: "contact",
    module: "party",
    class: "main",
    channel: "party.contact",
    terms: { one: "person", many: "person.plural" },
    fields: cardFields,
    title: "name",
    list: {
      columns: [
        { field: "name" },
        { field: "role", sortable: false, priority: 2 },
        hasGroups
          ? { field: "group", sortable: false, priority: 1 }
          : { field: "units", sortable: false, priority: 1 },
        { field: "phone", priority: 3 },
        { field: "owed", sortable: false },
        { field: "is_missing_document", sortable: false, priority: 4 },
      ],
      defaultSort: { field: "name", direction: "asc" },
      filters: [
        { id: "role", label: "Rolü", field: "role", kind: "choice" },
        ...(hasGroups
          ? [
              {
                id: "group",
                label: { term: "group" },
                field: "group",
                kind: "ref",
              } as const,
            ]
          : []),
        ...contactFilters(["status", "debtor"]),
        {
          id: "missing",
          label: "Belgesi eksik",
          field: "is_missing_document",
          kind: "boolean",
        },
      ],
    },
    import: {
      duplicates: ["phone", "tax_number"],
      headers: {
        name: [
          "ad soyad",
          "adı soyadı",
          "isim",
          "öğrenci",
          "çocuk",
          "sporcu",
          "üye",
          "sakin",
          "malik",
          "kiracı",
        ],
        phone: ["telefon", "cep", "cep telefonu", "gsm"],
        email: ["e-posta", "eposta", "mail"],
        birth_date: ["doğum tarihi", "doğum günü"],
        tax_number: ["tc", "tc kimlik no", "kimlik no", "tckn"],
        opening_balance: ["borç", "bakiye", "önceki borcu", "devir"],
        notes: ["not", "açıklama"],
      },
    },
    export: {
      columns: [
        "name",
        ...roles.map((role) => `role_${role}`),
        "phone",
        "email",
        "birth_date",
        "tax_number",
        "address",
        "district",
        "city",
        "person_no",
        "card_no",
        "status",
        "owed",
        ...Object.keys(fields),
        ...(hasPhotoConsent ? ["photo_consent"] : []),
        "notes",
      ],
    },
    print: false,
  });
};

/** The card with every role and no sector field: what the channels are named from. */
const CONTACT = contactRecord({ roles: ROLES });

const ACCOUNT_CARD: FieldMap = omit(
  contactFields({
    kinds: [...ACCOUNT_KIND_OPTIONS],
  }),
  "preferred_channel",
  "source",
  "email"
);
const ACCOUNT_FIELDS: FieldMap = {
  ...ACCOUNT_CARD,
  // The payer's own, written on their card.
  phone: { ...ACCOUNT_CARD["phone"], readOnly: true } as FieldMap[string],
  kind: {
    kind: "choice",
    label: "Tür",
    required: true,
    default: "family",
    options: [...ACCOUNT_KIND_OPTIONS],
  },
  contact: {
    kind: "ref",
    label: "Ödeyen",
    record: "contact",
    display: "name",
    table: "party_contact",
    required: true,
    help: "Borç bu kişiden istenir; hatırlatma ve belge ona yazılır.",
  },
  members: {
    kind: "ref-list",
    label: { term: "person.plural" },
    record: "contact",
    display: "name",
    table: "party_contact",
    help: "Borcu birlikte izlenenler.",
  },
  last_payment: { kind: "date", label: "Son tahsilat", readOnly: true },
  is_due: { kind: "boolean", label: "Vadesi gelen", readOnly: true },
};

/**
 * Hesap (`party.account`): who pays and for whom. A person's own account opens with the person; a
 * family's and a flat's are records of their own with the people in them (ORTAK section 17).
 */
const ACCOUNT = defineRecord({
  id: "account",
  module: "party",
  class: "main",
  channel: "party.account",
  terms: { one: "account", many: "account.plural" },
  fields: ACCOUNT_FIELDS,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "kind", sortable: false, priority: 1 },
      { field: "balance" },
      { field: "last_payment", sortable: false, priority: 2 },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      ...contactFilters(["kind", "debtor", "overdue"]),
      { id: "due", label: "Vadesi gelen", field: "is_due", kind: "boolean" },
    ],
  },
  import: false,
  export: {
    columns: [
      "name",
      "kind",
      "contact",
      "phone",
      "tax_number",
      "tax_office",
      "address",
      "district",
      "city",
      "opening_balance",
      "balance",
    ],
  },
  print: false,
});

/** The bonds between two people the program keeps, `person` being the student's side. */
const BOND_KINDS = Object.freeze([
  { value: "guardian", label: "Veli" },
  { value: "sibling", label: "Kardeş" },
  { value: "pickup", label: "Teslim alabilir" },
  { value: "emergency", label: "Acil durumda aranır" },
] as const);

/** The filter of those the business counts as its own: here now, and more than another's guardian. */
const activePeople = (
  roles: readonly PersonRole[]
): { status: string[]; role: string[] } => ({
  status: ["active"],
  role: roles.filter((role) => role !== "guardian"),
});

type BondKind = (typeof BOND_KINDS)[number]["value"];

export type { BondKind, ContactOptions, PersonRole };
export { ACCOUNT, activePeople, BOND_KINDS, CONTACT, contactRecord, ROLES };

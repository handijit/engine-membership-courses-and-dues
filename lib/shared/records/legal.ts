import { defineRecord } from "@handijitcom/engine-kit";

/** A pursuit's kind of file; its stages are `LEGAL_STAGES`. */
const LEGAL_FILE = "membership_legal";

/** Where a debt's pursuit stands; the last two close its file. */
const LEGAL_STAGES = Object.freeze([
  { value: "opened", label: "Dosya açıldı" },
  { value: "enforcement", label: "İcra takibinde" },
  { value: "court", label: "Davada" },
  { value: "settled", label: "Borç ödendi" },
  { value: "dropped", label: "Takipten vazgeçildi" },
] as const);

type LegalStage = (typeof LEGAL_STAGES)[number]["value"];

/** Hukuki takip dosyası (`billing.legal`): an account's unpaid debts pursued at law. */
const LEGAL = defineRecord({
  id: "legal",
  module: "billing",
  class: "main",
  channel: "billing.legal",
  terms: { one: "legal", many: "legal.plural" },
  fields: {
    account: {
      kind: "ref",
      label: { term: "account" },
      record: "account",
      display: "name",
      table: "party_account",
      readOnly: true,
    },
    stage: {
      kind: "choice",
      label: "Durum",
      required: true,
      default: "opened",
      options: LEGAL_STAGES,
    },
    reference: {
      kind: "text",
      label: "Dosya no",
      search: true,
      maxLength: 60,
      help: "İcra dairesinin ya da mahkemenin verdiği numara.",
    },
    note: {
      kind: "text",
      label: "Not",
      multiline: true,
      maxLength: 1000,
      help: "Avukatın adı ve telefonu, görüşmeler.",
    },
    opened_on: { kind: "date", label: "Açılış", readOnly: true },
    closed_on: { kind: "date", label: "Kapanış", readOnly: true },
    amount: {
      kind: "number",
      label: "Takibe alınan",
      scale: "kurus",
      readOnly: true,
    },
    remaining: {
      kind: "number",
      label: "Kalan",
      scale: "kurus",
      readOnly: true,
    },
    is_open: { kind: "boolean", label: "Sürüyor", readOnly: true },
  },
  title: "reference",
  list: {
    columns: [
      { field: "account", sortable: false },
      { field: "opened_on" },
      { field: "reference", sortable: false },
      { field: "stage", sortable: false },
      { field: "remaining", sortable: false },
    ],
    defaultSort: { field: "opened_on", direction: "desc" },
    filters: [
      { id: "stage", label: "Durum", field: "stage", kind: "choice" },
      { id: "open", label: "Sürüyor", field: "is_open", kind: "boolean" },
      {
        id: "account",
        label: { term: "account" },
        field: "account",
        kind: "ref",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "account",
      "opened_on",
      "reference",
      "stage",
      "amount",
      "remaining",
      "closed_on",
      "note",
    ],
  },
  print: false,
});

export type { LegalStage };
export { LEGAL, LEGAL_FILE, LEGAL_STAGES };

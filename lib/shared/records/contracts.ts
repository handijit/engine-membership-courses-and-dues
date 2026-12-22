import { contactFields } from "@handijitcom/domain-party";
import { defineRecord } from "@handijitcom/engine-kit";

import { omit } from "../omit";

/** How many days before its end a contract is told of, until it is written otherwise. */
const CONTRACT_WARN_DAYS = 30;

const CONTRACT_STATES = Object.freeze([
  { value: "active", label: "Etkin" },
  { value: "ending", label: "Bitecek" },
  { value: "ended", label: "Bitti" },
  { value: "terminated", label: "Sonlandırıldı" },
] as const);
type ContractState = (typeof CONTRACT_STATES)[number]["value"];

/** Firma (`contracts.partner`): the other side of a contract, a card that is no person's. */
const PARTNER = defineRecord({
  id: "partner",
  module: "contracts",
  class: "main",
  channel: "contracts.partner",
  terms: { one: "partner", many: "partner.plural" },
  fields: {
    ...omit(
      contactFields({ kinds: [{ value: "company", label: "Firma" }] }),
      "kind",
      "overdue",
      "is_overdue",
      "is_debtor",
      "last_movement",
      "opening_balance",
      "preferred_channel",
      "source"
    ),
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "phone" }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: false,
  export: false,
  print: false,
});

/** Sözleşme (`contracts.contract`): with whom, for what, until when, and what it is worth. */
const CONTRACT = defineRecord({
  id: "partner_contract",
  module: "contracts",
  class: "main",
  channel: "contracts.contract",
  terms: { one: "partnerContract", many: "partnerContract.plural" },
  fields: {
    partner: {
      kind: "text",
      label: { term: "partner" },
      required: true,
      maxLength: 160,
      help: "Firmanın adı. Kayıtlı bir firmanın adını yazarsanız sözleşme ona eklenir.",
    },
    subject: {
      kind: "text",
      label: "Konusu",
      required: true,
      search: true,
      maxLength: 160,
    },
    starts_on: { kind: "date", label: "Başlangıç", required: true },
    ends_on: { kind: "date", label: "Bitiş", required: true },
    amount: {
      kind: "number",
      label: "Bedeli",
      scale: "kurus",
      min: 1,
      help: "Bu sürenin tamamı için, KDV dahil.",
    },
    warn_days: {
      kind: "integer",
      label: "Kaç gün önce hatırlatılsın",
      required: true,
      default: CONTRACT_WARN_DAYS,
      min: 0,
      max: 365,
    },
    scope: {
      kind: "text",
      label: { term: "partnerScope" },
      multiline: true,
      maxLength: 4000,
      help: "Her satıra bir madde.",
    },
    note: { kind: "text", label: "Not", multiline: true, maxLength: 1000 },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: CONTRACT_STATES,
    },
    days_left: { kind: "integer", label: "Kalan gün", readOnly: true },
  },
  title: "subject",
  list: {
    columns: [
      { field: "partner", sortable: false },
      { field: "subject", sortable: false },
      { field: "ends_on" },
      { field: "days_left", sortable: false },
      { field: "amount", sortable: false },
      { field: "state", sortable: false },
    ],
    defaultSort: { field: "ends_on", direction: "asc" },
    filters: [{ id: "state", label: "Durum", field: "state", kind: "choice" }],
  },
  import: false,
  export: {
    columns: [
      "partner",
      "subject",
      "starts_on",
      "ends_on",
      "amount",
      "state",
      "scope",
      "note",
    ],
  },
  print: false,
});

export type { ContractState };
export { CONTRACT, CONTRACT_STATES, CONTRACT_WARN_DAYS, PARTNER };

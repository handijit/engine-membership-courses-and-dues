import { ACCOUNT_FIELDS } from "@handijitcom/domain-treasury";
import { defineRecord } from "@handijitcom/engine-kit";

/** Where the business's money stands. */
const MONEY_ACCOUNT_KINDS = Object.freeze([
  { value: "cash", label: "Kasa" },
  { value: "bank", label: "Banka" },
  { value: "pos", label: "POS" },
] as const);

const CATEGORY_KINDS = Object.freeze([
  { value: "expense", label: "Gider" },
  { value: "income", label: "Gelir" },
] as const);

/** Kasa, banka, POS (`treasury.account`): an account of `domain-treasury`. */
const MONEY_ACCOUNT = defineRecord({
  id: "money_account",
  module: "treasury",
  class: "main",
  channel: "treasury.account",
  terms: { one: "moneyAccount", many: "moneyAccount.plural" },
  fields: {
    name: { ...ACCOUNT_FIELDS.name, label: "Ad" },
    kind: { ...ACCOUNT_FIELDS.kind, options: MONEY_ACCOUNT_KINDS },
    opening_balance: {
      ...ACCOUNT_FIELDS.opening_balance,
      help: "Bugün içindeki para.",
    },
    bank_name: ACCOUNT_FIELDS.bank_name,
    branch: ACCOUNT_FIELDS.branch,
    iban: ACCOUNT_FIELDS.iban,
    account_no: ACCOUNT_FIELDS.account_no,
    is_active: ACCOUNT_FIELDS.is_active,
    balance: ACCOUNT_FIELDS.balance,
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "kind", sortable: false },
      { field: "balance" },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [{ id: "kind", label: "Tür", field: "kind", kind: "choice" }],
  },
  import: false,
  export: {
    columns: [
      "name",
      "kind",
      "bank_name",
      "branch",
      "iban",
      "account_no",
      "balance",
    ],
  },
  print: false,
});

/** Gider ya da gelir kalemi (`treasury.category`). */
const CASH_CATEGORY = defineRecord({
  id: "cash_category",
  module: "treasury",
  class: "main",
  channel: "treasury.category",
  terms: { one: "cashCategory", many: "cashCategory.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true, maxLength: 80 },
    kind: {
      kind: "choice",
      label: "Gelir ya da gider",
      required: true,
      default: "expense",
      options: CATEGORY_KINDS,
    },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "kind", sortable: false }],
    defaultSort: { field: "name", direction: "asc" },
    filters: [{ id: "kind", label: "Tür", field: "kind", kind: "choice" }],
  },
  import: false,
  export: { columns: ["name", "kind"] },
  print: false,
});

/** Gider (`treasury.expense`): money that left a till or a bank. A change takes it back and writes it anew. */
const EXPENSE = defineRecord({
  id: "expense",
  module: "treasury",
  class: "main",
  channel: "treasury.expense",
  terms: { one: "expense", many: "expense.plural" },
  fields: {
    date: { kind: "date", label: "Tarih", required: true },
    category: {
      kind: "ref",
      label: { term: "cashCategory" },
      record: "cash_category",
      display: "name",
      table: "treasury_category",
      required: true,
    },
    amount: {
      kind: "number",
      label: "Tutar",
      scale: "kurus",
      required: true,
      min: 1,
    },
    account: {
      kind: "ref",
      label: { term: "moneyAccount" },
      record: "money_account",
      display: "name",
      table: "treasury_account",
      required: true,
    },
    vat_rate: { kind: "number", label: "KDV oranı (%)", scale: "pct2", min: 0 },
    party_name: { kind: "text", label: "Kime ödendi", maxLength: 200 },
    document_ref: { kind: "text", label: "Belge no", maxLength: 60 },
    description: { kind: "text", label: "Açıklama", maxLength: 300 },
    category_name: {
      kind: "text",
      label: { term: "cashCategory" },
      readOnly: true,
    },
    account_name: {
      kind: "text",
      label: { term: "moneyAccount" },
      readOnly: true,
    },
    is_taken_back: { kind: "boolean", label: "Geri alındı", readOnly: true },
    is_shared: { kind: "boolean", label: "Dağıtıldı", readOnly: true },
  },
  title: "description",
  list: {
    columns: [
      { field: "date" },
      { field: "category_name", sortable: false },
      { field: "description", sortable: false, priority: 2 },
      { field: "account_name", sortable: false, priority: 3 },
      { field: "amount" },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      {
        id: "category",
        label: { term: "cashCategory" },
        field: "category",
        kind: "ref",
      },
      {
        id: "account",
        label: { term: "moneyAccount" },
        field: "account",
        kind: "ref",
      },
    ],
  },
  import: {
    headers: {
      date: ["Tarih", "Gider tarihi"],
      category: ["Gider kalemi", "Kalem", "Tür"],
      amount: ["Tutar", "Ödenen"],
      account: ["Kasa", "Banka", "Ödendiği yer"],
      vat_rate: ["KDV"],
      party_name: ["Kime", "Firma"],
      document_ref: ["Belge no", "Fiş no"],
      description: ["Açıklama"],
    },
  },
  export: {
    columns: [
      "date",
      "category_name",
      "amount",
      "account_name",
      "vat_rate",
      "party_name",
      "document_ref",
      "description",
    ],
  },
  print: false,
});

export {
  CASH_CATEGORY,
  CATEGORY_KINDS,
  EXPENSE,
  MONEY_ACCOUNT,
  MONEY_ACCOUNT_KINDS,
};

import type { FieldIssue } from "@handijitcom/data";
import {
  COMMISSION_RULE_FIELDS,
  COMMISSION_TEXTS,
} from "@handijitcom/domain-commission";
import { defineRecord } from "@handijitcom/engine-kit";

/** What a lesson is paid by; the last is a part of what its people pay for it. */
const EARNING_METHODS = Object.freeze([
  { value: "per_session", label: "{term:lesson} başına" },
  { value: "hourly", label: "Saat başına" },
  { value: "per_participant", label: "Gelen kişi başına" },
  { value: "percent", label: "{term:lesson} ücretinden yüzde" },
] as const);

type Texts = { readonly [key: string]: string | Texts };

/** Texts of domain-commission with its "prim" said as "hakediş": the two take the same endings. */
const asEarnings = <T extends object>(texts: T): T =>
  Object.fromEntries(
    Object.entries(texts as Texts).map(([key, text]) => [
      key,
      typeof text === "string"
        ? text.replaceAll(/\bprim/g, "hakediş").replaceAll(/\bPrim/g, "Hakediş")
        : asEarnings(text),
    ])
  ) as T;

const worded = asEarnings(COMMISSION_TEXTS);
/**
 * The module's words in a course: a lesson is paid for, not a repair. They are read once, before the
 * kind of business is chosen, so none of them names the lesson.
 */
const EARNING_TEXTS: typeof COMMISSION_TEXTS = {
  ...worded,
  errors: {
    ...worded.errors,
    periodChanged:
      "{label} hesaplandıktan sonra yoklamalar ya da kurallar değişti; hakedişi yeniden hesaplayıp denetleyin.",
  },
  periods: { ...worded.periods, paymentCategory: "Maaş ve ücret" },
  statement: {
    ...worded.statement,
    jobs: "Yoklama sayısı",
    base: "Toplam ücret",
    reference: "Dayanağı",
  },
  warnings: { ...worded.warnings, no_measure: "Ücreti yok" },
} as typeof COMMISSION_TEXTS;

/** Ücret kuralı (`commission.rule`): what a teacher earns by a lesson. */
const PAY_RULE = defineRecord({
  id: "pay_rule",
  module: "commission",
  class: "main",
  channel: "commission.rule",
  terms: { one: "payRule", many: "payRule.plural" },
  fields: {
    name: COMMISSION_RULE_FIELDS.name,
    method: {
      ...COMMISSION_RULE_FIELDS.method,
      label: "Nasıl",
      default: "per_session",
      options: EARNING_METHODS,
    },
    amount: {
      ...COMMISSION_RULE_FIELDS.amount,
      help: "{term:lesson}, saat ya da kişi başına ödenen.",
    },
    rate: {
      ...COMMISSION_RULE_FIELDS.rate,
      label: "Oran (%)",
      max: 10_000,
      help: "Yalnız yüzdede; KDV dahil {lower:lesson} ücretinden alınır.",
    },
    min_participants: {
      ...COMMISSION_RULE_FIELDS.min_participants,
      help: "Yalnız kişi başına ödemede.",
    },
    floor_amount: COMMISSION_RULE_FIELDS.floor_amount,
    employee: {
      ...COMMISSION_RULE_FIELDS.employee,
      label: { term: "staff" },
      help: "Boş bırakılırsa herkes.",
    },
    groups: {
      kind: "ref-list",
      label: { term: "group.plural" },
      record: "group",
      display: "name",
      table: "membership_group",
      help: "Boş bırakılırsa hepsi.",
    },
    skills: {
      kind: "ref-list",
      label: { term: "skill.plural" },
      record: "skill",
      display: "name",
      table: "employee_skill",
      help: "Boş bırakılırsa hepsi.",
    },
    valid_from: COMMISSION_RULE_FIELDS.valid_from,
    valid_until: COMMISSION_RULE_FIELDS.valid_until,
    active: { ...COMMISSION_RULE_FIELDS.active, label: "Kullanımda" },
  },
  title: "name",
  rules: (row): FieldIssue[] =>
    row["method"] === "percent"
      ? row["rate"]
        ? []
        : [{ field: "rate", message: "Oranı yazın." }]
      : row["amount"]
        ? []
        : [{ field: "amount", message: "Tutarı yazın." }],
  list: {
    columns: [
      { field: "name" },
      { field: "method", sortable: false },
      { field: "amount", sortable: false },
      { field: "rate", sortable: false },
      { field: "employee", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: false,
  export: { columns: ["name", "method", "amount", "rate", "employee"] },
  print: false,
});

export { asEarnings, EARNING_TEXTS, EARNING_METHODS, PAY_RULE };

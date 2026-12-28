import type { FieldIssue } from "@handijitcom/data";
import { EXEMPTION_FIELD } from "@handijitcom/domain-commercial-document";
import { defineRecord } from "@handijitcom/engine-kit";
import type { RecordDefinition } from "@handijitcom/engine-kit";

import { active, activeFilter, WEEKDAYS } from "./common";
import { UNIT_KINDS } from "./units";
import type { RefundRegime } from "../rules/refund";
import { recordWithout } from "./without";

const SERVICE_KINDS = Object.freeze([
  { value: "membership", label: "Üyelik" },
  // Named by the program's own word for a period (`serviceRecord`).
  { value: "term_course", label: "{term:period} kaydı" },
  { value: "entitlement_pack", label: { term: "entitlement" } },
  { value: "dues", label: "Aidat" },
  { value: "one_time", label: "Tek seferlik" },
] as const);

const BILLING_PERIODS = Object.freeze([
  { value: "once", label: "Bir kez" },
  { value: "monthly", label: "Her ay" },
  { value: "quarterly", label: "3 ayda bir" },
  { value: "yearly", label: "Yılda bir" },
  { value: "installments", label: "Taksitli" },
] as const);

const ENTITLEMENT_UNITS = Object.freeze([
  { value: "session", label: { term: "lesson" } },
  { value: "minute", label: "Dakika" },
  { value: "entry", label: "Giriş" },
] as const);

/** Whose rule a refund follows (YASAL.md): the business sets no deduction of its own. */
const REFUND_REGIMES = Object.freeze([
  { value: "meb", label: "MEB izinli kurum" },
  { value: "creche", label: "Kreş ve gündüz bakımevi" },
  { value: "subscription", label: "Üyelik sözleşmesi" },
] as const);

type WindowRow = {
  readonly weekday: string;
  readonly starts_at: string;
  readonly ends_at: string;
};

const issue = (field: string, message: string): FieldIssue => ({
  field,
  message,
});

/** What a service's fields ask of each other. */
const serviceIssues = (
  row: Readonly<Record<string, unknown>>
): FieldIssue[] => {
  // A program that counts no rights has none of these fields.
  const windows = (row["windows"] ?? []) as readonly WindowRow[];
  const hasUnit = (row["entitlement_unit"] ?? null) !== null;
  const hasAmount = (row["entitlement_amount"] ?? null) !== null;
  return [
    ...(row["kind"] === "entitlement_pack" && !hasAmount
      ? [issue("entitlement_amount", "Kaç hak verildiğini yazın.")]
      : []),
    // Its rights are given once: dues of every month would be asked for ten lessons over and over.
    ...(row["kind"] === "entitlement_pack" &&
    ["monthly", "quarterly", "yearly"].includes(row["billing_period"] as string)
      ? [
          issue(
            "billing_period",
            "Hak paketi her ay ücret yazmaz. “Bir kez” ya da “Taksitli” seçin."
          ),
        ]
      : []),
    ...((hasAmount || row["kind"] === "entitlement_pack") && !hasUnit
      ? [issue("entitlement_unit", "Hakkın birimini seçin.")]
      : []),
    ...(typeof row["valid_from"] === "string" &&
    typeof row["valid_to"] === "string" &&
    row["valid_to"] < row["valid_from"]
      ? [issue("valid_to", "Bitiş başlangıçtan önce olamaz.")]
      : []),
    ...(windows.some((each) => each.ends_at <= each.starts_at)
      ? [issue("windows", "Bitiş saati başlangıçtan sonra olmalı.")]
      : []),
  ];
};

const revenueItem = {
  kind: "ref",
  label: { term: "revenueItem" },
  record: "revenue_item",
  display: "name",
  table: "billingschedule_revenue_item",
} as const;

/** Hizmet (`catalog.service`): what is sold, its price and the rules of its use. */
const SERVICE = defineRecord({
  id: "service",
  module: "catalog",
  class: "main",
  channel: "catalog.service",
  terms: { one: "service", many: "service.plural" },
  fields: {
    code: {
      kind: "code",
      label: "Kod",
      maxLength: 30,
      search: true,
      sequence: { key: "membership.service", prefix: "H", width: 3 },
    },
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 120,
    },
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "membership",
      options: SERVICE_KINDS,
    },
    price: {
      kind: "number",
      label: "Fiyat (KDV dahil)",
      scale: "kurus",
      required: true,
      min: 0,
    },
    vat_pct2: {
      kind: "number",
      label: "KDV oranı (%)",
      scale: "pct2",
      min: 0,
      max: 10_000,
      help: "Boşsa ücret kaleminin, o da boşsa Firma ayarındaki oran geçerlidir. KDV’siz satılıyorsa 0 yazın.",
    },
    exemption_code: {
      ...EXEMPTION_FIELD,
      visibleWhen: { field: "vat_pct2", is: [0] },
    },
    revenue_item: { ...revenueItem, required: true },
    billing_period: {
      kind: "choice",
      label: "Ödeme",
      required: true,
      default: "monthly",
      options: BILLING_PERIODS,
    },
    max_installments: {
      kind: "integer",
      label: "En çok taksit",
      min: 1,
      max: 60,
      help: "Boşsa sınır yoktur.",
    },
    duration_days: {
      kind: "integer",
      label: "Süre (gün)",
      min: 1,
      max: 3660,
    },
    entitlement_unit: {
      kind: "choice",
      label: "Hak birimi",
      options: ENTITLEMENT_UNITS,
    },
    entitlement_amount: {
      kind: "integer",
      label: "Verilen hak",
      min: 1,
      max: 100_000,
    },
    expires_after_days: {
      kind: "integer",
      label: "Hakkın süresi (gün)",
      min: 1,
      max: 3660,
      help: "Boşsa hizmetin süresi kadardır.",
    },
    freeze_allowance_days: {
      kind: "integer",
      label: "Dondurma hakkı (gün)",
      min: 0,
      max: 366,
    },
    freeze_allowance_count: {
      kind: "integer",
      label: "En çok kaç kez dondurulur",
      min: 0,
      max: 60,
    },
    cancel_window_min: {
      kind: "integer",
      label: "Kaç dakika kala iptal edilir",
      min: 0,
      max: 10_080,
      help: "Daha geç bildirilen iptal haktan düşer.",
    },
    unit_type: {
      kind: "choice",
      label: "Nerede verilir",
      options: UNIT_KINDS,
    },
    level: {
      kind: "ref",
      label: { term: "level" },
      record: "level",
      display: "name",
      table: "membership_level",
    },
    windows: {
      kind: "rows",
      label: "Giriş saatleri",
      maxRows: 28,
      columns: {
        weekday: {
          kind: "choice",
          label: "Gün",
          required: true,
          options: WEEKDAYS,
        },
        starts_at: {
          kind: "time-of-day",
          label: "Başlangıç",
          required: true,
        },
        ends_at: { kind: "time-of-day", label: "Bitiş", required: true },
      },
    },
    refund_regime: {
      kind: "choice",
      label: "İade kuralı",
      options: REFUND_REGIMES,
      help: "İadeyi mevzuat belirler; ayrıca kesinti yapılmaz.",
    },
    absence_credit: {
      kind: "number",
      label: "Gelmediği gün için düşülen",
      scale: "kurus",
      min: 1,
      help: "Mazeretli her gün için sonraki aidattan düşülür.",
    },
    arrival_charge: {
      kind: "number",
      label: "Geldiği gün için eklenen",
      scale: "kurus",
      min: 1,
    },
    valid_from: { kind: "date", label: "Satış başlangıcı" },
    valid_to: { kind: "date", label: "Satış bitişi" },
    active,
  },
  title: "name",
  rules: serviceIssues,
  list: {
    columns: [
      { field: "code", priority: 2 },
      { field: "name" },
      { field: "kind", priority: 1 },
      { field: "price" },
      { field: "billing_period", priority: 3 },
      { field: "active", priority: 4 },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      activeFilter,
    ],
  },
  import: false,
  export: {
    columns: [
      "code",
      "name",
      "kind",
      "price",
      "vat_pct2",
      "revenue_item",
      "billing_period",
      "duration_days",
      "entitlement_unit",
      "entitlement_amount",
      "active",
    ],
  },
  print: false,
});

/** What of a service is about lessons and entries: how many, until when, and their freezing. */
const RIGHT_FIELDS = [
  "entitlement_unit",
  "entitlement_amount",
  "expires_after_days",
  "freeze_allowance_days",
  "freeze_allowance_count",
  "cancel_window_min",
  "windows",
  "absence_credit",
  "arrival_charge",
] as const;

type ServiceKind = (typeof SERVICE_KINDS)[number]["value"];
type BillingPeriod = (typeof BILLING_PERIODS)[number]["value"];

/** What a program sells: the kinds it offers, and what a new service comes with. */
type ServiceOffer = {
  /** The kinds in the list, the first a new service's. Default every kind. */
  readonly kinds?: readonly ServiceKind[];
  /** How a new service is paid. Default every month. */
  readonly billing?: BillingPeriod;
  /** Whose refund rule and contract a service that says none has. Default a membership's. */
  readonly regime?: RefundRegime;
  /** Sport is done: the contract tells who is unfit for it to ask a doctor. */
  readonly isSport?: boolean;
};

/** The service of a program: what it sells, whether it counts lessons or entries (`hasRights`). */
const serviceRecord = ({
  hasRights,
  offer: { kinds, billing = "monthly", regime },
  period,
}: {
  readonly hasRights: boolean;
  readonly offer: ServiceOffer;
  /** The program's word for a term ("Dönem", "Sezon"). */
  readonly period: string;
}): RecordDefinition => {
  const base: RecordDefinition = hasRights
    ? SERVICE
    : recordWithout(SERVICE, RIGHT_FIELDS);
  const options = SERVICE_KINDS.filter(
    ({ value }) =>
      (hasRights || value !== "entitlement_pack") &&
      (kinds === undefined || kinds.includes(value))
  ).map((kind) =>
    kind.value === "term_course" ? { ...kind, label: `${period} kaydı` } : kind
  );
  return defineRecord({
    ...base,
    fields: {
      ...base.fields,
      kind: {
        ...SERVICE.fields.kind,
        default: kinds?.[0] ?? SERVICE.fields.kind.default,
        options,
      },
      billing_period: { ...SERVICE.fields.billing_period, default: billing },
      ...(regime === undefined
        ? {}
        : {
            refund_regime: { ...SERVICE.fields.refund_regime, default: regime },
          }),
    },
  });
};

/** Ücret kalemi (`catalog.revenue-item`): what income is grouped by, with its late rule. */
const REVENUE_ITEM = defineRecord({
  id: "revenue_item",
  module: "catalog",
  class: "main",
  channel: "catalog.revenue-item",
  terms: { one: "revenueItem", many: "revenueItem.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true, maxLength: 100 },
    late_rule: {
      kind: "ref",
      label: { term: "lateRule" },
      record: "late_rule",
      display: "name",
      table: "billingschedule_late_rule",
    },
    active,
    vat_pct2: {
      kind: "number",
      label: "KDV oranı (%)",
      scale: "pct2",
      min: 0,
      max: 10_000,
      help: "Boşsa Firma ayarındaki oran geçerlidir. KDV’siz alınıyorsa 0 yazın.",
    },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "late_rule", sortable: false },
      { field: "active", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [activeFilter],
  },
  import: false,
  export: false,
  print: false,
});

/** Gecikme kuralı (`catalog.late-rule`): simple interest by the day, never compound. */
const LATE_RULE = defineRecord({
  id: "late_rule",
  module: "catalog",
  class: "main",
  channel: "catalog.late-rule",
  terms: { one: "lateRule", many: "lateRule.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true, maxLength: 100 },
    rate_pct2: {
      kind: "number",
      label: "Aylık oran (%)",
      scale: "pct2",
      required: true,
      min: 0,
      max: 10_000,
      help: "Gecikilen her gün için aylık oranın otuzda biri işler.",
    },
    grace_days: {
      kind: "integer",
      label: "Kaç gün beklenir",
      required: true,
      default: 0,
      min: 0,
      max: 90,
    },
    active,
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "rate_pct2", sortable: false },
      { field: "grace_days", sortable: false },
      { field: "active", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [activeFilter],
  },
  import: false,
  export: false,
  print: false,
});

const DISCOUNT_WHEN = Object.freeze([
  { value: "sibling", label: "Kardeşi kayıtlıysa" },
  { value: "cash", label: "Peşin öderse" },
  { value: "early", label: "Son güne kadar kaydolursa" },
  { value: "manual", label: "Kayıtta elle seçilir" },
] as const);

/** İndirim (`catalog.discount`): domain-promotion's rule in the words of an enrolment. */
const DISCOUNT = defineRecord({
  id: "discount",
  module: "catalog",
  class: "main",
  channel: "catalog.discount",
  terms: { one: "discount", many: "discount.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true, maxLength: 100 },
    rate_pct2: {
      kind: "number",
      label: "Oran (%)",
      scale: "pct2",
      required: true,
      min: 1,
      max: 10_000,
    },
    when: {
      kind: "choice",
      label: "Ne zaman",
      required: true,
      default: "manual",
      options: DISCOUNT_WHEN,
    },
    until: { kind: "date", label: "Son gün" },
    service: {
      kind: "ref",
      label: "Yalnız bu hizmette",
      record: "service",
      display: "name",
      table: "membership_service",
    },
    joins: {
      kind: "boolean",
      label: "Öteki indirimlerle birleşir",
      default: true,
      help: "İşaretli değilse tek başına uygulanır; birleşenlerle karşılaştırılır, yüksek olan verilir.",
    },
    order_no: {
      kind: "integer",
      label: "Sıra",
      required: true,
      default: 10,
      min: 0,
      max: 1000,
      help: "Küçük olan önce düşülür; sonraki, kalan tutardan düşer.",
    },
    active,
  },
  title: "name",
  rules: (row) =>
    row.when === "early" && row.until === null
      ? [issue("until", "Erken kaydın son gününü yazın.")]
      : [],
  list: {
    columns: [
      { field: "name" },
      { field: "rate_pct2", sortable: false },
      { field: "when", sortable: false },
      { field: "joins", sortable: false },
      { field: "active", sortable: false },
    ],
    defaultSort: { field: "order_no", direction: "asc" },
    filters: [activeFilter],
  },
  import: false,
  export: false,
  print: false,
});

export type { ServiceOffer };
export {
  BILLING_PERIODS,
  DISCOUNT,
  DISCOUNT_WHEN,
  ENTITLEMENT_UNITS,
  LATE_RULE,
  REFUND_REGIMES,
  REVENUE_ITEM,
  SERVICE,
  serviceRecord,
  SERVICE_KINDS,
};

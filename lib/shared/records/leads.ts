import { defineRecord } from "@handijitcom/engine-kit";

/** How far one who asked has come; the last two close it. */
const LEAD_STAGES = Object.freeze([
  { value: "new", label: "Yeni" },
  { value: "contacted", label: "Görüşüldü" },
  { value: "trial", label: "Deneme dersi" },
  { value: "enrolled", label: "Kayıt" },
  { value: "lost", label: "Kayıp" },
] as const);

type LeadStage = (typeof LEAD_STAGES)[number]["value"];

const LEAD_SOURCES = Object.freeze([
  // Said by nobody: a list from Excel and a form left as it is.
  { value: "unknown", label: "Sorulmadı" },
  { value: "walk_in", label: "Kapıdan geldi" },
  { value: "phone", label: "Telefon" },
  { value: "referral", label: "Tavsiye" },
  { value: "social", label: "Sosyal medya" },
  { value: "search", label: "İnternet araması" },
  { value: "other", label: "Diğer" },
] as const);

const LOST_REASONS = Object.freeze([
  { value: "price", label: "Fiyat" },
  { value: "time", label: "Saatler uymadı" },
  { value: "elsewhere", label: "Başka yere gitti" },
  { value: "gave_up", label: "Vazgeçti" },
  { value: "unreachable", label: "Ulaşılamadı" },
  { value: "other", label: "Diğer" },
] as const);

const service = {
  kind: "ref",
  label: { term: "service" },
  record: "service",
  display: "name",
  table: "membership_service",
} as const;

/** Aday (`leads.opportunity`): one who asked and is not a member yet. */
const LEAD = defineRecord({
  id: "lead",
  module: "leads",
  class: "main",
  channel: "leads.opportunity",
  terms: { one: "lead", many: "lead.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad soyad",
      required: true,
      search: true,
      maxLength: 200,
    },
    phone: {
      kind: "phone",
      label: "Telefon",
      search: true,
    },
    service: { ...service, label: "İlgilendiği" },
    source: {
      kind: "choice",
      label: "Nereden duydu",
      required: true,
      default: "unknown",
      options: LEAD_SOURCES,
    },
    owner: {
      kind: "ref",
      label: "Görüşen",
      record: "employee",
      display: "name",
      table: "employee_staff",
    },
    note: { kind: "text", label: "Not", multiline: true, maxLength: 1000 },
    stage: {
      kind: "choice",
      label: "Aşama",
      readOnly: true,
      options: LEAD_STAGES,
    },
    contact: {
      kind: "ref",
      label: { term: "person" },
      record: "contact",
      display: "name",
      table: "party_contact",
      readOnly: true,
    },
    opened_on: { kind: "date", label: "Başvurduğu gün", readOnly: true },
    trial_on: { kind: "date", label: "Deneme dersi", readOnly: true },
    last_contact: { kind: "date", label: "Son görüşme", readOnly: true },
    lost_reason: {
      kind: "choice",
      label: "Kayıp nedeni",
      readOnly: true,
      options: LOST_REASONS,
    },
    days: { kind: "integer", label: "Aşamada kaç gündür", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "stage", sortable: false },
      { field: "service", sortable: false, priority: 2 },
      { field: "trial_on", sortable: false, priority: 3 },
      { field: "last_contact", sortable: false, priority: 4 },
      { field: "opened_on", priority: 1 },
    ],
    defaultSort: { field: "opened_on", direction: "desc" },
    filters: [
      { id: "stage", label: "Aşama", field: "stage", kind: "choice" },
      { id: "source", label: "Nereden duydu", field: "source", kind: "choice" },
      { id: "service", label: "İlgilendiği", field: "service", kind: "ref" },
    ],
  },
  import: {
    duplicates: ["phone"],
    headers: {
      name: ["ad soyad", "adı soyadı", "isim", "aday"],
      phone: ["telefon", "cep", "cep telefonu", "gsm"],
      service: ["hizmet", "ilgilendiği kurs", "kurs"],
      source: ["kaynak", "nereden duydu"],
      note: ["not", "açıklama"],
    },
  },
  export: {
    columns: [
      "name",
      "phone",
      "stage",
      "service",
      "source",
      "opened_on",
      "last_contact",
      "trial_on",
      "lost_reason",
      "note",
    ],
  },
  print: false,
});

const QUEUE_STATUSES = Object.freeze([
  { value: "waiting", label: "Sırada" },
  { value: "offered", label: "Teklif edildi" },
  { value: "accepted", label: "Yerleşti" },
  { value: "expired", label: "Teklifin süresi doldu" },
  { value: "withdrawn", label: "Vazgeçti" },
] as const);

/** Bekleme listesi (`leads.queue`): who wants a place where there is none. */
const QUEUE_ENTRY = defineRecord({
  id: "queue_entry",
  module: "leads",
  class: "main",
  channel: "leads.queue",
  terms: { one: "queueEntry", many: "queueEntry.plural" },
  fields: {
    contact: {
      kind: "ref",
      label: { term: "person" },
      record: "contact",
      display: "name",
      table: "party_contact",
      required: true,
    },
    group: {
      kind: "ref",
      label: { term: "group" },
      record: "group",
      display: "name",
      table: "membership_group",
    },
    service,
    requested_on: {
      kind: "date",
      label: "İstediği gün",
      required: true,
    },
    priority: {
      kind: "integer",
      label: "Öncelik",
      required: true,
      default: 0,
      min: 0,
      max: 99,
      help: "Büyük olan önce çağrılır; boş bırakılırsa istediği güne bakılır.",
    },
    place: { kind: "integer", label: "Sıra", readOnly: true },
    status: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: QUEUE_STATUSES,
    },
    offer_until: { kind: "instant", label: "Yanıt süresi", readOnly: true },
  },
  title: "contact",
  rules: (row) =>
    (row["group"] ?? null) === null && (row["service"] ?? null) === null
      ? [
          {
            field: "group",
            message: "Neyi beklediğini seçin.",
          },
        ]
      : [],
  list: {
    columns: [
      { field: "contact" },
      { field: "group", sortable: false },
      { field: "service", sortable: false, priority: 2 },
      { field: "place", sortable: false },
      { field: "status", sortable: false },
      { field: "requested_on", priority: 1 },
    ],
    defaultSort: { field: "requested_on", direction: "asc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "group", label: { term: "group" }, field: "group", kind: "ref" },
      {
        id: "service",
        label: { term: "service" },
        field: "service",
        kind: "ref",
      },
    ],
  },
  import: false,
  export: {
    columns: ["contact", "group", "service", "requested_on", "status"],
  },
  print: false,
});

export type { LeadStage };
export {
  LEAD,
  LEAD_SOURCES,
  LEAD_STAGES,
  LOST_REASONS,
  QUEUE_ENTRY,
  QUEUE_STATUSES,
};

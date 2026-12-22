import { defineRecord } from "@handijitcom/engine-kit";

const MEETING_BODIES = Object.freeze([
  { value: "general_assembly", label: "Genel kurul" },
  { value: "board", label: "Yönetim kurulu" },
] as const);
const MEETING_KINDS = Object.freeze([
  { value: "ordinary", label: "Olağan" },
  { value: "extraordinary", label: "Olağanüstü" },
] as const);
const MEETING_STATUSES = Object.freeze([
  { value: "planned", label: "Planlandı" },
  { value: "held", label: "Yapıldı" },
  { value: "no_quorum", label: "Çoğunluk sağlanamadı" },
  { value: "cancelled", label: "İptal" },
] as const);

/** Toplantı (`board.meeting`): which organ meets, when, where and over what. */
const MEETING = defineRecord({
  id: "meeting",
  module: "board",
  class: "main",
  channel: "board.meeting",
  terms: { one: "meeting", many: "meeting.plural" },
  fields: {
    body: {
      kind: "choice",
      label: "Kurul",
      required: true,
      default: "general_assembly",
      options: MEETING_BODIES,
    },
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "ordinary",
      options: MEETING_KINDS,
    },
    date: { kind: "date", label: "Tarih", required: true },
    time: { kind: "time-of-day", label: "Saat", required: true },
    place: {
      kind: "text",
      label: "Yer",
      required: true,
      search: true,
      maxLength: 160,
    },
    second_on: {
      kind: "date",
      label: "İkinci toplantı günü",
      help: "Genel kurulda ilk toplantıda çoğunluk olmazsa. Boş bırakılırsa 7 gün sonrası yazılır.",
    },
    qualified: {
      kind: "boolean",
      label: "Tüzük değişikliği ya da fesih görüşülecek",
      default: false,
    },
    agenda: {
      kind: "rows",
      label: "Gündem",
      required: true,
      maxRows: 40,
      columns: {
        item: { kind: "text", label: "Madde", required: true, maxLength: 300 },
      },
    },
    round: { kind: "integer", label: "Kaçıncı toplantı", readOnly: true },
    status: {
      kind: "choice",
      label: "Durum",
      options: MEETING_STATUSES,
      readOnly: true,
    },
    present: { kind: "integer", label: "Katılan", readOnly: true },
    resolutions: { kind: "integer", label: "Karar", readOnly: true },
  },
  title: "place",
  list: {
    columns: [
      { field: "date" },
      { field: "body", sortable: false },
      { field: "kind", sortable: false },
      { field: "place", sortable: false },
      { field: "present", sortable: false },
      { field: "resolutions", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "body", label: "Kurul", field: "body", kind: "choice" },
    ],
  },
  import: false,
  export: {
    columns: [
      "date",
      "time",
      "body",
      "kind",
      "place",
      "present",
      "resolutions",
      "status",
    ],
  },
  print: false,
});

export { MEETING, MEETING_BODIES, MEETING_KINDS, MEETING_STATUSES };

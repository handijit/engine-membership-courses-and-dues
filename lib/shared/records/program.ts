import { defineRecord } from "@handijitcom/engine-kit";

const PERIOD_KINDS = Object.freeze([
  { value: "term", label: "Dönem" },
  { value: "season", label: "Sezon" },
  { value: "year", label: "Yıl" },
  { value: "camp", label: "Kamp" },
] as const);

const GROUP_KINDS = Object.freeze([
  { value: "class", label: { term: "group" } },
  { value: "study", label: "Etüt" },
  { value: "team", label: "Takım" },
  { value: "course", label: "Kurs" },
] as const);

const GROUP_STATUSES = Object.freeze([
  { value: "planned", label: "Açılacak" },
  { value: "open", label: "Açık" },
  { value: "closed", label: "Kapandı" },
] as const);

/** Dönem (`program.period`). A closed period's groups and records are read only. */
const PERIOD = defineRecord({
  id: "period",
  module: "program",
  class: "main",
  channel: "program.period",
  terms: { one: "period", many: "period.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 80,
    },
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "term",
      options: PERIOD_KINDS,
    },
    starts_on: { kind: "date", label: "Başlangıç", required: true },
    ends_on: { kind: "date", label: "Bitiş", required: true },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: [
        { value: "coming", label: "Başlamadı" },
        { value: "running", label: "Sürüyor" },
        { value: "over", label: "Bitti" },
        { value: "closed", label: "Kapatıldı" },
      ],
    },
  },
  title: "name",
  rules: (row) =>
    typeof row.starts_on === "string" &&
    typeof row.ends_on === "string" &&
    row.ends_on < row.starts_on
      ? [{ field: "ends_on", message: "Bitiş başlangıçtan önce olamaz." }]
      : [],
  list: {
    columns: [
      { field: "name" },
      { field: "starts_on" },
      { field: "ends_on", sortable: false },
      { field: "state", sortable: false },
    ],
    defaultSort: { field: "starts_on", direction: "desc" },
    filters: [{ id: "state", label: "Durum", field: "state", kind: "choice" }],
  },
  import: false,
  export: false,
  print: false,
});

/** Seviye (`program.level`): a step of a program (English: A1, A2) or of a sports category. */
const LEVEL = defineRecord({
  id: "level",
  module: "program",
  class: "main",
  channel: "program.level",
  terms: { one: "level", many: "level.plural" },
  fields: {
    track: {
      kind: "text",
      label: { term: "track" },
      required: true,
      search: true,
      maxLength: 80,
    },
    order_no: {
      kind: "integer",
      label: "Sıra",
      required: true,
      default: 1,
      min: 1,
      max: 1000,
    },
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 80,
    },
    pass_score: { kind: "integer", label: "Geçme notu", min: 0, max: 100 },
    min_attendance_pct2: {
      kind: "number",
      label: "En az devam (%)",
      scale: "pct2",
      min: 0,
      max: 10_000,
    },
  },
  title: "name",
  list: {
    columns: [
      { field: "track" },
      { field: "order_no", sortable: false },
      { field: "name", sortable: false },
      { field: "pass_score", sortable: false, priority: 1 },
    ],
    defaultSort: { field: "track", direction: "asc" },
    filters: [],
  },
  import: false,
  export: false,
  print: false,
});

const year = {
  kind: "integer",
  min: 1900,
  max: 2200,
  grouping: false,
} as const;

/** Grup (`program.group`): a class, a team, a study group; its members have dates. */
const GROUP = defineRecord({
  id: "group",
  module: "program",
  class: "main",
  channel: "program.group",
  terms: { one: "group", many: "group.plural" },
  fields: {
    code: {
      kind: "code",
      label: "Kod",
      maxLength: 30,
      search: true,
      sequence: { key: "membership.group", prefix: "G", width: 3 },
    },
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 80,
    },
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "class",
      options: GROUP_KINDS,
    },
    period: {
      kind: "ref",
      label: { term: "period" },
      record: "period",
      display: "name",
      table: "membership_period",
    },
    service: {
      kind: "ref",
      label: { term: "service" },
      record: "service",
      display: "name",
      table: "membership_service",
    },
    skill: {
      kind: "ref",
      label: { term: "skill" },
      record: "skill",
      display: "name",
      table: "employee_skill",
    },
    level: {
      kind: "ref",
      label: { term: "level" },
      record: "level",
      display: "name",
      table: "membership_level",
    },
    instructor: {
      kind: "ref",
      label: { term: "staff" },
      record: "employee",
      display: "name",
      table: "employee_staff",
    },
    room: {
      kind: "ref",
      label: { term: "classroom" },
      record: "unit",
      display: "name",
      table: "asset_object",
    },
    capacity: { kind: "integer", label: "Kontenjan", min: 1, max: 10_000 },
    staff_ratio: {
      kind: "integer",
      label: "Bir öğretmene düşen çocuk",
      min: 1,
      max: 100,
    },
    birth_year_from: { ...year, label: "En erken doğum yılı" },
    birth_year_to: { ...year, label: "En geç doğum yılı" },
    arrives_at: {
      kind: "time-of-day",
      label: "Varış saati",
      help: "Ders programı olmayan grupta kişiler hafta içi bu saatte beklenir.",
    },
    status: {
      kind: "choice",
      label: "Durum",
      required: true,
      default: "open",
      options: GROUP_STATUSES,
    },
    members: { kind: "integer", label: "Kişi", readOnly: true },
    fill: { kind: "text", label: "Doluluk", readOnly: true },
  },
  title: "name",
  rules: (row) =>
    typeof row.birth_year_from === "number" &&
    typeof row.birth_year_to === "number" &&
    row.birth_year_to < row.birth_year_from
      ? [
          {
            field: "birth_year_to",
            message: "En geç yıl, en erken yıldan önce olamaz.",
          },
        ]
      : [],
  list: {
    columns: [
      { field: "name" },
      { field: "level", sortable: false, priority: 2 },
      { field: "instructor", sortable: false, priority: 1 },
      { field: "fill", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      {
        id: "period",
        label: { term: "period" },
        field: "period",
        kind: "ref",
      },
      { id: "level", label: { term: "level" }, field: "level", kind: "ref" },
      {
        id: "instructor",
        label: { term: "staff" },
        field: "instructor",
        kind: "ref",
      },
    ],
  },
  import: {
    key: "code",
    headers: {
      code: ["grup kodu", "sınıf kodu", "takım kodu"],
      name: [
        "grup",
        "sınıf",
        "takım",
        "grup dersi",
        "grup adı",
        "sınıf adı",
        "takım adı",
      ],
      capacity: ["kontenjan", "kapasite", "mevcut"],
      instructor: ["eğitmen", "öğretmen", "antrenör"],
      room: ["derslik", "salon", "saha", "tesis"],
      level: ["seviye", "kur"],
    },
  },
  export: {
    columns: [
      "code",
      "name",
      "kind",
      "period",
      "level",
      "instructor",
      "room",
      "capacity",
      "members",
      "status",
    ],
  },
  print: false,
});

export { GROUP, GROUP_KINDS, GROUP_STATUSES, LEVEL, PERIOD };

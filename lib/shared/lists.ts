import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldDef, RecordDefinition } from "@handijitcom/engine-kit";

/** An entry of a value list a program starts with. */
type ValueSeed = {
  /** What the engine's tables keep; never changes. */
  readonly code: string;
  readonly label: string;
  /** A document every member must have. */
  readonly required?: boolean;
  /** How many days before its end a document is said to be ending. */
  readonly warnDays?: number;
  /** Its number and days are enough (a licence, a health report); else the paper itself is asked for. */
  readonly withoutFile?: boolean;
};

const SEEDS = {
  document_kind: [
    { code: "identity", label: "Kimlik fotokopisi" },
    // The door shows it (`PHOTO_KIND`).
    { code: "photo", label: "Vesikalık fotoğraf" },
    { code: "health", label: "Sağlık raporu", warnDays: 30, withoutFile: true },
    { code: "other", label: "Diğer" },
  ],
  fault_kind: [
    { code: "electric", label: "Elektrik" },
    { code: "water", label: "Su ve tesisat" },
    { code: "elevator", label: "Asansör" },
    { code: "door", label: "Kapı ve otomatik" },
    { code: "heating", label: "Isıtma" },
    { code: "other", label: "Diğer" },
  ],
} satisfies Readonly<Record<string, readonly ValueSeed[]>>;

/** A value list of `membership_value` by its code. */
type ValueListCode = keyof typeof SEEDS;

/** What each list starts with; a sector gives its own (`lists`). */
const VALUE_SEEDS: Readonly<Record<ValueListCode, readonly ValueSeed[]>> =
  Object.freeze(SEEDS);

const VALUE_LISTS = Object.freeze(
  Object.keys(VALUE_SEEDS) as ValueListCode[]
) as readonly ValueListCode[];

/** A document's warning when its kind says nothing else, in days. */
const DEFAULT_WARN_DAYS = 30;

/** Belge türü (`attachments.kind`): a kind of document, whether everyone needs it, its warning. */
const DOCUMENT_KIND = defineRecord({
  id: "document_kind",
  module: "attachments",
  class: "main",
  channel: "attachments.kind",
  terms: { one: "documentKind", many: "documentKind.plural" },
  fields: {
    label: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 80,
    },
    required: {
      kind: "boolean",
      label: "Herkeste olmalı",
      default: false,
      help: "Olmayan kişi “Belgesi eksik” diye işaretlenir.",
    },
    without_file: {
      kind: "boolean",
      label: "Numara ve tarih yeter",
      default: false,
      help: "İşaretliyse belge no ve son geçerlilik tarihi yazılınca dosyasız da tamam sayılır. İmzalı kâğıtlarda işaretlemeyin.",
    },
    warn_days: {
      kind: "integer",
      label: "Bitmeden kaç gün önce uyarılsın",
      required: true,
      default: DEFAULT_WARN_DAYS,
      min: 0,
      max: 365,
    },
    active: { kind: "boolean", label: "Kullanımda", default: true },
  },
  title: "label",
  list: {
    columns: [
      { field: "label" },
      { field: "required", sortable: false },
      { field: "without_file", sortable: false },
      { field: "warn_days", sortable: false },
      { field: "active", sortable: false },
    ],
    defaultSort: { field: "label", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

/** Arıza türü (`facility.kind`): what a fault is of; one of a kind in one place is a repeat. */
const FAULT_KIND = defineRecord({
  id: "fault_kind",
  module: "facility",
  class: "main",
  channel: "facility.kind",
  terms: { one: "faultKind", many: "faultKind.plural" },
  fields: {
    label: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 80,
    },
    active: { kind: "boolean", label: "Kullanımda", default: true },
  },
  title: "label",
  list: {
    columns: [{ field: "label" }, { field: "active", sortable: false }],
    defaultSort: { field: "label", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

/** A record per value list. */
const VALUE_LIST_RECORDS: Readonly<Record<ValueListCode, RecordDefinition>> =
  Object.freeze({
    document_kind: DOCUMENT_KIND as unknown as RecordDefinition,
    fault_kind: FAULT_KIND as unknown as RecordDefinition,
  });

/** A field that names one value of a list; the engine's tables keep its code. */
const valueRef = <More extends object>(
  of: ValueListCode,
  text: FieldDef["label"],
  more: More
): {
  readonly kind: "ref";
  readonly label: FieldDef["label"];
  readonly record: ValueListCode;
  readonly display: "label";
  readonly table: "membership_value";
} & More => ({
  kind: "ref" as const,
  label: text,
  record: of,
  display: "label",
  table: "membership_value",
  ...more,
});

export type { ValueListCode, ValueSeed };
export {
  DEFAULT_WARN_DAYS,
  DOCUMENT_KIND,
  FAULT_KIND,
  VALUE_LIST_RECORDS,
  VALUE_LISTS,
  VALUE_SEEDS,
  valueRef,
};

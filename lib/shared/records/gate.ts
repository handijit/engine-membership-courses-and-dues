import { defineRecord } from "@handijitcom/engine-kit";

/** Ziyaretçi (`gate.visitor`): who came to a flat or a person, with their plate, and when they left. */
const VISITOR = defineRecord({
  id: "visitor",
  module: "gate",
  class: "main",
  channel: "gate.visitor",
  terms: { one: "visitor", many: "visitor.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad soyad",
      required: true,
      search: true,
      maxLength: 200,
    },
    unit: {
      kind: "ref",
      label: { term: "unit" },
      record: "unit",
      display: "name",
      table: "asset_object",
    },
    contact: {
      kind: "ref",
      label: "Kime geldi",
      record: "contact",
      display: "name",
      table: "party_contact",
    },
    plate: { kind: "text", label: "Araç plakası", maxLength: 20 },
    relation: {
      kind: "text",
      label: "Neden geldi",
      maxLength: 100,
      help: "Kurye, misafirlik, tamirat gibi.",
    },
    day: { kind: "date", label: "Gün", readOnly: true },
    inside: { kind: "boolean", label: "İçeride", readOnly: true },
    entered_at: { kind: "instant", label: "Giriş", readOnly: true },
    left_at: { kind: "instant", label: "Çıkış", readOnly: true },
  },
  title: "name",
  rules: (row) =>
    (row["unit"] ?? null) === null && (row["contact"] ?? null) === null
      ? [{ field: "unit", message: "Nereye ya da kime geldiğini seçin." }]
      : [],
  list: {
    columns: [
      { field: "name" },
      { field: "unit", sortable: false },
      { field: "contact", sortable: false, priority: 3 },
      { field: "plate", sortable: false },
      { field: "relation", sortable: false, priority: 2 },
      { field: "entered_at" },
      { field: "left_at", sortable: false },
    ],
    defaultSort: { field: "entered_at", direction: "desc" },
    filters: [
      { id: "unit", label: { term: "unit" }, field: "unit", kind: "ref" },
      { id: "inside", label: "İçeride", field: "inside", kind: "boolean" },
      { id: "day", label: "Gün", field: "day", kind: "date-range" },
    ],
  },
  import: false,
  export: {
    columns: [
      "name",
      "unit",
      "contact",
      "plate",
      "relation",
      "entered_at",
      "left_at",
    ],
  },
  print: false,
});

export { VISITOR };

import { defineRecord } from "@handijitcom/engine-kit";

/** Karne şablonu (`assessment.template`): what is scored, on which scale, and what passes. */
const REPORT_TEMPLATE = defineRecord({
  id: "report_template",
  module: "assessment",
  class: "main",
  channel: "assessment.template",
  terms: { one: "reportTemplate", many: "reportTemplate.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 200,
    },
    criteria: {
      kind: "rows",
      label: "Ölçütler",
      required: true,
      maxRows: 100,
      columns: {
        label: { kind: "text", label: "Ölçüt", required: true, maxLength: 200 },
        section: { kind: "text", label: "Bölüm", maxLength: 100 },
        weight: { kind: "integer", label: "Ağırlık", min: 1, max: 100 },
      },
    },
    scale_min: {
      kind: "integer",
      label: "En düşük puan",
      required: true,
      default: 0,
      min: 0,
      max: 1000,
    },
    scale_max: {
      kind: "integer",
      label: "En yüksek puan",
      required: true,
      default: 100,
      min: 1,
      max: 1000,
    },
    pass_pct2: {
      kind: "number",
      label: "Geçme sınırı (%)",
      scale: "pct2",
      min: 0,
      max: 10_000,
      help: "Boş bırakılırsa geçti ya da kaldı denmez.",
    },
    levels: {
      kind: "rows",
      label: "Puanın karşılığı",
      maxRows: 20,
      help: "Örneğin 1 Gelişiyor, 3 Çok iyi. Karnede puanın yanında yazar.",
      columns: {
        from: { kind: "integer", label: "Bu puandan", required: true, min: 0 },
        label: {
          kind: "text",
          label: "Yazılacak söz",
          required: true,
          maxLength: 100,
        },
      },
    },
    criterion_count: { kind: "integer", label: "Ölçüt", readOnly: true },
    scale: { kind: "text", label: "Puanlar", readOnly: true },
  },
  title: "name",
  rules: (row) =>
    typeof row.scale_min === "number" &&
    typeof row.scale_max === "number" &&
    row.scale_max <= row.scale_min
      ? [
          {
            field: "scale_max",
            message: "En yüksek puan en düşükten büyük olmalı.",
          },
        ]
      : [],
  list: {
    columns: [
      { field: "name" },
      { field: "criterion_count", sortable: false },
      { field: "scale", sortable: false },
      { field: "pass_pct2", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [],
  },
  import: false,
  export: false,
  print: false,
});

export { REPORT_TEMPLATE };

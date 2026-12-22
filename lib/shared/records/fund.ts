import { defineRecord } from "@handijitcom/engine-kit";

import { active, activeFilter } from "./common";

const total = (label: string) =>
  ({ kind: "number", label, scale: "kurus", readOnly: true }) as const;

/** Fon (`fund.fund`): money gathered for one work, apart from the dues. */
const FUND = defineRecord({
  id: "fund",
  module: "fund",
  class: "main",
  channel: "fund.fund",
  terms: { one: "fund", many: "fund.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 80,
      help: "Örneğin çatı yenileme, asansör, demirbaş.",
    },
    target: { kind: "number", label: "Hedef", scale: "kurus", min: 1 },
    expense_items: {
      kind: "ref-list",
      label: "Bu fondan ödenen giderler",
      record: "cash_category",
      display: "name",
      table: "treasury_category",
      help: "Bu kalemlere yazılan gider fondan düşer.",
    },
    active,
    asked: total("İstenen"),
    collected: total("Toplanan"),
    spent: total("Harcanan"),
    left: total("Kalan"),
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "collected", sortable: false },
      { field: "spent", sortable: false },
      { field: "left", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [activeFilter],
  },
  import: false,
  export: {
    columns: ["name", "target", "asked", "collected", "spent", "left"],
  },
  print: false,
});

export { FUND };

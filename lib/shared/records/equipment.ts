import { defineRecord } from "@handijitcom/engine-kit";

/** The size of a thing that has none: a ball, a bag. */
const ONE_SIZE = "Tek beden";

/** Malzeme (`equipment.item`): what is handed out, its sizes and how many of each are on the shelf. */
const EQUIPMENT_ITEM = defineRecord({
  id: "equipment_item",
  module: "equipment",
  class: "main",
  channel: "equipment.item",
  terms: { one: "equipmentItem", many: "equipmentItem.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 120,
    },
    sizes: {
      kind: "rows",
      label: "Bedenler",
      required: true,
      maxRows: 40,
      columns: {
        size: { kind: "text", label: "Beden", required: true, maxLength: 40 },
        stock: {
          kind: "integer",
          label: "Depoda",
          required: true,
          min: 0,
          max: 100_000,
        },
      },
      help: `Bedeni olmayan malzemede "${ONE_SIZE}" kalsın.`,
    },
    size_names: { kind: "text", label: "Bedenler", readOnly: true },
    stock: { kind: "integer", label: "Depoda", readOnly: true },
    held: { kind: "integer", label: "Dağıtılan", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "size_names", sortable: false },
      { field: "stock", sortable: false },
      { field: "held", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [],
  },
  import: false,
  export: { columns: ["name", "size_names", "stock", "held"] },
  print: false,
});

export { EQUIPMENT_ITEM, ONE_SIZE };

import { defineRecord } from "@handijitcom/engine-kit";

/** A way of a route: the way there or the way back. */
const ROUTE_RUNS = Object.freeze([
  { value: "outbound", label: "Gidiş" },
  { value: "return", label: "Dönüş" },
] as const);

/** Servis güzergâhı (`routes.route`): a vehicle, its driver and the stops it calls at. */
const ROUTE = defineRecord({
  id: "route",
  module: "routes",
  class: "main",
  channel: "routes.route",
  terms: { one: "route", many: "route.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 120,
    },
    vehicle: {
      kind: "text",
      label: "Araç",
      maxLength: 60,
      help: "Plakası ya da servis firması.",
    },
    driver: {
      kind: "ref",
      label: "Şoför",
      record: "employee",
      display: "name",
      table: "employee_staff",
    },
    capacity: { kind: "integer", label: "Koltuk", min: 1, max: 200 },
    stops: {
      kind: "rows",
      label: "Duraklar",
      required: true,
      maxRows: 100,
      columns: {
        name: { kind: "text", label: "Durak", required: true, maxLength: 120 },
        outbound: { kind: "time-of-day", label: "Gidiş" },
        return: { kind: "time-of-day", label: "Dönüş" },
      },
    },
    note: { kind: "text", label: "Not", multiline: true, maxLength: 500 },
    stop_count: { kind: "integer", label: "Durak", readOnly: true },
    passengers: { kind: "integer", label: "Yolcu", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "vehicle", sortable: false },
      { field: "driver", sortable: false },
      { field: "stop_count", sortable: false },
      { field: "passengers", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [],
  },
  import: false,
  export: {
    columns: ["name", "vehicle", "driver", "capacity", "passengers", "note"],
  },
  print: false,
});

export { ROUTE, ROUTE_RUNS };

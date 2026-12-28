import { defineRecord } from "@handijitcom/engine-kit";

import { valueRef } from "../lists";
import { active, activeFilter } from "./common";

const FAULT_STATUSES = Object.freeze([
  { value: "open", label: "Açık" },
  { value: "assigned", label: "Atandı" },
  { value: "closed", label: "Kapandı" },
  { value: "cancelled", label: "İptal" },
] as const);

const unit = {
  kind: "ref",
  label: "Yer",
  record: "unit",
  display: "path",
  table: "asset_object",
  required: true,
} as const;

/** Arıza (`facility.request`): what is broken where, who sees to it and what was done. */
const FAULT = defineRecord({
  id: "fault",
  module: "facility",
  class: "main",
  channel: "facility.request",
  terms: { one: "fault", many: "fault.plural" },
  fields: {
    unit,
    fault_kind: valueRef("fault_kind", "Arıza türü", {
      required: true as const,
    }),
    detail: {
      kind: "text",
      label: "Arıza",
      required: true,
      multiline: true,
      search: true,
      maxLength: 1000,
      help: "Ne oldu, nerede; örneğin 3. katta su sızıyor.",
    },
    reporter: {
      kind: "ref",
      label: "Bildiren",
      record: "contact",
      display: "name",
      table: "party_contact",
    },
    staff: {
      kind: "ref",
      label: { term: "staff" },
      record: "employee",
      display: "name",
      table: "employee_staff",
      help: "Kimin bakacağı belliyse; sonra Ata ile de verilir.",
    },
    opened_on: { kind: "date", label: "Bildirildiği gün", readOnly: true },
    status: {
      kind: "choice",
      label: "Durum",
      options: FAULT_STATUSES,
      readOnly: true,
    },
    assignee: { kind: "text", label: "Kim bakıyor", readOnly: true },
    work_done: { kind: "text", label: "Yapılan iş", readOnly: true },
    completed_on: { kind: "date", label: "Kapandığı gün", readOnly: true },
    days: { kind: "integer", label: "Geçen gün", readOnly: true },
  },
  title: "detail",
  list: {
    columns: [
      { field: "opened_on" },
      { field: "detail", sortable: false },
      { field: "unit", sortable: false },
      { field: "fault_kind", sortable: false },
      { field: "assignee", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "opened_on", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "unit", label: "Yer", field: "unit", kind: "ref" },
      {
        id: "kind",
        label: "Arıza türü",
        field: "fault_kind",
        kind: "ref",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "opened_on",
      "unit",
      "fault_kind",
      "detail",
      "reporter",
      "assignee",
      "status",
      "work_done",
      "completed_on",
    ],
  },
  print: false,
});

/** Bakım planı (`facility.plan`): what is looked after every so many months. */
const MAINTENANCE = defineRecord({
  id: "maintenance",
  module: "facility",
  class: "main",
  channel: "facility.plan",
  terms: { one: "maintenance", many: "maintenance.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Bakım",
      required: true,
      search: true,
      maxLength: 120,
      help: "Örneğin asansör, hidrofor, jeneratör.",
    },
    unit,
    months: {
      kind: "integer",
      label: "Kaç ayda bir",
      required: true,
      default: 12,
      min: 1,
      max: 120,
    },
    starts_on: {
      kind: "date",
      label: "Son bakım günü",
      required: true,
      help: "İlk bakım, bu günden sayılır.",
    },
    remind_days: {
      kind: "integer",
      label: "Kaç gün önce hatırlatılsın",
      required: true,
      default: 15,
      min: 0,
      max: 365,
    },
    note: {
      kind: "text",
      label: "Not",
      multiline: true,
      maxLength: 500,
      help: "Firma ve telefonu gibi.",
    },
    active,
    last_on: { kind: "date", label: "Son yapılan", readOnly: true },
    due_on: { kind: "date", label: "Sıradaki", readOnly: true },
    is_due: { kind: "boolean", label: "Yaklaşan", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "unit", sortable: false },
      { field: "months", sortable: false },
      { field: "last_on", sortable: false },
      { field: "due_on" },
      { field: "active", sortable: false },
    ],
    defaultSort: { field: "due_on", direction: "asc" },
    filters: [
      activeFilter,
      { id: "unit", label: "Yer", field: "unit", kind: "ref" },
      { id: "due", label: "Yaklaşan", field: "is_due", kind: "boolean" },
    ],
  },
  import: false,
  export: {
    columns: [
      "name",
      "unit",
      "months",
      "last_on",
      "due_on",
      "remind_days",
      "note",
      "active",
    ],
  },
  print: false,
});

export { FAULT, FAULT_STATUSES, MAINTENANCE };

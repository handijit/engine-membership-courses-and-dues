import { documentFields } from "@handijitcom/domain-commercial-document";
import { defineRecord } from "@handijitcom/engine-kit";

import { omit } from "../omit";

const DOCUMENT = documentFields();

/** Fatura (`billing.invoice`): the paper of charges already on the account, or its return. */
const INVOICE = defineRecord({
  id: "invoice",
  module: "billing",
  class: "main",
  channel: "billing.invoice",
  terms: { one: "invoice", many: "invoice.plural" },
  fields: {
    // Its day is the day it is issued; what is owed and until when stands on the charges themselves.
    ...omit(DOCUMENT, "due_date", "note"),
    date: { ...DOCUMENT.date, readOnly: true },
    about: { kind: "text", label: "Ne için", readOnly: true },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
    lacks_e_document: {
      kind: "boolean",
      label: "e-Belgesi girilmemiş",
      readOnly: true,
    },
  },
  title: "number",
  list: {
    columns: [
      { field: "party_name" },
      { field: "about", sortable: false },
      { field: "payable" },
      { field: "status", sortable: false },
      { field: "date" },
      { field: "number" },
      { field: "phone", sortable: false },
      { field: "e_document_number", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "type", label: "Tür", field: "document_type", kind: "choice" },
      {
        id: "no-e-document",
        label: "e-Belgesi girilmemiş",
        field: "lacks_e_document",
        kind: "boolean",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "number",
      "date",
      "party_name",
      "phone",
      "about",
      "status",
      "subtotal",
      "vat_total",
      "payable",
      "e_document_number",
    ],
  },
  print: false,
});

export { INVOICE };

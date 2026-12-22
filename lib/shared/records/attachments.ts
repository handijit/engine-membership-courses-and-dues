import { defineRecord } from "@handijitcom/engine-kit";

import { valueRef } from "../lists";

/**
 * Süreli belge (`attachments.document`): a person's documents in one list. A document is added
 * with its file on the person's card (domain-attachment's panel); here its number and days are
 * read, corrected and exported.
 */
const DOCUMENT = defineRecord({
  id: "document",
  module: "attachments",
  class: "main",
  channel: "attachments.document",
  terms: { one: "document", many: "document.plural" },
  fields: {
    contact: {
      kind: "ref",
      label: { term: "person" },
      record: "contact",
      display: "name",
      table: "party_contact",
      readOnly: true,
    },
    title: {
      kind: "text",
      label: "Başlık",
      required: true,
      search: true,
      maxLength: 200,
    },
    document_kind: valueRef("document_kind", { term: "documentKind" }, {}),
    number: { kind: "text", label: "Belge no", maxLength: 60, search: true },
    issued_on: { kind: "date", label: "Başlangıç" },
    expires_on: { kind: "date", label: "Bitiş" },
    days_left: { kind: "integer", label: "Kalan gün", readOnly: true },
  },
  title: "title",
  rules: (row) =>
    typeof row.issued_on === "string" &&
    typeof row.expires_on === "string" &&
    row.expires_on < row.issued_on
      ? [{ field: "expires_on", message: "Bitiş başlangıçtan önce olamaz." }]
      : [],
  list: {
    columns: [
      { field: "contact", sortable: false },
      { field: "document_kind", sortable: false },
      { field: "expires_on" },
      { field: "days_left", sortable: false },
    ],
    defaultSort: { field: "expires_on", direction: "asc" },
    filters: [
      {
        id: "contact",
        label: { term: "person" },
        field: "contact",
        kind: "ref",
      },
      {
        id: "kind",
        label: { term: "documentKind" },
        field: "document_kind",
        kind: "ref",
      },
      {
        id: "expires",
        label: "Bitiş",
        field: "expires_on",
        kind: "date-range",
      },
    ],
  },
  import: false,
  export: {
    columns: [
      "contact",
      "document_kind",
      "title",
      "number",
      "issued_on",
      "expires_on",
    ],
  },
  print: false,
});

export { DOCUMENT };

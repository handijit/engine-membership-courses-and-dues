import { defineRecord } from "@handijitcom/engine-kit";
import type { RecordDefinition } from "@handijitcom/engine-kit";

import { recordWithout } from "./without";

/** Where an enrolment stands; frozen and ended are read from its days, the others are kept. */
const ENROLLMENT_STATES = Object.freeze([
  { value: "waiting", label: "Başlayacak" },
  { value: "active", label: "Sürüyor" },
  { value: "frozen", label: "Dondurulmuş" },
  { value: "ended", label: "Bitti" },
  { value: "cancelled", label: "İptal" },
] as const);

type EnrollmentState = (typeof ENROLLMENT_STATES)[number]["value"];

/** How a refund is paid: in money, or left on the account for what is bought next. */
const REFUND_PAYOUTS = Object.freeze([
  { value: "cash", label: "Nakit" },
  { value: "wire_transfer", label: "Havale" },
  { value: "credit_left", label: "Hesapta kalsın" },
] as const);

type RefundPayout = (typeof REFUND_PAYOUTS)[number]["value"];

/**
 * Kayıt (`enrollment.enrollment`): a person's course, membership or dues. The wizard makes one with
 * its plan; a save without one carries over what is running already, its debt being the opening one.
 */
const ENROLLMENT = defineRecord({
  id: "enrollment",
  module: "enrollment",
  class: "main",
  channel: "enrollment.enrollment",
  terms: { one: "enrollment", many: "enrollment.plural" },
  fields: {
    number: { kind: "text", label: "Kayıt no", readOnly: true },
    contact: {
      kind: "ref",
      label: { term: "person" },
      record: "contact",
      display: "name",
      table: "party_contact",
      required: true,
    },
    service: {
      kind: "ref",
      label: { term: "service" },
      record: "service",
      display: "name",
      table: "membership_service",
      required: true,
    },
    group: {
      kind: "ref",
      label: { term: "group" },
      record: "group",
      display: "name",
      table: "membership_group",
    },
    unit: {
      kind: "ref",
      label: { term: "unit" },
      record: "unit",
      display: "name",
      table: "asset_object",
      readOnly: true,
    },
    starts_on: { kind: "date", label: "Başlangıç", required: true },
    ends_on: { kind: "date", label: "Bitiş", help: "Boşsa bitişi yoktur." },
    net_amount: {
      kind: "number",
      label: "Ücret",
      scale: "kurus",
      min: 0,
      help: "Aidatta bir dönemin ücreti. Boşsa hizmetin fiyatıdır.",
    },
    paid: {
      kind: "number",
      label: "Ödenen",
      scale: "kurus",
      readOnly: true,
    },
    owed: {
      kind: "number",
      label: "Kalan borç",
      scale: "kurus",
      readOnly: true,
    },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
    remaining: {
      kind: "integer",
      label: "Kalan hak",
      min: 0,
      max: 100_000,
    },
    state: {
      kind: "choice",
      label: "Durum",
      readOnly: true,
      options: ENROLLMENT_STATES,
    },
    list_price: {
      kind: "number",
      label: "Liste fiyatı",
      scale: "kurus",
      readOnly: true,
    },
    discount_pct2: {
      kind: "number",
      label: "İndirim (%)",
      scale: "pct2",
      readOnly: true,
    },
    rebate: { kind: "text", label: "İskonto", readOnly: true },
    contract_no: { kind: "text", label: "Sözleşme no", readOnly: true },
    is_ending: { kind: "boolean", label: "Bitmek üzere", readOnly: true },
    is_low: { kind: "boolean", label: "Hakkı azalan", readOnly: true },
  },
  title: "number",
  list: {
    columns: [
      { field: "contact", sortable: false },
      { field: "service", sortable: false },
      { field: "group", sortable: false },
      { field: "rebate", sortable: false },
      { field: "net_amount", sortable: false },
      { field: "paid", sortable: false },
      { field: "owed", sortable: false },
      { field: "remaining", sortable: false },
      { field: "state", sortable: false },
      { field: "phone", sortable: false },
      { field: "starts_on" },
      { field: "ends_on" },
      { field: "number", sortable: false },
    ],
    defaultSort: { field: "starts_on", direction: "desc" },
    filters: [
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      {
        id: "service",
        label: { term: "service" },
        field: "service",
        kind: "ref",
      },
      { id: "group", label: { term: "group" }, field: "group", kind: "ref" },
      {
        id: "contact",
        label: { term: "person" },
        field: "contact",
        kind: "ref",
      },
      { id: "ends-on", label: "Bitiş", field: "ends_on", kind: "date-range" },
      {
        id: "ending",
        label: "Bitmek üzere",
        field: "is_ending",
        kind: "boolean",
      },
      { id: "low", label: "Hakkı azalan", field: "is_low", kind: "boolean" },
    ],
  },
  import: {
    headers: {
      contact: ["öğrenci", "üye", "sporcu", "çocuk", "sakin", "ad soyad"],
      service: ["hizmet", "paket", "üyelik"],
      group: ["grup", "sınıf"],
      starts_on: ["başlangıç", "başlama tarihi"],
      ends_on: ["bitiş", "bitiş tarihi"],
      remaining: ["kalan ders", "kalan giriş", "kalan hak"],
      net_amount: ["ücret", "aidat"],
    },
  },
  export: {
    columns: [
      "number",
      "contact",
      "service",
      "group",
      "unit",
      "starts_on",
      "ends_on",
      "list_price",
      "discount_pct2",
      "rebate",
      "net_amount",
      "paid",
      "owed",
      "remaining",
      "state",
      "contract_no",
    ],
  },
  print: false,
});

/** The enrolment of a program: with a flat's discount where dues are a flat's, with rights where they are counted. */
const enrollmentRecord = ({
  hasFlats,
  hasRights,
}: {
  readonly hasFlats: boolean;
  readonly hasRights: boolean;
}): RecordDefinition => {
  // A flat's own discount is of its dues; the whole of a person's enrolment has the other one.
  const discount = hasFlats ? "rebate" : "discount_pct2";
  if (hasRights) return recordWithout(ENROLLMENT, [discount]);
  const rest = recordWithout(ENROLLMENT, ["remaining", "is_low", discount]);
  return defineRecord({
    ...rest,
    fields: {
      ...rest.fields,
      state: {
        ...ENROLLMENT.fields.state,
        options: ENROLLMENT_STATES.filter(({ value }) => value !== "frozen"),
      },
    },
  });
};

export type { EnrollmentState, RefundPayout };
export { ENROLLMENT, ENROLLMENT_STATES, enrollmentRecord, REFUND_PAYOUTS };

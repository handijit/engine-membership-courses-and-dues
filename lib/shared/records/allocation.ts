import { defineRecord } from "@handijitcom/engine-kit";

/** What a flat's meters count, as they are read and shared by. */
const METER_KINDS = Object.freeze([
  { value: "water", label: "Su" },
  { value: "hot_water", label: "Sıcak su" },
  { value: "heat", label: "Isı" },
] as const);

type MeterKind = (typeof METER_KINDS)[number]["value"];

/** The part of an expense each way of sharing takes, by the way's name in domain-cost-allocation. */
const SHARE_METHODS = Object.freeze([
  { value: "equal", field: "equal_share", label: "Eşit (%)" },
  { value: "land_share", field: "land_part", label: "Arsa payına göre (%)" },
  { value: "area", field: "area_part", label: "Brüt m²’ye göre (%)" },
  { value: "persons", field: "people_part", label: "Kişi sayısına göre (%)" },
  { value: "meter", field: "meter_part", label: "Sayaca göre (%)" },
] as const);

const part = (index: number) =>
  ({
    kind: "number",
    label: (SHARE_METHODS[index] as (typeof SHARE_METHODS)[number]).label,
    scale: "pct2",
    min: 0,
    max: 10_000,
  }) as const;

/** Dağıtım anahtarı (`allocation.key`): how an expense is shared among the flats. */
const SHARE_KEY = defineRecord({
  id: "share_key",
  module: "allocation",
  class: "main",
  channel: "allocation.key",
  terms: { one: "shareKey", many: "shareKey.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 80,
    },
    equal_share: { ...part(0), help: "Payların toplamı %100 olur." },
    land_part: part(1),
    area_part: part(2),
    people_part: part(3),
    meter_part: part(4),
    meter: {
      kind: "choice",
      label: "Hangi sayaç",
      options: METER_KINDS,
      help: "Yalnız sayaca göre pay varsa seçilir.",
    },
    block: {
      kind: "ref",
      label: { term: "block" },
      record: "unit",
      display: "name",
      table: "asset_object",
      help: "Boşsa bütün daireler katılır; bir blok seçilirse yalnız oradakiler.",
    },
    parts: { kind: "text", label: "Nasıl", readOnly: true },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "parts", sortable: false }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: false,
  export: {
    columns: [
      "name",
      "equal_share",
      "land_part",
      "area_part",
      "people_part",
      "meter_part",
    ],
  },
  print: false,
});

/** Who a flat's share is asked from. */
const SHARE_PAYERS = Object.freeze([
  { value: "occupant", label: "Oturandan" },
  { value: "owner", label: "Malikten" },
] as const);

type SharePayer = (typeof SHARE_PAYERS)[number]["value"];

export type { MeterKind, SharePayer };
export { METER_KINDS, SHARE_KEY, SHARE_METHODS, SHARE_PAYERS };

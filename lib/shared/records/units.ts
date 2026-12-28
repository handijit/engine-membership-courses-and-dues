import { defineRecord } from "@handijitcom/engine-kit";
import type { RecordDefinition } from "@handijitcom/engine-kit";

/** The kinds of a place (domain-asset's types), said in the program's words. */
const UNIT_KINDS = Object.freeze([
  { value: "classroom", label: { term: "classroom" } },
  { value: "hall", label: { term: "hall" } },
  { value: "field", label: { term: "field" } },
  { value: "block", label: { term: "block" } },
  { value: "floor", label: { term: "floor" } },
  { value: "apartment", label: { term: "apartment" } },
  { value: "storage", label: { term: "storage" } },
] as const);

type UnitKind = (typeof UNIT_KINDS)[number]["value"];

/** The kinds someone owns or lives in. */
const HELD_KINDS: readonly string[] = Object.freeze(["apartment"]);

/**
 * Birim (`units.unit`): a place in the tree, and for a flat what its dues are shared by. A
 * program offers the kinds it has, the first a new record's.
 */
const unitRecord = (kinds: readonly UnitKind[]): RecordDefinition => {
  const isHeld = kinds.some((kind) => HELD_KINDS.includes(kind));
  return defineRecord({
    id: "unit",
    module: "units",
    class: "main",
    channel: "units.unit",
    terms: { one: "unit", many: "unit.plural" },
    fields: {
      name: {
        kind: "text",
        label: "Ad",
        required: true,
        search: true,
        maxLength: 80,
      },
      kind: {
        kind: "choice",
        label: "Tür",
        required: true,
        default: kinds[0] as string,
        options: UNIT_KINDS.filter(({ value }) => kinds.includes(value)),
      },
      parent: {
        kind: "ref",
        label: "Bulunduğu yer",
        record: "unit",
        display: "name",
        table: "asset_object",
      },
      capacity: { kind: "integer", label: "Kapasite", min: 1, max: 100_000 },
      land_share: {
        kind: "integer",
        label: "Arsa payı",
        min: 1,
        max: 1_000_000,
      },
      gross_m2: {
        kind: "number",
        label: "Brüt m²",
        scale: "qty4",
        min: 1,
      },
      people_count: { kind: "integer", label: "Kişi sayısı", min: 0, max: 100 },
      note: { kind: "text", label: "Not", multiline: true, maxLength: 1000 },
      path: { kind: "text", label: "Yeri", readOnly: true },
      owner: { kind: "text", label: "Malik", readOnly: true },
      occupant: { kind: "text", label: "Oturan", readOnly: true },
      phone: { kind: "phone", label: "Telefon", readOnly: true },
      dues: { kind: "number", label: "Aidat", scale: "kurus", readOnly: true },
      owed: { kind: "number", label: "Borç", scale: "kurus", readOnly: true },
      last_payment: { kind: "date", label: "Son tahsilat", readOnly: true },
      holding: {
        kind: "choice",
        label: "Durum",
        readOnly: true,
        options: [
          { value: "rented", label: "Kiracılı" },
          { value: "owned", label: "Malik oturuyor" },
          { value: "empty", label: "Boş" },
        ],
      },
    },
    title: "name",
    rules: (row) =>
      HELD_KINDS.includes(row.kind as string)
        ? []
        : (["land_share", "people_count"] as const).flatMap((field) =>
            row[field] === null || row[field] === undefined
              ? []
              : [{ field, message: "Yalnız dairede yazılır." }]
          ),
    list: {
      columns: [
        { field: "path" },
        ...(isHeld
          ? [
              { field: "occupant", sortable: false } as const,
              { field: "owner", sortable: false } as const,
              { field: "dues", sortable: false } as const,
              { field: "owed", sortable: false } as const,
              { field: "phone", sortable: false } as const,
              { field: "last_payment", sortable: false } as const,
            ]
          : [{ field: "capacity", sortable: false } as const]),
        { field: "kind", sortable: false },
      ],
      defaultSort: { field: "path", direction: "asc" },
      filters: [
        { id: "kind", label: "Tür", field: "kind", kind: "choice" },
        { id: "parent", label: "Bulunduğu yer", field: "parent", kind: "ref" },
        ...(isHeld
          ? [
              {
                id: "holding",
                label: "Durum",
                field: "holding",
                kind: "choice",
              } as const,
              {
                id: "owed",
                label: "Borç",
                field: "owed",
                kind: "range",
              } as const,
            ]
          : []),
      ],
    },
    import: {
      headers: {
        name: [
          "daire",
          "daire no",
          "derslik",
          "tesis",
          "salon",
          "saha",
          "yer",
          "ad",
        ],
        kind: ["tür", "tip"],
        land_share: ["arsa payı"],
        gross_m2: ["m2", "brüt m2", "metrekare"],
        people_count: ["kişi", "kişi sayısı"],
      },
    },
    export: {
      columns: [
        "path",
        "name",
        "kind",
        "capacity",
        "land_share",
        "gross_m2",
        "people_count",
        ...(isHeld
          ? ([
              "owner",
              "occupant",
              "phone",
              "dues",
              "owed",
              "last_payment",
            ] as const)
          : []),
      ],
    },
    print: false,
  }) as unknown as RecordDefinition;
};

/** The place with every kind: what the channels are named from. */
const UNIT = unitRecord(UNIT_KINDS.map(({ value }) => value));

export type { UnitKind };
export { HELD_KINDS, UNIT, UNIT_KINDS, unitRecord };

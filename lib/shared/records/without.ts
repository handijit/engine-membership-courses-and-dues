import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap, RecordDefinition } from "@handijitcom/engine-kit";

import { omit } from "../omit";

/** A record without some of its fields: out of its form, list, filters, import and export alike. */
const recordWithout = (
  record: RecordDefinition,
  gone: readonly string[]
): RecordDefinition => {
  const isKept = ({ field }: { readonly field: string }): boolean =>
    !gone.includes(field);
  const { fields, list, import: imported, export: exported } = record;
  const rest: RecordDefinition = {
    ...record,
    fields: omit(fields, ...gone) as FieldMap,
    list: {
      ...list,
      columns: list.columns.filter(isKept),
      ...(list.filters === undefined
        ? {}
        : { filters: list.filters.filter(isKept) }),
    },
    ...(typeof imported === "object" && imported.headers !== undefined
      ? { import: { ...imported, headers: omit(imported.headers, ...gone) } }
      : {}),
    ...(typeof exported === "object" && exported.columns !== undefined
      ? {
          export: {
            ...exported,
            columns: exported.columns.filter((field) => !gone.includes(field)),
          },
        }
      : {}),
  };
  return defineRecord(rest);
};

export { recordWithout };

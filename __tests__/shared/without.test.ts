import { defineRecord } from "@handijitcom/engine-kit";
import { expect, it } from "vitest";

import { recordWithout } from "../../lib/shared/records/without";

const PLAIN = {
  id: "thing",
  module: "core",
  class: "main",
  terms: { one: "service", many: "service.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true },
    note: { kind: "text", label: "Not" },
  },
  title: "name",
} as const;

it("takes a field out of a list that is not filtered", () => {
  const rest = recordWithout(
    defineRecord({
      ...PLAIN,
      list: {
        columns: [{ field: "name" }, { field: "note" }],
        defaultSort: { field: "name", direction: "asc" },
      },
      import: {},
    } as never),
    ["note"]
  );
  expect(rest.list.columns.map(({ field }) => field)).toEqual(["name"]);
  expect(rest.list.filters).toBeUndefined();
  expect(rest.import).toEqual({});
});

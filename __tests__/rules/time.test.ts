import { expect, it } from "vitest";

import { lasting } from "@handijitcom/engine-membership-courses-and-dues";

it.each([
  [35, "35 dk"],
  [59, "59 dk"],
  [60, "1 sa"],
  [61, "1 sa 1 dk"],
  [360, "6 sa"],
  [389, "6 sa 29 dk"],
])("says %i minutes as %s", (minutes, said) => {
  expect(lasting(minutes)).toBe(said);
});

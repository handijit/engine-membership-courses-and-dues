import { HELD_KINDS } from "@handijitcom/engine-membership-courses-and-dues";
import type { ProgramFace } from "@handijitcom/engine-membership-courses-and-dues";

/** Whether the program has places someone owns or lives in: its screens, tours and help ask this. */
const hasFlats = ({ records }: Pick<ProgramFace, "records">): boolean => {
  const kind = records.find(({ id }) => id === "unit")?.fields["kind"];
  return (
    kind !== undefined &&
    "options" in kind &&
    kind.options.some(({ value }) => HELD_KINDS.includes(value))
  );
};

export { hasFlats };

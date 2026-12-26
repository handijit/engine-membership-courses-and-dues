import type { ProgramFace } from "./program";
import { HELD_KINDS } from "./records/units";

/** Whether the program has places someone owns or lives in: its screens, reports, tours and help ask this. */
const hasFlats = ({ records }: Pick<ProgramFace, "records">): boolean => {
  const kind = records.find(({ id }) => id === "unit")?.fields["kind"];
  return (
    kind !== undefined &&
    "options" in kind &&
    kind.options.some(({ value }) => HELD_KINDS.includes(value))
  );
};

export { hasFlats };

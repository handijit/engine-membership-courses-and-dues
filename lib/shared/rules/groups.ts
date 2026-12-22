/** What a group asks of its members. */
type GroupRule = {
  readonly birthYearFrom: number | null;
  readonly birthYearTo: number | null;
  readonly level: string | null;
  readonly capacity: number | null;
  readonly members: number;
};

type GroupCandidate = {
  readonly birthYear: number | null;
  readonly level: string | null;
};

/** What of a group does not fit a person; nothing is a group that fits. */
type GroupMisfit = "birth_year" | "level" | "full";

/** The birth years a group takes, and its level where the person has one. */
const groupMisfits = (
  { birthYearFrom, birthYearTo, level, capacity, members }: GroupRule,
  person: GroupCandidate
): readonly GroupMisfit[] => {
  const hasYears = birthYearFrom !== null || birthYearTo !== null;
  const isInYears =
    person.birthYear !== null &&
    (birthYearFrom ?? person.birthYear) <= person.birthYear &&
    person.birthYear <= (birthYearTo ?? person.birthYear);
  return [
    ...(hasYears && !isInYears ? (["birth_year"] as const) : []),
    ...(level !== null && person.level !== null && level !== person.level
      ? (["level"] as const)
      : []),
    ...(capacity !== null && members >= capacity ? (["full"] as const) : []),
  ];
};

/** How many teachers a group of this size needs at one teacher for `ratio` children. */
const teachersNeeded = (members: number, ratio: number): number =>
  Math.ceil(members / ratio);

export type { GroupCandidate, GroupMisfit, GroupRule };
export { groupMisfits, teachersNeeded };

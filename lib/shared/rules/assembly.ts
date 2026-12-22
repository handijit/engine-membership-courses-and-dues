import { addDays } from "@handijitcom/date";

/** Which organ meets: the general assembly, or the few who run the place. */
type MeetingBody = "general_assembly" | "board";
/**
 * How a majority is counted: `share` in a building, by its flats and their land shares (Law 634);
 * `person` in an association, by its members (Civil Code), and in every board.
 */
type QuorumBasis = "person" | "share";

/** One who has a vote: a member, or a flat with its owner. */
type Seat = {
  readonly contact: string | null;
  readonly unit: string | null;
  readonly landShare: number | null;
  /** Here, themselves or through a proxy. */
  readonly present: boolean;
  readonly proxy: string | null;
  readonly eligible: boolean;
};

type QuorumQuestion = {
  readonly body: MeetingBody;
  readonly basis: QuorumBasis;
  /** 2: the first gathered too few. */
  readonly round: number;
  /** The statutes are changed or the association is closed: two thirds. */
  readonly qualified: boolean;
  /** How many the board and the auditors are together, an association's second meeting asks it. */
  readonly organMembers: number;
};
type Quorum = {
  readonly votes: number;
  readonly present: number;
  /** The least number of votes that must be here. */
  readonly needed: number;
  readonly shares: number;
  readonly presentShares: number;
  /** Flats whose land share is not written: the majority of shares cannot be told. */
  readonly shareless: number;
  /** Whether the land shares count at all: a building's first meeting. */
  readonly asksShares: boolean;
  readonly isMet: boolean;
};

/**
 * The votes here and in all. An owner of many flats has a vote for each, yet never more than a
 * third of all, fractions left out (Law 634, article 31).
 */
const votesOf = (
  seats: readonly Seat[],
  basis: QuorumBasis,
  all: number
): number => {
  if (basis === "person") return seats.length;
  const most = Math.max(1, Math.floor(all / 3));
  const own = new Map<string, number>();
  let ownerless = 0;
  for (const { contact } of seats)
    if (contact === null) ownerless += 1;
    else own.set(contact, (own.get(contact) ?? 0) + 1);
  return [...own.values()].reduce(
    (sum, count) => sum + Math.min(count, most),
    ownerless
  );
};

const sharesOf = (seats: readonly Seat[]): number =>
  seats.reduce((sum, { landShare }) => sum + (landShare ?? 0), 0);

/**
 * Whether enough have come. A building: more than half of the votes and of the land shares, the
 * second time whoever came (Law 634, article 30). An association: more than half of the members
 * who may attend, two thirds to change its statutes, the second time at least twice its organs
 * (Civil Code, article 78). A board: more than half of it.
 */
const quorumOf = (
  { body, basis, round, qualified, organMembers }: QuorumQuestion,
  roll: readonly Seat[]
): Quorum => {
  const seats = roll.filter(({ eligible }) => eligible);
  const here = seats.filter(({ present }) => present);
  const votes = votesOf(seats, basis, seats.length);
  const present = votesOf(here, basis, seats.length);
  const isAgain = body === "general_assembly" && round > 1;
  const half = Math.floor(votes / 2) + 1;
  const needed = isAgain
    ? basis === "share"
      ? 1
      : organMembers * 2
    : basis === "person" && qualified
      ? Math.ceil((votes * 2) / 3)
      : half;
  const asksShares = basis === "share" && !isAgain;
  const shares = sharesOf(seats);
  const presentShares = sharesOf(here);
  const shareless = asksShares
    ? seats.filter(({ landShare }) => landShare === null).length
    : 0;
  return {
    votes,
    present,
    needed,
    shares,
    presentShares,
    shareless,
    asksShares,
    isMet:
      present >= needed &&
      present > 0 &&
      (!asksShares || (shareless === 0 && presentShares * 2 > shares)),
  };
};

/**
 * The most one proxy may stand for (Law 634, article 31): two owners where there are forty flats
 * or fewer, else a twentieth of the votes.
 */
const proxyLimit = (flats: number): number =>
  flats <= 40 ? 2 : Math.floor(flats / 20);

/** The days between which a second meeting may be: 7 to 15 in a building, 7 to 60 in an association. */
const secondMeetingDays = (
  basis: QuorumBasis,
  first: string
): { readonly from: string; readonly to: string } => ({
  from: addDays(first, 7),
  to: addDays(first, basis === "share" ? 15 : 60),
});

/** The last day to call them, fifteen before; null when the law names none. */
const callBy = (
  {
    body,
    basis,
    kind,
    round,
  }: Pick<QuorumQuestion, "body" | "basis" | "round"> & {
    readonly kind: string;
  },
  on: string
): string | null =>
  body === "board" || round > 1 || (basis === "share" && kind === "ordinary")
    ? null
    : addDays(on, -15);

export type { MeetingBody, Quorum, QuorumBasis, QuorumQuestion, Seat };
export { callBy, proxyLimit, quorumOf, secondMeetingDays };

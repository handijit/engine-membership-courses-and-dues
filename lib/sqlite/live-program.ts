import type {
  MembershipProgramDefinition,
  ProgramFace,
} from "@handijitcom/engine-membership-courses-and-dues";

/** The program's words and modules, read anew on every call: the kind is chosen while it runs. */
type LiveProgram = Pick<ProgramFace, "isModuleOn" | "term" | "text"> & {
  /** The role a new card has. */
  readonly mainRole: () => ProgramFace["mainRole"];
  /** A term inside a sentence. */
  readonly lower: (key: string) => string;
  readonly face: () => ProgramFace;
  /** The kind of business from now on; null before it is chosen. */
  readonly become: (kind: string | null) => void;
};

const createLiveProgram = (
  definition: MembershipProgramDefinition
): LiveProgram => {
  let face: ProgramFace = definition;
  return {
    face: () => face,
    become: (kind) => {
      face = definition.forKind(kind);
    },
    mainRole: () => face.mainRole,
    isModuleOn: (module) => face.isModuleOn(module),
    term: (key) => face.term(key),
    lower: (key) => face.term(key).toLocaleLowerCase("tr"),
    text: (ref) => face.text(ref),
  };
};

export type { LiveProgram };
export { createLiveProgram };

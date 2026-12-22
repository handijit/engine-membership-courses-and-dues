import type {
  MembershipProgramDefinition,
  ProgramFace,
} from "@handijitcom/engine-membership-courses-and-dues";

/** The program's words and modules, read anew on every call: the kind is chosen while it runs. */
type LiveProgram = Pick<ProgramFace, "isModuleOn" | "term" | "text"> & {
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
    isModuleOn: (module) => face.isModuleOn(module),
    term: (key) => face.term(key),
    text: (ref) => face.text(ref),
  };
};

export type { LiveProgram };
export { createLiveProgram };

/** A paper given at the end of a course: what it says a person did. */
type CertificateKind = {
  /** Kept with the certificate; never changes. */
  readonly value: string;
  readonly label: string;
  /** What its numbers begin with. */
  readonly prefix: string;
  /** `attended`: they came to its lessons; `passed`: they passed the evaluation of a level. */
  readonly basis: "attended" | "passed";
};

/** What the engine gives; a sector names those it gives (`certificateKinds`), none where none is. */
const CERTIFICATE_KINDS: readonly CertificateKind[] = Object.freeze([
  {
    value: "attendance",
    label: "Katılım belgesi",
    prefix: "KB",
    basis: "attended",
  },
  { value: "level", label: "Seviye belgesi", prefix: "SB", basis: "passed" },
]);

const EVALUATION_RESULTS = Object.freeze([
  { value: "passed", label: "Geçti" },
  { value: "failed", label: "Kaldı" },
  { value: "absent", label: "Girmedi" },
] as const);

export type { CertificateKind };
export { CERTIFICATE_KINDS, EVALUATION_RESULTS };

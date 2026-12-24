/** A thing written down of a person's day: a column of the class's log. */
type LogKind = {
  /** Kept with the entry; never changes. */
  readonly value: string;
  readonly label: string;
  /** How it is written, in the empty cell's place under the grid: "hepsini yedi". */
  readonly example?: string;
  /**
   * Read from the sector's own records (a dose from its instruction: `hooks.logSources`), so it is
   * seen in the grid and told to the guardian, and never typed there.
   */
  readonly isReadOnly?: true;
};

/** What the engine's log has; a sector names its own (`logKinds`). */
const LOG_KINDS: readonly LogKind[] = Object.freeze([
  { value: "meal", label: "Öğün", example: "hepsini yedi" },
  { value: "sleep", label: "Uyku", example: "13:00–14:30" },
  { value: "diaper", label: "Bez", example: "2 kez" },
  { value: "activity", label: "Etkinlik", example: "resim yaptı" },
  { value: "homework", label: "Ödev", example: "bitirdi" },
]);

export type { LogKind };
export { LOG_KINDS };

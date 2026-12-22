import { overlaps } from "@handijitcom/domain-scheduling";
import type { Stretch } from "@handijitcom/domain-scheduling";

/** A lesson as a clash is looked for. */
type Lesson = Stretch & {
  readonly id: string;
  readonly instructor: string | null;
  readonly room: string | null;
};

type Clash = {
  readonly lesson: string;
  readonly over: "instructor" | "room";
};

/** Rule 9: a teacher or a room is in one lesson at a time; a reason passes the warning. */
const clashesOf = (
  lesson: Lesson,
  others: readonly Lesson[]
): readonly Clash[] =>
  others
    .filter((other) => other.id !== lesson.id && overlaps(lesson, other))
    .flatMap((other) =>
      (["instructor", "room"] as const)
        .filter((over) => lesson[over] !== null && lesson[over] === other[over])
        .map((over) => ({ lesson: other.id, over }))
    );

export type { Clash, Lesson };
export { clashesOf };

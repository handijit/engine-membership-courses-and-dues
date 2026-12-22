import type { UndoStep } from "@handijitcom/data/sqlite";
import { moduleTables } from "@handijitcom/engine-kit/sqlite";
import type { EngineModule } from "@handijitcom/engine-kit/sqlite";

import { MEMBERSHIP_MIGRATION_CHAIN } from "./chain";
import type { MembershipWorld } from "./world";

type TakeBack = {
  /**
   * Whether "Geri al" beside a done message keeps its word: the step is the file's very last change
   * (what an operation without an undo of its own wrote after it is not another's to take back), and
   * it wrote no ledger row, which only a reversing act puts right.
   */
  readonly isOpen: (step: UndoStep) => boolean;
  /** A step was taken back: the one right before it is the last change again. */
  readonly done: (step: UndoStep) => void;
};

const createTakeBack = (
  { data: { journal } }: Pick<MembershipWorld, "data">,
  sector: readonly EngineModule[] = []
): TakeBack => {
  const tables = moduleTables([...MEMBERSHIP_MIGRATION_CHAIN, ...sector]);
  let undone = { from: -1, to: -1 };
  return {
    isOpen: ({ from, to }) => {
      const last = journal.lastSeq();
      return (
        (last === to || (last === undone.to && undone.from === to)) &&
        journal
          .read({ after: from, limit: to - from })
          .every(
            ({ op, table }) =>
              op === "event" || tables.get(table).behaviour !== "ledger"
          )
      );
    },
    done: ({ from }) => {
      undone = { from, to: journal.lastSeq() };
    },
  };
};

export { createTakeBack };

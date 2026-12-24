import type { UndoStep } from "@handijitcom/data/sqlite";
import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { moduleTables } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineWorld,
  OperationWorld,
} from "@handijitcom/engine-kit/sqlite";

import { MEMBERSHIP_MIGRATION_CHAIN } from "./chain";

type TakeBack = {
  /** The transaction of the writes without an undo of their own: they close the steps before them. */
  readonly transaction: OperationWorld["transaction"];
  /**
   * Whether "Geri al" beside a done message keeps its word: no operation without an undo wrote
   * after the step (its change is not the step's to take back), and the step wrote no ledger row,
   * which only a reversing act puts right.
   */
  readonly isOpen: (step: UndoStep) => boolean;
  /** The tables the step wrote. */
  readonly tablesOf: (step: UndoStep) => ReadonlySet<string>;
};

/** The copies of the papers handed out: printing one changes no record. */
const PAPER_TABLES: ReadonlySet<string> = new Set(
  DOC_TEMPLATE_MODULE.tables.map(({ name }) => name)
);

const createTakeBack = (
  { context: { data, transaction }, undo }: EngineWorld,
  sector: readonly EngineModule[] = []
): TakeBack => {
  const { journal } = data;
  const tables = moduleTables([...MEMBERSHIP_MIGRATION_CHAIN, ...sector]);
  const written = ({ from, to }: Pick<UndoStep, "from" | "to">) =>
    journal.read({ after: from, limit: to - from });
  let closedAt = 0;
  return {
    transaction: (work) => {
      const before = journal.lastSeq();
      const steps = undo.steps().length;
      const result = transaction(work);
      const last = journal.lastSeq();
      // Taking a step back is a write too: the one before it is open again.
      if (
        last > before &&
        undo.steps().length === steps &&
        written({ from: before, to: last }).some(
          ({ table }) => !PAPER_TABLES.has(table)
        )
      )
        closedAt = last;
      return result;
    },
    isOpen: (step) =>
      step.to > closedAt &&
      written(step).every(
        ({ op, table }) =>
          op === "event" || tables.get(table).behaviour !== "ledger"
      ),
    tablesOf: (step) => new Set(written(step).map(({ table }) => table)),
  };
};

export type { TakeBack };
export { createTakeBack };

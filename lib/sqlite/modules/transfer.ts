import {
  isExported,
  isImported,
} from "@handijitcom/engine-membership-courses-and-dues";
import { transferOps } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { MembershipWorld } from "../world";

/** `transfer`: the records as one Excel file, and those a spreadsheet brings in. */
const transferModule = ({
  context,
  definition,
  operations,
  ops,
  program,
}: MembershipWorld): OperationTable =>
  transferOps(operations, {
    exports: definition.records.filter(isExported),
    imports: definition.records.filter(isImported),
    ops,
    journal: context.journal,
    term: program.term,
  });

export { transferModule };

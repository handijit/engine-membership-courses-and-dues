// The host's data process (Electron's utility process).
import { serveDataProcess } from "@handijitcom/data/electron";
import { createMembershipDataHost } from "@handijitcom/engine-membership-courses-and-dues/sqlite";

import { PROGRAM } from "../../program";
import { SAMPLE } from "../../sample";

declare const __DOCUMENT_CSS__: string;

serveDataProcess(
  process.parentPort,
  createMembershipDataHost({
    program: PROGRAM,
    stylesheet: __DOCUMENT_CSS__,
    sector: { sample: SAMPLE },
  })
);

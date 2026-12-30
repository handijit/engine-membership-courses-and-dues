import type { OutputName } from "@handijitcom/doc-template/sqlite";
import { OUTPUT_NAMES } from "@handijitcom/engine-membership-courses-and-dues";

/**
 * What a paper's file is called: whose or what's it is, the paper's name, and its number or its days
 * ("Elif Ak", "Kayıt sözleşmesi", "S00012"). The parts are made a file's name by app-kit.
 */
const fileName = (code: string, of: unknown, detail: unknown): OutputName => ({
  of: typeof of === "string" && of !== "" ? of : null,
  document: OUTPUT_NAMES[code] as string,
  detail: detail === undefined || detail === null ? null : String(detail),
});

export { fileName };

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SQLITE = join(import.meta.dirname, "../../lib/sqlite");

/** The data process's source by its path under `lib/sqlite`, as the audits read it. */
const sources = (): Readonly<Record<string, string>> =>
  Object.fromEntries(
    readdirSync(SQLITE, { recursive: true, encoding: "utf8" })
      .filter((path) => path.endsWith(".ts"))
      .map((path) => [path, readFileSync(join(SQLITE, path), "utf8")])
  );

export { sources };

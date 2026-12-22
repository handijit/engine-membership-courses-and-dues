import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SCREENS = join(import.meta.dirname, "../../lib/react");

/** The screens' source by its path under `lib/react`, as the audits read it. */
const screens = (): Readonly<Record<string, string>> =>
  Object.fromEntries(
    readdirSync(SCREENS, { recursive: true, encoding: "utf8" })
      .filter((path) => /\.tsx?$/u.test(path))
      .map((path) => [path, readFileSync(join(SCREENS, path), "utf8")])
  );

export { screens };

import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const LIB = join(import.meta.dirname, "../../lib/react");

// The kit's message closes the one before it, and its engine closes it on every change: a page that
// takes either from elsewhere leaves a "Geri al" open that takes back what is no longer so.
it("every page says and writes through the kit", () => {
  const pages = globSync("**/*.{ts,tsx}", { cwd: LIB }).filter(
    (name) => name !== "kit.tsx"
  );
  expect(pages.length).toBeGreaterThan(80);
  const elsewhere = pages.filter((name) =>
    [
      ...readFileSync(join(LIB, name), "utf8").matchAll(
        /import \{([^}]*)\} from "@handijitcom\/(?:ui|app-kit\/program-react)"/gu
      ),
    ].some(([, names = ""]) => /\b(?:toast|useEngine)\b/u.test(names))
  );
  expect(elsewhere).toEqual([]);
});

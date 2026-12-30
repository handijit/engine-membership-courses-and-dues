import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const LIB = join(import.meta.dirname, "../../lib/sqlite");

// A paper without a name of its own is saved as "belge", and is never found again.
it("every paper names its file by whose it is", () => {
  const papers = readdirSync(LIB)
    .filter((name) => name.endsWith(".ts") && name !== "world.ts")
    .flatMap((name) =>
      readFileSync(join(LIB, name), "utf8")
        .split("outputs.register({")
        .slice(1)
        .map((text) => ({
          code: /code: "([^"]+)"/u.exec(text)?.[1],
          isNamed: /^ {4}fileName:/mu.test(text.split("\n  });")[0] ?? ""),
        }))
    );
  expect(papers.length).toBeGreaterThan(25);
  expect(papers.filter(({ isNamed }) => !isNamed)).toEqual([]);
});

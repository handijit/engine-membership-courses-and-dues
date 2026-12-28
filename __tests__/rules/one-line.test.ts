// A phone, a day with its hour and an amount are read whole: on a narrow screen the texts beside
// them wrap, not they. Every column that draws one carries the class the stylesheet keeps on one line.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, it } from "vitest";

const LIB = resolve(import.meta.dirname, "../../lib");
/** What draws a value that is never broken. */
const WHOLE = /\b(?:formatPhone|formatDateTime|lessonTime)\(/u;

const files = readdirSync(join(LIB, "react"), { recursive: true })
  .map(String)
  .filter((name) => name.endsWith(".tsx"));

/** The columns that draw such a value: where, and whether they carry the class. */
const columnsOf = (name: string) => {
  const lines = readFileSync(join(LIB, "react", name), "utf8").split("\n");
  return lines.flatMap((line, at) => {
    if (!WHOLE.test(line)) return [];
    const near = lines.slice(Math.max(0, at - 8), at + 1);
    const render = near.findLastIndex((each) => /^\s*render: /u.test(each));
    if (render < 0) return [];
    return [
      {
        where: `${name}:${String(at + 1)}`,
        isWhole: near[render - 1]?.includes("className: ONE_LINE") === true,
      },
    ];
  });
};

it("keeps a phone and a day with its hour on one line in every table", () => {
  const found = files.flatMap(columnsOf);
  expect(found.length).toBeGreaterThan(10);
  expect(found.filter(({ isWhole }) => !isWhole)).toEqual([]);
});

it("keeps them and every amount so in the stylesheet", () => {
  expect(readFileSync(join(LIB, "styles.css"), "utf8")).toMatch(
    /\.hd-membership-line,\s*\[data-qa-kind="money"\]\s*\{\s*white-space: nowrap;\s*\}/u
  );
});

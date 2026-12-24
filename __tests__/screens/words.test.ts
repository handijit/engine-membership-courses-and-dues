import {
  defineMembershipProgram,
  MENU_ITEMS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { ProgramFace } from "@handijitcom/engine-membership-courses-and-dues";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { helpOf } from "../../lib/react/help";
import { toursOf } from "../../lib/react/tours";

/** Every module and every item of the menu, over the places given. */
const programOf = (
  unitKinds: readonly ("classroom" | "apartment")[]
): ProgramFace =>
  defineMembershipProgram({
    id: "words",
    name: "Han Dijit Söz",
    glyph: "program-frame",
    roles: ["student", "guardian"],
    personMark: "öğrenci",
    unitKinds,
    menu: MENU_ITEMS,
    terms: {
      level: "Kategori",
      "level.plural": "Kategoriler",
      "level.acc": "kategoriyi",
    },
  });

/** What the tours and the help panel say. */
const said = (face: ProgramFace): readonly string[] => [
  ...toursOf(face).flatMap(({ title, summary, steps }) => [
    title,
    summary ?? "",
    ...steps.flatMap((step) => [step.title, step.content as string]),
  ]),
  ...helpOf(face).flatMap(({ title, summary, body }) => [
    title,
    summary ?? "",
    renderToStaticMarkup(body as ReactNode),
  ]),
];
const having = (face: ProgramFace, words: RegExp): readonly string[] =>
  said(face).filter((text) => words.test(text));

const FLAT_WORDS = /daire|malik|kiracı|sayac|sayaç/iu;

describe("the words of a kind of business", () => {
  it("tells of flats and their owners only where there are flats", () => {
    expect(having(programOf(["classroom"]), FLAT_WORDS)).toEqual([]);
    expect(having(programOf(["apartment"]), FLAT_WORDS)).not.toEqual([]);
  });

  it("calls a level by the program's own word", () => {
    expect(having(programOf(["classroom"]), /seviye/iu)).toEqual([]);
  });

  it("walks the whole menu in its order, then Settings and Help", () => {
    const [general] = toursOf(programOf(["classroom"]));
    expect(general?.steps.map(({ id }) => id)).toEqual([
      ...MENU_ITEMS,
      "settings",
      "help",
    ]);
  });
});

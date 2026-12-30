import { readFileSync } from "node:fs";
import { join } from "node:path";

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

const SOURCES = join(import.meta.dirname, "../../lib/react");
/** The files a screen's tabs stand in, where its name does not say them; a list's with its record's page. */
const FILES: Readonly<Record<string, readonly string[]>> = {
  settings: ["pages/SettingsScreen"],
  invoices: ["pages/InvoicePages"],
  "exam-questions": ["pages/ExamQuestionsPage"],
  "dues-run": ["pages/DuesRunPage"],
  "day-end": ["pages/DayEndPage"],
  facility: ["pages/FacilityPage", "facility"],
  contracts: ["pages/PartnersPage", "pages/ContractPage"],
  exams: ["pages/ExamsPage", "pages/ExamPage"],
  people: ["pages/PeoplePage", "pages/PersonPage"],
  assessment: ["pages/MarksPage", "pages/AssessmentPage"],
  marks: ["pages/MarksPage"],
};
const sourceOf = (view: string): string =>
  (FILES[view] ?? [`pages/${view.charAt(0).toUpperCase()}${view.slice(1)}Page`])
    .map((name) => readFileSync(join(SOURCES, `${name}.tsx`), "utf8"))
    .join("");
/** The tabs a sentence speaks of: "Biniş sekmesinde". */
const TAB_WORDS =
  /([\p{Lu}][\p{L}-]*(?: [\p{Ll}][\p{L}-]*){0,2}) sekmesi(?!nde bıraktığınız)/gu;

it("help and tours speak of a tab only where a page has it", () => {
  const face = programOf(["classroom", "apartment"]);
  /** Whether a page writes these words, on its own or by the program's word for them. */
  const writes = (page: string, words: string): boolean =>
    page.includes(`"${words}"`) ||
    [...page.matchAll(/term\("([^"]+)"\)/gu)].some(
      ([, key = ""]) => face.term(key) === words
    );
  const told = [
    ...helpOf(face).map(({ body, screens = [], route }) => ({
      text: renderToStaticMarkup(body as ReactNode),
      views: [...screens, (route as { view: string }).view],
    })),
    ...toursOf(face).flatMap(({ steps }) =>
      steps.map(({ content, route }) => ({
        text: content as string,
        views: [(route as { view: string }).view],
      }))
    ),
  ];
  const seen = told.flatMap(({ text, views }) =>
    [...text.matchAll(TAB_WORDS)].map(([, tab = ""]) => ({
      tab,
      page: views.map(sourceOf).join(""),
    }))
  );
  expect(seen.length).toBeGreaterThan(15);
  expect(
    seen.filter(({ page, tab }) => !writes(page, tab)).map(({ tab }) => tab)
  ).toEqual([]);
});

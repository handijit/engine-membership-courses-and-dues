import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const LIB = join(import.meta.dirname, "../../lib");

/** What a program calls its own way (`ENGINE_TERMS`), in the engine's words and in every sector's. */
const WORDS =
  /(?<!\p{L})(üye|ders(?!hane)|gru[pb]|takım|sınıf|dönem|sezon|seviye|kategori|eğitmen|öğretmen|antren|aday(?!l)|ön kay[ıd]|öğrenci|sporcu|çocu[kğ]|sakin(?!\p{L}*leş)|sponsor|tesis(?!at)|görevli)/iu;

/** Where such a word is right whatever the program: whose text it is, and why. */
const RIGHT: readonly (readonly [file: RegExp, text: RegExp, why: string])[] = [
  [/^shared\/terms\.ts$/u, /./u, "the engine's words themselves"],
  [/^react\/menu\.tsx$/u, /./u, "a name the program's own word stands over"],
  [/contract/u, /./u, "a contract's text is its law's"],
  [/^react\/dialogs\/enrollment\.tsx$/u, /üyelik|saat ders/iu, "the law's"],
  [/board|Meeting|Roll/u, /üye/iu, "one of a board, not of the business"],
  [/./u, /personelinin çocuğu/u, "the ministry's rule of discounts"],
  [
    /^shared\/messages\.ts$/u,
    /^grup$|çocuğunuz henüz/u,
    "a mark; a pupil's parent",
  ],
  [/^sqlite\/partners\.ts$/u, /^sponsorship$/u, "a code"],
  [/exam/iu, /ders|etüt|öğrenci no|dönem/iu, "an exam's subject and term"],
  [
    /^(react\/(help\.tsx|tours\.ts))$/u,
    /Etüt grubu|etüt grubu|Dersleri, soru/u,
    "of exams",
  ],
  [/./u, /deneme dersi/iu, "an applicant's first visit, everywhere"],
  [/^shared\/rules\/gate\.ts$/u, /üyeli/iu, "a door stands in a gym alone"],
  [/^shared\/records\/catalog\.ts$/u, /^Üyelik/u, "a way of selling"],
  [/^shared\/records\/enrollment\.ts$/u, /^Aidatta bir dönem/u, "of billing"],
  [/^react\/pages\/TermPage\.tsx$/u, /ödeme dönem/u, "of billing"],
  [/^sqlite\/allocation-outputs\.ts$/u, /okuma dönemi/u, "of a meter"],
  [/^shared\/records\/program\.ts$/u, /^(Dönem|Sezon|Takım)$/u, "a choice"],
  [/^shared\/records\/match\.ts$/u, /^Görevli$/u, "a part in a squad"],
  [/^shared\/assessment\.ts$/u, /^Seviye belgesi$/u, "a paper's name"],
  [/^sqlite\/certificates\.ts$/u, /ders\) katılmıştır/u, "hours of teaching"],
  [/^sqlite\/leads\.ts$/u, /^Aday$/u, "a kind of file no screen shows"],
];

const files = readdirSync(LIB, { recursive: true, encoding: "utf8" })
  .filter((path) => /\.tsx?$/u.test(path))
  .map((path) => join(LIB, path));

/** Whether a text is only looked for, never shown: a file's headers, a help article's keywords. */
const isSought = (node: ts.Node): boolean =>
  !ts.isSourceFile(node) &&
  ((ts.isPropertyAssignment(node) &&
    /^(headers|keywords)$/u.test(node.name.getText())) ||
    isSought(node.parent));

const textOf = (node: ts.Node): string | null =>
  ts.isStringLiteral(node) ||
  ts.isNoSubstitutionTemplateLiteral(node) ||
  ts.isJsxText(node)
    ? node.text
    : ts.isTemplateExpression(node)
      ? node.head.text +
        node.templateSpans.map(({ literal }) => `…${literal.text}`).join("")
      : null;

const fixedIn = (path: string): readonly string[] => {
  const source = ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true
  );
  const file = relative(LIB, path);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    const text = textOf(node)
      // A mark the user's text is filled at is no word of the sentence.
      ?.replaceAll(/\{[^{}]*\}/gu, "")
      .replaceAll(/\s+/gu, " ")
      .trim();
    if (
      text !== undefined &&
      WORDS.test(text) &&
      !/\b(SELECT|FROM)\b/u.test(text) &&
      !isSought(node) &&
      !RIGHT.some(([where, what]) => where.test(file) && what.test(text))
    )
      found.push(`${file}: ${text}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
};

it("no sentence says a word the program may call otherwise", () => {
  // Say it with `term`/`lower` (`{term:…}` in a record), in a form of `ENGINE_TERMS`, or around it.
  expect(files.flatMap(fixedIn)).toEqual([]);
});

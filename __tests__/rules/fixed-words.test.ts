import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { DEFAULT_ALLOW, DEFAULT_TERMS } from "@handijitcom/qa";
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

/**
 * qa's words no screen says, a "hesap" the first of them. An English one in small letters is a name
 * in the code; what a screen shows is read there again.
 */
const isForbidden = (text: string): boolean => {
  // "Hesabı kapalı" reads as an account somebody closed: "Borç yok".
  const said = DEFAULT_ALLOW.filter(
    (allowed) => allowed !== "Hesabı kapalı"
  ).reduce<string>(
    (rest, allowed) => rest.replace(allowed, ""),
    text.replaceAll(/\b(dashboard|entity|status|workflow)\b/gu, "")
  );
  return DEFAULT_TERMS.some(({ pattern }) => new RegExp(pattern).test(said));
};
const ALLOWED: typeof RIGHT = [
  [/contract/u, /./u, "a contract's text is its law's"],
  [
    /^react\/(help\.tsx|tours\.ts|pages\/(Gate|Person)Page\.tsx)$|^sqlite\/(outputs|modules\/gate)\.ts$/u,
    /kart/iu,
    "the member's own card, printed and read at the door",
  ],
  [/^react\/help\.tsx$/u, /kesintiyi hesaplar/u, "a verb: it works out"],
  [/^sqlite\/letters\.ts$/u, /^Hesap: ….$/u, "a bank account's number"],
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

/** The texts of a file that say a word, but for where it is right. */
const saying = (
  path: string,
  isSaid: (text: string) => boolean,
  right: typeof RIGHT
): readonly string[] => {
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
      isSaid(text) &&
      !/\b(SELECT|FROM)\b/u.test(text) &&
      !isSought(node) &&
      !right.some(([where, what]) => where.test(file) && what.test(text))
    )
      found.push(`${file}: ${text}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
};

it("no sentence says a word the program may call otherwise", () => {
  // Say it with `term`/`lower` (`{term:…}` in a record), in a form of `ENGINE_TERMS`, or around it.
  expect(
    files.flatMap((path) => saying(path, (text) => WORDS.test(text), RIGHT))
  ).toEqual([]);
});

it("no sentence says a word qa forbids", () => {
  expect(files.flatMap((path) => saying(path, isForbidden, ALLOWED))).toEqual(
    []
  );
});

import { ALL_RECORDS } from "@handijitcom/engine-membership-courses-and-dues";
import { expect, it } from "vitest";

// A list kept in a spreadsheet names its first column by the trade's own word: each word a program
// calls a page by is known, so that no column is left for the user to match by hand.
it.each([
  ["contact", "name", ["öğrenci", "çocuk", "sporcu", "üye", "malik", "kiracı"]],
  ["unit", "name", ["derslik", "tesis", "saha", "daire", "yer"]],
  ["group", "name", ["grup", "sınıf", "takım", "takım adı", "grup dersi"]],
  ["employee", "name", ["eğitmen", "antrenör", "öğretmen", "görevli"]],
  ["enrollment", "contact", ["öğrenci", "sporcu", "üye", "sakin"]],
])("%s: the column of the trade's word is found", (id, field, words) => {
  const record = ALL_RECORDS.find((each) => each.id === id);
  const known = record?.import === false ? undefined : record?.import?.headers;
  expect(known?.[field]).toEqual(expect.arrayContaining(words));
});

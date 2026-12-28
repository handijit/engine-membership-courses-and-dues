// Every kind of record a spreadsheet brings in, from a CSV and from an Excel file as a user has
// them: read, matched by its headers, checked, written, seen in its list, and taken back whole.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { exportTables } from "@handijitcom/data/sheet";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { answerDialogs, button, menu, row, settings, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

type Kind = {
  /** The chip under "Ne aktarılacak?". */
  what: string;
  /** What the rows of a format are told apart by. */
  sheet: (mark: string) => {
    headers: string[];
    rows: (string | number | Date | null)[][];
  };
  /** Opens the list the rows are to be in. */
  open: (page: Page) => Promise<void>;
  /** Whose row it is, when the sheet writes of someone already there. */
  who?: RegExp;
  /** What a written row says besides its mark. */
  says: readonly (string | RegExp)[];
};

const KINDS: readonly Kind[] = [
  {
    what: "Öğrenciler",
    sheet: (mark) => ({
      headers: ["Ad Soyad", "Cep", "Doğum Tarihi", "Borç"],
      rows: [
        [`Ece ${mark}`, "0532 111 22 33", new Date("2015-04-12"), 1250.5],
        [`Efe ${mark}`, "", null, null],
      ],
    }),
    open: (page) => menu(page, "Öğrenciler"),
    says: ["1.250,50 TL borçlu"],
  },
  {
    what: "Eğitmenler",
    sheet: (mark) => ({
      headers: ["Ad Soyad", "Görev", "Telefon", "İşe giriş"],
      rows: [
        [
          `Ece ${mark}`,
          "Piyano eğitmeni",
          "0533 222 33 44",
          new Date("2026-09-01"),
        ],
      ],
    }),
    open: (page) => menu(page, "Eğitmenler"),
    says: ["Piyano eğitmeni"],
  },
  {
    what: "Yerler",
    sheet: (mark) => ({
      headers: ["Derslik", "Tür", "Kontenjan"],
      rows: [[`Ece ${mark}`, "Derslik", 14]],
    }),
    open: (page) => menu(page, "Yerler"),
    says: ["Derslik"],
  },
  {
    what: "Gruplar",
    sheet: (mark) => ({
      headers: ["Sınıf kodu", "Grup adı", "Kontenjan"],
      rows: [[`K-${mark}`, `Ece ${mark}`, 9]],
    }),
    open: (page) => menu(page, "Gruplar"),
    says: ["0 / 9"],
  },
  {
    what: "Kayıtlar",
    sheet: () => ({
      headers: ["Öğrenci", "Hizmet", "Başlama tarihi", "Ücret"],
      rows: [["Emre Uslu", "Konuşma kulübü", new Date("2026-12-01"), 850]],
    }),
    open: (page) => menu(page, "Kayıtlar"),
    who: /Emre Uslu/,
    says: ["Konuşma kulübü"],
  },
  {
    what: "Adaylar",
    sheet: (mark) => ({
      headers: ["Aday", "GSM", "İlgilendiği kurs", "Nereden duydu"],
      rows: [
        [
          `Ece ${mark}`,
          "0535 444 55 66",
          "Hafta sonu İngilizce",
          "Sosyal medya",
        ],
      ],
    }),
    open: (page) => menu(page, "Adaylar"),
    says: ["Hafta sonu İngilizce"],
  },
  {
    what: "Giderler",
    sheet: (mark) => ({
      headers: ["Gider tarihi", "Gider kalemi", "Tutar", "Kasa", "Firma"],
      rows: [[new Date("2026-12-22"), "Kira", 3400, "Kasa", `Ece ${mark}`]],
    }),
    open: async (page) => {
      await menu(page, "Kasa ve giderler");
      await tab(page, /Giderler/);
    },
    says: ["3.400,00"],
  },
];

/** From "Dosya seç" to the written rows, as many steps as the file needs. */
const bringIn = async (page: Page, what: string): Promise<void> => {
  await settings(page, "İçe ve dışa aktarma");
  await button(page, "İçe aktarmayı başlat").click();
  // The menu has an item of the same name.
  await page
    .getByRole("radiogroup", { name: "Ne aktarılacak?" })
    .getByText(what, { exact: true })
    .click();
  await button(page, "Dosya seç").click();
  const commit = page.getByRole("button", { name: /^İçe aktar$/ });
  const go = page.getByRole("button", { name: /^(İleri|Denetle)$/ });
  for (let step = 0; step < 4; step += 1) {
    await expect(commit.or(go).first()).toBeEnabled();
    if (await commit.isVisible()) break;
    await go.first().click();
  }
  await commit.click();
  await expect(page.getByText(/aktarıldı/).first()).toBeVisible();
};

for (const format of ["csv", "xlsx"] as const)
  test(`every kind comes in from ${format}, and is taken back`, async () => {
    test.setTimeout(240_000);
    const { app, page, folder } = await launchHost();
    page.setDefaultTimeout(8_000);
    await passFirstStart(page, { company: "Bilgi Kurs", isSample: true });
    const mark = format === "csv" ? "Virgül" : "Tablo";
    for (const { what, sheet, open, says, who = /Ece / } of KINDS)
      await test.step(what, async () => {
        const { headers, rows } = sheet(mark);
        const file = join(folder, `${what}.${format}`);
        writeFileSync(
          file,
          exportTables(
            [
              {
                name: what,
                columns: headers.map((header, at) => {
                  const [first] = rows.map((cells) => cells[at]);
                  return {
                    header,
                    kind:
                      first instanceof Date
                        ? ("date" as const)
                        : typeof first === "number"
                          ? ("number" as const)
                          : ("text" as const),
                  };
                }),
                rows,
              },
            ],
            format
          )
        );
        await answerDialogs(app, { open: file, save: join(folder, "x.xlsx") });
        await bringIn(page, what);
        await open(page);
        const written = row(page, who);
        for (const words of says) await expect(written).toContainText(words);
        // The import's own, in its message: a written expense has one in its row too.
        await button(
          page.getByRole("status").filter({ hasText: "aktarıldı" }),
          "Geri al"
        ).click();
        // Money that was written is reversed, never removed.
        if (what === "Giderler")
          await expect(row(page, who)).toContainText("Geri alındı");
        else await expect(row(page, who)).toHaveCount(0);
      });
    await app.close();
  });

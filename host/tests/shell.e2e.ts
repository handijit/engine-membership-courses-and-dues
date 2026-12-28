// The parts every program shares, driven in the built host as a user does.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { MEMBERSHIP_CHANNELS } from "@handijitcom/engine-membership-courses-and-dues";
import { expect, test } from "@playwright/test";

import {
  answerDialogs,
  ask,
  button,
  dialog,
  fillDialog,
  heading,
  menu,
  openRow,
  settings,
  tab,
} from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

test("the shared parts work in the built host", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: false });

  await test.step("the company typed at the first start is in Ayarlar and is changed there", async () => {
    await settings(page, "Firma");
    await expect(page.getByRole("textbox", { name: /Firma adı/ })).toHaveValue(
      "Demir Ticaret"
    );
    await page
      .getByRole("textbox", { name: "İl", exact: true })
      .fill("Kocaeli");
    await page.getByRole("button", { name: "Kaydet" }).first().click();
    await expect(page.getByText("Firma bilgileri kaydedildi.")).toBeVisible();
  });

  await test.step("every menu item opens", async () => {
    await menu(page, "Raporlar");
    await expect(
      page.getByRole("heading", { name: "Raporlar" }).first()
    ).toBeVisible();
    await menu(page, "Bugün");
    await expect(
      page.getByRole("heading", { name: "Bugün" }).first()
    ).toBeVisible();
  });
  await app.close();
});

test("all data is erased with a word typed, and the program starts anew", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  await menu(page, "Öğrenciler");
  await expect(page.getByRole("row").nth(1)).toBeVisible();
  await settings(page, "Yedekleme");
  await page.getByRole("button", { name: "Tüm verileri sil" }).click();
  await page.getByRole("button", { name: "Devam et" }).click();
  await page.getByRole("textbox", { name: /SİL yazın/ }).fill("sil");
  await page.getByRole("button", { name: "Hepsini sil" }).click();
  await passFirstStart(page, { company: "Kaya Kurs", isSample: false });
  await menu(page, "Öğrenciler");
  await expect(page.getByText("Aktif kayıt yok.")).toBeVisible();
  await settings(page, "Firma");
  await expect(page.getByRole("textbox", { name: /Firma adı/ })).toHaveValue(
    "Kaya Kurs"
  );
  await app.close();
});

test("the choices of the documents are in Ayarlar and are kept", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: false });
  await settings(page, "Belge seçenekleri");
  const phone = page.getByRole("switch", { name: /telefon/i });
  await expect(phone).toBeChecked();
  // The section of the same page above it has a "Telefon" of its own.
  await page.getByText("Telefon", { exact: true }).last().click();
  await expect(phone).not.toBeChecked();
  await page
    .locator("#hd-settings-documents")
    .getByRole("button", { name: "Kaydet" })
    .click();
  await expect(page.getByText("Kaydedildi.")).toBeVisible();
  await menu(page, "Bugün");
  await settings(page, "Belge seçenekleri");
  await expect(phone).not.toBeChecked();
  await app.close();
});

// The size of the first page of a PDF, in millimetres.
const pageOf = (file: string): readonly [number, number] => {
  const [, width, height] =
    /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/u.exec(
      readFileSync(file, "latin1")
    ) as RegExpExecArray;
  const mm = (points: string | undefined): number =>
    Math.round((Number(points) / 72) * 25.4);
  return [mm(width), mm(height)];
};

test("the receipt goes to the paper chosen in Ayarlar › Cihazlar", async () => {
  const { app, page, folder } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const receipt = async (name: string): Promise<readonly [number, number]> => {
    const file = join(folder, name);
    await answerDialogs(app, { open: file, save: file });
    await menu(page, "Borçlar ve tahsilat");
    await tab(page, /^Tümü/);
    await button(page, "Tahsil et").click();
    await dialog(page)
      .getByRole("combobox", { name: /Kimden/ })
      .click();
    await page.keyboard.type("Şahin");
    await page.getByRole("option", { name: /Şahin/ }).first().click();
    const amount = dialog(page).getByRole("textbox", { name: /Tutar/ });
    await amount.fill("10");
    await button(dialog(page), /Tahsil et/).click();
    await button(page, /Makbuzu yazdır/).click();
    const preview = page.getByTestId("document-preview");
    await preview.getByRole("button", { name: "PDF kaydet" }).click();
    await expect.poll(() => existsSync(file)).toBe(true);
    await preview.getByText("Kapat", { exact: true }).click();
    return pageOf(file);
  };
  expect(await receipt("sayfa.pdf")).toEqual([210, 148]);
  await settings(page, "Cihazlar");
  await page.getByText("80 mm fiş", { exact: true }).click();
  await page
    .locator("#hd-settings-devices")
    .getByRole("button", { name: "Kaydet" })
    .click();
  await expect(page.getByText("Kaydedildi.")).toBeVisible();
  const [width, height] = await receipt("fis.pdf");
  // As wide as the roll and as long as what is written on it.
  expect(width).toBe(80);
  expect(height).toBeGreaterThan(50);
  expect(height).toBeLessThan(140);
  await app.close();
});

// ORTAK section 15: a paper is issued when it is printed or saved, not when it is looked at.
test("a contract looked at follows its record, one saved as a PDF stays", async () => {
  const { app, page, folder } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const pdf = join(folder, "sozlesme.pdf");
  await answerDialogs(app, { open: pdf, save: pdf });
  const preview = page.getByTestId("document-preview");
  const rename = async (from: string, to: string): Promise<void> => {
    await menu(page, "Öğrenciler");
    await openRow(page, new RegExp(from));
    await heading(page, new RegExp(from));
    await button(page, "Düzenle").click();
    await fillDialog(page, { Ad: to }, "Kaydet");
  };
  const look = async (who: string): Promise<void> => {
    await menu(page, "Kayıtlar");
    await openRow(page, new RegExp(who));
    await heading(page, new RegExp(who));
    await button(page, "Sözleşmeyi yazdır").click();
    await expect(preview).toBeVisible();
  };
  const says = (who: string) =>
    expect(preview.frameLocator("iframe").getByText(who).first()).toBeVisible();
  const close = () => preview.getByText("Kapat", { exact: true }).click();

  await menu(page, "Bugün");
  await button(page, "Yeni kayıt").click();
  await page.getByRole("textbox", { name: /^Ad/ }).first().fill("Ece Günes");
  await page.getByRole("combobox", { name: /Grup/ }).first().click();
  await page.keyboard.type("Pazar");
  await page.getByRole("option", { name: /Pazar/ }).first().click();
  await button(page, "Kaydet").click();
  await heading(page, /Ece Günes/);
  await look("Ece Günes");
  await says("Ece Günes");
  await close();
  await rename("Ece Günes", "Ece Güneş");
  await look("Ece Güneş");
  await says("Ece Güneş");
  await preview.getByRole("button", { name: "PDF kaydet" }).click();
  await expect.poll(() => existsSync(pdf)).toBe(true);
  await close();
  await rename("Ece Güneş", "Ece Demir");
  await look("Ece Demir");
  await says("Ece Güneş");
  await app.close();
});

// A card reader types wherever the focus is: at the door that is always the card's field.
test("the door's field waits for the card whatever is pressed", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const field = page.getByRole("textbox", { name: "Kart, ad ya da telefon" });
  const read = async (code: string): Promise<void> => {
    await page.keyboard.type(code);
    await page.keyboard.press("Enter");
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
  };

  await test.step("when the screen opens, and when its menu item is pressed again", async () => {
    await menu(page, "Giriş");
    await expect(field).toBeFocused();
    await menu(page, "Giriş");
    await expect(field).toBeFocused();
  });

  await test.step("after a card, and after a press on the page", async () => {
    await read("999999");
    await expect(page.getByTestId("gate-desk")).toContainText("Geçemez");
    await page.getByRole("heading", { name: "Kartı okutun" }).click();
    await expect(field).toBeFocused();
  });

  await test.step("after a window over it closes", async () => {
    await read("100235");
    await page.getByRole("button", { name: "Yine de geçir" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(field).toBeFocused();
  });

  await test.step("when another tab of the page is left", async () => {
    await tab(page, /^Bugünkü girişler/);
    await tab(page, /^Giriş ekranı/);
    await expect(field).toBeFocused();
  });

  await test.step("the keyboard still walks away from it", async () => {
    await page.keyboard.press("Tab");
    await expect(field).not.toBeFocused();
  });
  await app.close();
});

// A day's work is in a backup however the program is closed.
test("closing the program takes a backup", async () => {
  const { app, page, folder } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: false });
  const backups = (): string[] =>
    readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((name) =>
      /backups[\\/][^\\/]+\.zip$/.test(name)
    );
  const before = backups().length;
  await app.close();
  expect(backups().length).toBeGreaterThan(before);
});

// ORTAK section 11: without a valid license every write is greyed and says why; reading, printing,
// exports and backups stay open. The engine adds its own writes here: a write without `isWrite`
// on a page's action, or a dialog that is not `WriteFormDialog`, stays open and fails.
test("the program is read-only while its license is not valid", async () => {
  const { app, page } = await launchReadOnlyHost("Demir Ticaret");
  await settings(page, "Firma");
  const save = page.getByRole("button", { name: "Kaydet" }).first();
  await expect(save).toBeDisabled();
  await save.locator('xpath=ancestor::*[@tabindex="0"][1]').focus();
  await expect(page.getByRole("tooltip")).toBeVisible();
  await settings(page, "Yedekleme");
  await expect(
    page.getByRole("button", { name: "Şimdi yedek al" })
  ).toBeEnabled();
  // By its words: a greyed button may draw its reason beside them, which joins its name.
  const greyed = (name: string) =>
    expect(
      page.getByRole("button").filter({ hasText: name }).first()
    ).toBeDisabled();
  const greyedUnderMore = async (...names: readonly string[]) => {
    await page.getByRole("button", { name: "Diğer işlemler" }).click();
    for (const name of names)
      await expect(
        page.getByRole("menuitem").filter({ hasText: name })
      ).toBeDisabled();
    await page.keyboard.press("Escape");
  };
  // Whatever the page asks, the program itself writes nothing.
  for (const channel of MEMBERSHIP_CHANNELS.writes)
    expect(await ask(page, channel, [{}]), channel).toMatchObject([
      { ok: false, code: "READ_ONLY" },
    ]);
  await menu(page, "Bugün");
  await greyed("Yeni kayıt");
  await greyed("Yapıldı");
  await menu(page, "Öğrenciler");
  await greyed("Yeni öğrenci");
  await openRow(page, /Ada Şahin/);
  await heading(page, "Ada Şahin");
  await greyedUnderMore(
    "Yakın ekle",
    "Hatırlatma ekle",
    "Aynı kişiyi birleştir",
    "Öğrenciyi sil"
  );
  await tab(page, /^Gruplar/);
  await greyed("Değiştir");
  await greyed("Çıkar");
  await tab(page, /^Belgeler/);
  await greyed("Ekle");
  await menu(page, "Yerler");
  await greyed("Yeni yer");
  await openRow(page, /Orhan Çelik/);
  await greyed("Kiracı ekle");
  await greyedUnderMore("Düzenle", "Malik değiştir", "Yeri sil");
  await menu(page, "Gruplar");
  await greyed("Yeni grup");
  await openRow(page, /Cumartesi sabah/);
  await greyed("Öğrenci ekle");
  await greyedUnderMore("Düzenle", "Grubu sil");
  for (const [item, list, add] of [
    ["Öğrenciler", "Belge türleri", "Yeni belge türü"],
    ["Kayıtlar", "Sürüyor", "Yeni kayıt"],
    ["Kayıtlar", "Bitmek üzere", "Yenile"],
    ["Adaylar", "Yeni", "Görüşüldü"],
    ["Adaylar", "Bekleme listesi", "Yer teklif et"],
    ["Gruplar", "Dönemler", "Yeni dönem"],
    ["Borçlar ve tahsilat", "Gecikmiş", "Tahsil et"],
    ["Borçlar ve tahsilat", "Kurallar", "Yeni gecikme kuralı"],
    ["Kasa ve giderler", "Giderler", "Gider ekle"],
    ["Kasa ve giderler", "Teminatlar", "İade et"],
    ["Kasa ve giderler", "Kasa ve bankalar", "Kasa ya da banka ekle"],
    ["Hizmetler", "İndirimler", "Yeni indirim"],
    ["Hizmetler", "Ücret kalemleri", "Yeni ücret kalemi"],
    ["Eğitmenler", "Çalışan", "Yeni eğitmen"],
    ["Eğitmenler", "Branşlar", "Yeni branş"],
  ] as const) {
    await menu(page, item);
    await tab(page, new RegExp(`^${list}`));
    await greyed(add);
  }
  await menu(page, "Ders programı");
  await greyed("Seri oluştur");
  await menu(page, "Yoklama");
  await openRow(page, /Cumartesi sabah/);
  // A lesson yet to start has no "Yoklamayı kapat"; its marks are there at every hour.
  await expect(
    page
      .getByRole("row", { name: /Ada Şahin/ })
      .getByRole("radio")
      .first()
  ).toBeDisabled();
  await menu(page, "Giriş");
  await expect(
    page.getByRole("textbox", { name: "Kart, ad ya da telefon" })
  ).toBeDisabled();
  // Reading and printing stay open.
  await menu(page, "Borçlar ve tahsilat");
  await tab(page, /^Aileler/);
  await greyed("Yeni aile");
  await openRow(page, /Şahin Ailesi/);
  await expect(
    page.getByRole("button", { name: /yazdır/i }).first()
  ).toBeEnabled();
  await app.close();
});

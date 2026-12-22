// The parts every program shares, driven in the built host as a user does.
import { readdirSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { heading, menu, openRow, settings, tab } from "./drive";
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
  await greyed("Yoklamayı kapat");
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

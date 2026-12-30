// The engine's own work, driven in the built host as a user does: a family, a flat's tenant, a
// period with its groups, a list from Excel and back, papers that come back from a backup.
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  answerDialogs,
  closeTabs,
  ask,
  button,
  dialog,
  fillDialog,
  heading,
  menu,
  more,
  openRow,
  pick,
  row,
  settings,
  tab,
  toggle,
  seen,
} from "./drive";
import type { Rows } from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** Counts the clicks of a task as the page gets them (ux section 7 gives each its most). */
const countClicks = async (page: Page) => {
  await page.evaluate(() => {
    document.addEventListener(
      "click",
      (event) => {
        // The click a label sends on to its control is not another one.
        if (event.isTrusted && event.detail > 0)
          document.body.dataset["clicks"] = String(
            Number(document.body.dataset["clicks"] ?? 0) + 1
          );
      },
      true
    );
  });
  return {
    start: () =>
      page.evaluate(() => {
        document.body.dataset["clicks"] = "0";
      }),
    count: () => page.evaluate(() => Number(document.body.dataset["clicks"])),
  };
};

test("a course: a family, a period and its groups, two cards made one", async () => {
  test.setTimeout(180_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Bilgi Kurs", isSample: false });

  await test.step("a student and the parent are written and bound", async () => {
    await menu(page, "Öğrenciler");
    await button(page, "Yeni öğrenci").click();
    await toggle(page, "Öğrenci");
    await toggle(page, "Veli");
    await fillDialog(
      page,
      { Ad: "Fatma Kaya", Telefon: "0542 318 90 12" },
      "Kaydet"
    );
    await heading(page, "Fatma Kaya");
    await menu(page, "Öğrenciler");
    await button(page, "Yeni öğrenci").click();
    await fillDialog(page, { Ad: "Ada Kaya" }, "Kaydet");
    await heading(page, "Ada Kaya");
    await button(page, "Yakın ekle").click();
    await pick(page, /Kişi/, "Fatma");
    await button(dialog(page), "Ekle").click();
    await expect(row(page, /Fatma Kaya/)).toContainText("Veli · önce aranır");
  });

  await test.step("the family's account holds the old debt", async () => {
    await menu(page, "Borçlar ve tahsilat");
    await tab(page, /^Aileler/);
    await button(page, "Yeni aile").click();
    await dialog(page).getByLabel("Ad", { exact: false }).first().fill("Kaya");
    await pick(page, /Ödeyen/, "Fatma");
    await dialog(page)
      .getByRole("combobox", { name: /Öğrenciler/ })
      .click();
    await page.keyboard.type("Ada");
    await page.getByRole("option", { name: /Ada Kaya/ }).click();
    await button(dialog(page), "Kaydet").click();
    await heading(page, "Kaya");
    await more(page, "Önceki borcunu yaz");
    await fillDialog(page, { Tutar: "750" }, "Kaydet");
    await expect(seen(page, "750,00 TL")).toBeVisible();
    await more(page, "Fatura bilgileri");
    await toggle(page, "e-Fatura mükellefi");
    await fillDialog(page, { "Vergi dairesi": "Kadıköy" }, "Kaydet");
    await more(page, "Fatura bilgileri");
    await expect(
      dialog(page).getByRole("switch", { name: "e-Fatura mükellefi" })
    ).toBeChecked();
    await expect(dialog(page).getByLabel("Vergi dairesi")).toHaveValue(
      "Kadıköy"
    );
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Written for nobody of the family, it is the payer's: no student owes it.
    await menu(page, "Borçlar ve tahsilat");
    await tab(page, /^Tümü/);
    await expect(row(page, /Fatma Kaya/)).toContainText("750,00 TL");
  });

  await test.step("a period and two groups; the student changes group", async () => {
    await menu(page, "Gruplar");
    await tab(page, /^Dönemler/);
    await button(page, "Yeni dönem").click();
    await fillDialog(
      page,
      { Ad: "Güz", Başlangıç: "2026-09-01", Bitiş: "2027-06-30" },
      "Kaydet"
    );
    await expect(row(page, /Güz/)).toBeVisible();
    for (const name of ["Sabah", "Akşam"]) {
      await menu(page, "Gruplar");
      // The page is as it was left: at its periods.
      await tab(page, /^Açık/);
      await button(page, "Yeni grup").click();
      await fillDialog(page, { Ad: name, Kontenjan: "1" }, "Kaydet");
      await heading(page, name);
    }
    await menu(page, "Öğrenciler");
    await openRow(page, /Ada Kaya/);
    await button(page, "Grup seç").click();
    await pick(page, /Grup/, "Sabah");
    await button(dialog(page), "Ekle").click();
    await tab(page, /^Gruplar/);
    await expect(row(page, /Sabah/)).toContainText("Sürüyor");
    await button(row(page, /Sabah/), "Değiştir").click();
    await pick(page, /Grup/, "Akşam");
    await button(dialog(page), "Değiştir").click();
    await expect(row(page, /Akşam/)).toContainText("Sürüyor");
    await menu(page, "Gruplar");
    await expect(row(page, /Akşam/)).toContainText("1 / 1");
  });

  await test.step("a full group warns, and takes one more when the user is sure", async () => {
    await openRow(page, /Akşam/);
    await button(page, "Öğrenci ekle").click();
    await pick(page, /Öğrenci/, "Fatma");
    await button(dialog(page), "Ekle").click();
    await expect(dialog(page).getByText(/yer yok/)).toBeVisible();
    await dialog(page).getByLabel("Yine de ekle").check();
    await button(dialog(page), "Ekle").click();
    await expect(row(page, /Fatma Kaya/)).toBeVisible();
  });

  await test.step("two cards of one person become one", async () => {
    await menu(page, "Öğrenciler");
    await button(page, "Yeni öğrenci").click();
    await fillDialog(page, { Ad: "Ada Kaya" }, "Kaydet");
    await heading(page, "Ada Kaya");
    await more(page, "Aynı kişiyi birleştir");
    // The only likely card comes chosen.
    await expect(
      dialog(page).getByRole("combobox", { name: /Birleştirilecek kayıt/ })
    ).toHaveValue("Ada Kaya");
    await button(dialog(page), "Birleştir").click();
    await expect(page.getByText("İki kayıt birleştirildi.")).toBeVisible();
    await expect(row(page, /Fatma Kaya/)).toBeVisible();
    await menu(page, "Öğrenciler");
    await expect(seen(page, /^2 kayıt$/)).toBeVisible();
  });

  await test.step("and are two again when the merge is taken back", async () => {
    await openRow(page, /Ada Kaya/);
    await more(page, "Birleştirmeyi geri al");
    await button(dialog(page), "Birleştirmeyi geri al").click();
    await expect(page.getByText(/Birleştirme geri alındı/)).toBeVisible();
    // Offered only while a card that went can come back.
    await button(page, "Diğer işlemler").click();
    await expect(
      page.getByRole("menuitem", { name: "Aynı kişiyi birleştir" })
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "Birleştirmeyi geri al" })
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await menu(page, "Öğrenciler");
    await expect(seen(page, /^3 kayıt$/)).toBeVisible();
  });
  await app.close();
});

test("a building: the kind chosen at the first start, a flat, its tenants", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, {
    company: "Çınar Sitesi",
    isSample: false,
    kind: "Site yönetimi",
  });

  await test.step("the words and the menu are the building's", async () => {
    await expect(
      page.getByRole("link", { name: "Daireler", exact: true }).first()
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Gruplar" })).toHaveCount(0);
  });

  await test.step("a flat, its owner and a tenant who leaves for another", async () => {
    for (const [name, role] of [
      ["Orhan Çelik", "Malik"],
      ["Tolga Er", "Kiracı"],
      ["Derya Us", "Kiracı"],
    ] as const) {
      await menu(page, "Sakinler");
      await button(page, "Yeni sakin").click();
      await toggle(page, "Öğrenci");
      await toggle(page, role);
      await fillDialog(page, { Ad: name }, "Kaydet");
      await heading(page, name);
    }
    await menu(page, "Daireler");
    await button(page, "Yeni daire").click();
    await dialog(page).getByLabel("Tür").first().click();
    await page.getByRole("option", { name: "Daire", exact: true }).click();
    await fillDialog(page, { Ad: "12", "Arsa payı": "40" }, "Kaydet");
    await heading(page, "12");
    await button(page, "Malik ekle").click();
    await pick(page, /Yeni malik/, "Orhan");
    await fillDialog(page, { Başlangıç: "2025-01-01" }, "Kaydet");
    await button(page, "Kiracı ekle").click();
    await pick(page, /Yeni kiracı/, "Tolga");
    await fillDialog(page, { Başlangıç: "2026-01-01" }, "Kaydet");
    await button(page, "Kiracı değiştir").click();
    await pick(page, /Yeni kiracı/, "Derya");
    await fillDialog(page, { Başlangıç: "2026-06-01" }, "Kaydet");
    await tab(page, /^Sakinler/);
    await expect(row(page, /Derya Us/)).toContainText("Sürüyor");
    await expect(row(page, /Tolga Er/)).toContainText("31.05.2026");
    await menu(page, "Daireler");
    await tab(page, /^Kiracılı/);
    await expect(row(page, /Orhan Çelik/)).toContainText("Derya Us");
  });

  await test.step("the change is taken back from its message", async () => {
    await openRow(page, /Orhan Çelik/);
    await tab(page, /^Sakinler/);
    await button(page, "Kiracı değiştir").click();
    await pick(page, /Yeni kiracı/, "Tolga");
    await fillDialog(page, { Başlangıç: "2026-12-01" }, "Kaydet");
    await expect(row(page, /Tolga Er/)).toContainText("Sürüyor");
    await button(page, "Geri al").click();
    await expect(seen(page, /^Geri alındı/)).toBeVisible();
    await expect(row(page, /Derya Us/)).toContainText("Sürüyor");
    await expect(row(page, /Tolga Er/)).toContainText("31.05.2026");
    // From another screen too: what is open there reads again.
    await button(page, "Kiracı değiştir").click();
    await pick(page, /Yeni kiracı/, "Tolga");
    await fillDialog(page, { Başlangıç: "2026-12-01" }, "Kaydet");
    await expect(row(page, /Tolga Er/)).toContainText("Sürüyor");
    await menu(page, "Daireler");
    await tab(page, /^Kiracılı/);
    await expect(row(page, /Orhan Çelik/)).toContainText("Tolga Er");
    await button(page, "Geri al").click();
    await expect(row(page, /Orhan Çelik/)).toContainText("Derya Us");
  });
  await app.close();
});

test("a list from a file is written, and taken back in one step", async () => {
  test.setTimeout(120_000);
  const { app, page, folder } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Bilgi Kurs", isSample: false });
  const file = join(folder, "liste.csv");
  writeFileSync(
    file,
    "\uFEFFAd Soyad;Cep;Doğum Tarihi;Borç\nEce Ak;0532 111 22 33;12.04.2015;500\nEfe Ak;0533 111 22 33;01.02.2014;0\n"
  );
  await answerDialogs(app, { open: file, save: join(folder, "x.xlsx") });
  await settings(page, "İçe ve dışa aktarma");
  await button(page, "İçe aktarmayı başlat").click();
  await button(page, "Dosya seç").click();
  for (let step = 0; step < 4; step += 1) {
    const commit = page.getByRole("button", { name: /^İçe aktar$/ });
    const go = page.getByRole("button", { name: /^(İleri|Denetle)$/ });
    await expect(commit.or(go).first()).toBeEnabled();
    if (await commit.isVisible()) {
      await commit.click();
      break;
    }
    await go.first().click();
  }
  await expect(seen(page, /aktarıldı/)).toBeVisible();
  await menu(page, "Öğrenciler");
  await expect(row(page, /Ece Ak/)).toContainText("500,00 TL borçlu");
  await button(page, "Geri al").click();
  await expect(row(page, /Ece Ak/)).toHaveCount(0);
  await app.close();
});

test("a person's papers, kept with the program's backup", async () => {
  test.setTimeout(120_000);
  const files = mkdtempSync(join(tmpdir(), "belge-"));
  const paper = join(files, "saglik.txt");
  writeFileSync(paper, "Sağlık raporu");
  const { app, page, folder } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Bilgi Kurs", isSample: false });
  await answerDialogs(app, { open: paper, save: join(folder, "x.zip") });
  await menu(page, "Öğrenciler");
  await button(page, "Yeni öğrenci").click();
  await fillDialog(
    page,
    { Ad: "Ada Kaya", Telefon: "0532 111 22 33" },
    "Kaydet"
  );
  await tab(page, /^Belgeler/);
  await button(page, "Dosya ekle").click();
  await expect(seen(page, /saglik/)).toBeVisible();

  await test.step("a paper that ends soon asks for a message to its owner", async () => {
    await button(page, "“saglik” için işlemler").click();
    await page.getByRole("menuitem", { name: "Düzenle", exact: true }).click();
    await dialog(page)
      .getByLabel("Son geçerlilik tarihi")
      .fill(
        new Date(Date.now() + 5 * 86_400_000).toLocaleDateString("sv-SE", {
          timeZone: "Europe/Istanbul",
        })
      );
    await button(dialog(page), "Kaydet").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await more(page, "Mesaj yaz");
    await expect(dialog(page).getByRole("textbox").first()).toHaveValue(
      /saglik/
    );
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  await test.step("its number and first day are written, and read again", async () => {
    const edit = async (): Promise<void> => {
      await button(page, "“saglik” için işlemler").click();
      await page
        .getByRole("menuitem", { name: "Düzenle", exact: true })
        .click();
    };
    const issued = () => dialog(page).getByLabel("Veriliş tarihi");
    await edit();
    await dialog(page).getByLabel("Belge no").fill("SR-2026/14");
    await issued().fill("2026-12-01");
    await button(dialog(page), "Kaydet").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await edit();
    await expect(dialog(page).getByLabel("Belge no")).toHaveValue("SR-2026/14");
    await expect(issued()).toHaveValue(/2026-12-01|01\.12\.2026/);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  await test.step("the backup brings it back after it was deleted", async () => {
    await settings(page, "Yedekleme");
    await button(page, "Şimdi yedek al").click();
    await expect(seen(page, /Yedek alındı/)).toBeVisible();
    await menu(page, "Öğrenciler");
    await openRow(page, /Ada Kaya/);
    await more(page, "Öğrenciyi sil");
    await button(dialog(page), "Sil").click();
    await expect(row(page, /Ada Kaya/)).toHaveCount(0);
    await settings(page, "Yedekleme");
    await button(page, "Geri yükle").click();
    await button(dialog(page), /geri yükle/i).click();
    await expect(seen(page, /geri yüklendi/)).toBeVisible({
      timeout: 30_000,
    });
    await menu(page, "Öğrenciler");
    await openRow(page, /Ada Kaya/);
    await tab(page, /^Belgeler/);
    await expect(seen(page, /saglik/)).toBeVisible();
  });
  await app.close();
});

test("a day of a course: enrol, mark, collect, close the day", async () => {
  test.setTimeout(240_000);
  const { app, page, folder } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, { company: "Bilgi Kurs", isSample: true });
  const clicks = await countClicks(page);

  await test.step("K1: a new student is enrolled in a group within five clicks", async () => {
    await menu(page, "Bugün");
    await clicks.start();
    await button(page, "Yeni kayıt").click();
    const field = (name: RegExp) => page.getByRole("textbox", { name }).first();
    await field(/^Ad/).fill("Ece Güneş");
    await field(/^Telefon/).fill("0532 640 70 80");
    await page.getByRole("combobox", { name: /Grup/ }).first().click();
    await page.keyboard.type("Pazar");
    await page.getByRole("option", { name: /Pazar/ }).first().click();
    await button(page, "Kaydet").click();
    await heading(page, /Ece Güneş/);
    expect(await clicks.count()).toBeLessThanOrEqual(5);
  });

  await test.step("the registered person is used, not written twice", async () => {
    await menu(page, "Öğrenciler");
    await tab(page, /^Tümü/);
    const people = seen(page, /^\d+ kayıt$/);
    // The count of the tab before stands until this one is read.
    await expect(people).toHaveText(/^1[1-9] kayıt$/);
    const before = await people.textContent();
    await menu(page, "Kayıtlar");
    await button(page, "Yeni kayıt").click();
    await page.getByRole("textbox", { name: /^Ad/ }).first().fill("Ece Güneş");
    await page
      .getByRole("textbox", { name: /^Telefon/ })
      .first()
      .fill("0532 640 70 80");
    await button(page, /kullan/i).click();
    await expect(page.getByText("Kayıtlı olabilir")).toHaveCount(0);
    await menu(page, "Öğrenciler");
    const leave = page.getByRole("button", { name: "Sil ve çık" });
    if (await leave.first().isVisible()) await leave.first().click();
    await tab(page, /^Tümü/);
    await expect(people).toHaveText(before ?? "");
  });

  // The sample's lesson is at five; one of the day's first hour has begun whenever this runs.
  const [groups] = await ask<Rows>(page, "program.group:list", [
    { search: "Cumartesi sabah", limit: 1 },
  ]);
  const today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Europe/Istanbul",
  });
  await ask(page, "schedule.session.save", [
    {
      group: groups?.rows[0]?.["id"],
      startsAt: `${today}T00:00`,
      duration: 30,
      reason: "Ek ders",
    },
  ]);

  await test.step("K2: the last lesson is marked and closed within three clicks", async () => {
    await clicks.start();
    await menu(page, "Yoklama");
    await openRow(page, /Cumartesi sabah/);
    await button(page, "Yoklamayı kapat").click();
    await expect(seen(page, "Yoklama kapandı")).toBeVisible();
    expect(await clicks.count()).toBeLessThanOrEqual(3);
  });

  await test.step("K3: a debt is collected within five clicks", async () => {
    await clicks.start();
    await menu(page, "Borçlar ve tahsilat");
    await tab(page, /^Gecikmiş/);
    await button(row(page, /Şahin Ailesi/), "Tahsil et").click();
    await button(dialog(page), /Tahsil et/).click();
    await expect(seen(page, /tahsil edildi/)).toBeVisible();
    expect(await clicks.count()).toBeLessThanOrEqual(5);
  });

  await test.step("K4: one who asked is called, tries a lesson, within six clicks", async () => {
    await clicks.start();
    await menu(page, "Adaylar");
    const lead = () => row(page, /Burak Yıldız/);
    await button(lead(), "Deneme dersi ver").click();
    await dialog(page).getByRole("combobox", { name: "Ders" }).click();
    await page.getByRole("option").first().click();
    await button(dialog(page), "Yerini ayır").click();
    await expect(seen(page, /yer ayrıldı/)).toBeVisible();
    expect(await clicks.count()).toBeLessThanOrEqual(6);
  });

  await test.step("O1: an account's statement is printed within three clicks", async () => {
    // From the list as it opens, not at the overdue ones it was left at.
    await closeTabs(page);
    await clicks.start();
    await menu(page, "Borçlar ve tahsilat");
    await openRow(page, /Selin Arslan/);
    await button(page, "Hesap dökümünü yazdır").click();
    await expect(
      dialog(page)
        .getByText(/Hesap dökümü/i)
        .first()
    ).toBeVisible();
    expect(await clicks.count()).toBeLessThanOrEqual(3);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  await test.step("O2: a due is invoiced and its XML saved within five clicks", async () => {
    await answerDialogs(app, { open: "", save: join(folder, "fatura.xml") });
    // An e-invoice names who issues it: the company's tax number and address are written once.
    await settings(page, "Firma");
    for (const [name, value] of [
      ["Vergi no", "1234567890"],
      ["Vergi dairesi", "Kadıköy"],
      ["Adres", "Moda Cad. No: 1"],
      ["İlçe", "Kadıköy"],
      ["İl", "İstanbul"],
    ] as const)
      await page
        .getByRole("textbox", { name: new RegExp(`^${name}( |$|\\*)`) })
        .first()
        .fill(value);
    await button(page, "Kaydet").click();
    await expect(page.getByText("Firma bilgileri kaydedildi.")).toBeVisible();
    await closeTabs(page);
    await clicks.start();
    await menu(page, "Borçlar ve tahsilat");
    await openRow(page, /Selin Arslan/);
    await button(page, "Fatura kes").click();
    await button(dialog(page), "Faturayı kes").click();
    await expect(seen(page, /numaralı fatura kesildi/)).toBeVisible();
    await button(page, /XML/).click();
    await expect.poll(() => existsSync(join(folder, "fatura.xml"))).toBe(true);
    expect(await clicks.count()).toBeLessThanOrEqual(5);
  });

  await test.step("a stay is stopped, then left; the law's sum is seen before", async () => {
    await menu(page, "Kayıtlar");
    await openRow(page, /Ada Şahin/);
    await more(page, "İptal ve iade");
    await expect(dialog(page).getByText(/md\. 56/)).toBeVisible();
    await expect(dialog(page).getByText(/%10/).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  await test.step("the rules of a page are kept under it", async () => {
    await menu(page, "Yoklama");
    await tab(page, /^Kurallar/);
    await page.getByRole("textbox", { name: /Kaç kez gelmeyen/ }).fill("5");
    await button(page, "Kaydet").click();
    await expect(page.getByText("Kaydedildi.", { exact: true })).toBeVisible();
    await menu(page, "Bugün");
    await menu(page, "Yoklama");
    await tab(page, /^Kurallar/);
    await expect(
      page.getByRole("textbox", { name: /Kaç kez gelmeyen/ })
    ).toHaveValue("5");
  });

  await test.step("an expense and the end of the day", async () => {
    await menu(page, "Kasa ve giderler");
    await more(page, "Gün sonu");
    await page.getByRole("textbox", { name: /^Sayılan tutar/ }).fill("7500");
    await page
      .getByRole("textbox", { name: /^Fark nedeni/ })
      .fill("Bozuk para");
    await button(page, "Kasayı kapat").click();
    // A thousand lira or more is asked about first.
    await button(dialog(page), "Evet, yine de").click();
    await expect(seen(page, "Kasa kapandı.")).toBeVisible();
  });
  await app.close();
});

test("a month of a building: dues, payments, late ones, the bank", async () => {
  test.setTimeout(240_000);
  const { app, page, folder } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, {
    company: "Çınar Sitesi",
    isSample: true,
    kind: "Site yönetimi",
  });
  const clicks = await countClicks(page);
  const dues = "Borçlar ve tahsilat";

  await test.step("Y1: a month's dues are written to every flat within four clicks", async () => {
    await clicks.start();
    await menu(page, dues);
    await button(page, "Toplu aidat").click();
    await button(page, /aidatı yaz$/).click();
    await expect(seen(page, /kişiye .* aidatı yazıldı/)).toBeVisible();
    expect(await clicks.count()).toBeLessThanOrEqual(4);
  });

  await test.step("Y4: late compensation is written, the notices printed, within five clicks", async () => {
    await clicks.start();
    await menu(page, dues);
    await more(page, "Gecikme bedeli uygula");
    await button(page, /borca uygula$/).click();
    await button(page, "İhtarları yazdır").click();
    await expect(dialog(page).getByText("AİDAT İHTARI").first()).toBeVisible();
    expect(await clicks.count()).toBeLessThanOrEqual(5);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  await test.step("Y2: a flat pays and its receipt is printed within four clicks", async () => {
    await clicks.start();
    await menu(page, dues);
    await button(row(page, /Tolga Er/), "Tahsil et").click();
    await button(dialog(page), /Tahsil et/).click();
    await button(page, /Makbuz/).click();
    await expect(
      dialog(page)
        .getByText(/makbuz/i)
        .first()
    ).toBeVisible();
    expect(await clicks.count()).toBeLessThanOrEqual(4);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  const statement = async (name: string, line: string): Promise<void> => {
    const file = join(folder, name);
    writeFileSync(file, `\uFEFFTarih;Açıklama;Tutar\n${line}\n`);
    await answerDialogs(app, { open: file, save: join(folder, "x.xlsx") });
    await menu(page, dues);
    await more(page, "Banka ekstresi");
    await button(page, "Ekstre yükle").click();
  };
  const today = new Date().toLocaleDateString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Istanbul",
  });
  await test.step("the bank's first file asks its columns once", async () => {
    await statement("bir.csv", `${today};Kira iadesi;50,00`);
    await button(page, "Satırları al").click();
    await expect(seen(page, "1 satır alındı.")).toBeVisible();
    await expect(row(page, /Kira iadesi/)).toContainText("Bekliyor");
  });
  await test.step("Y6: the next file is taken in and its payments confirmed within five clicks", async () => {
    await clicks.start();
    await statement("iki.csv", `${today};EFT ORHAN ÇELİK aidat;1200,00`);
    await button(dialog(page), "Tahsilatları yaz").click();
    await expect(seen(page, "1 tahsilat yazıldı.")).toBeVisible();
    expect(await clicks.count()).toBeLessThanOrEqual(5);
  });
  await app.close();
});

test("a month's dues are taken back by the message and by the month's row, but for what was paid", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, {
    company: "Çınar Sitesi",
    isSample: true,
    kind: "Site yönetimi",
  });
  const dues = "Borçlar ve tahsilat";
  const debtOf = (name: RegExp) => row(page, name).textContent();
  // The flat's own account: its owner has one of their own as well.
  const flat = /A Blok \/ 1 · Orhan Çelik/;
  await menu(page, dues);
  await tab(page, /^Tümü/);
  const before = await debtOf(flat);
  await button(page, "Toplu aidat").click();
  await button(page, /aidatı yaz$/).click();
  await expect(seen(page, /kişiye .* aidatı yazıldı/)).toBeVisible();
  await tab(page, /^Tümü/);
  await expect(row(page, flat)).not.toHaveText(before ?? "");
  // Taken back by its message at once: the debt is as it was. Then written again.
  await button(page, "Geri al").click();
  await expect(seen(page, "Geri alındı.")).toBeVisible();
  await tab(page, /^Tümü/);
  await expect(row(page, flat)).toHaveText(before ?? "");
  await button(page, "Toplu aidat").click();
  await button(page, /aidatı yaz$/).click();
  await tab(page, /^Tümü/);
  await expect(row(page, flat)).not.toHaveText(before ?? "");
  // One flat pays ahead, the new month with it: that line stays.
  await button(row(page, /A Blok \/ 2 · Tolga Er/), "Tahsil et").click();
  await dialog(page).getByRole("textbox", { name: /Tutar/ }).fill("20000");
  // More than the debt is taken once it is said to stay for the next.
  await dialog(page)
    .getByRole("checkbox", { name: /sonraki borcuna kalsın/ })
    .press("Space");
  await button(dialog(page), /Tahsil et/).click();
  await expect(dialog(page)).toHaveCount(0);
  await button(page, "Toplu aidat").click();
  await button(
    page.getByRole("table").getByRole("row").nth(1),
    "Geri al"
  ).click();
  await dialog(page).getByLabel("Neden", { exact: false }).fill("Yanlış ay");
  await button(dialog(page), "Geri al").click();
  await expect(seen(page, /aidat geri alındı/)).toBeVisible();
  await expect(seen(page, /satır yerinde kaldı/)).toBeVisible();
  await menu(page, dues);
  await tab(page, /^Tümü/);
  await expect(row(page, flat)).toHaveText(before ?? "");
  await app.close();
});

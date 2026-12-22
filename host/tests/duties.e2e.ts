// The main tasks of a club, a care centre and a building (ux section 6), driven in the built host
// as a user does; each within the clicks the document gives it.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  answerDialogs,
  button,
  clickCounter,
  dialog,
  fillDialog,
  heading,
  menu,
  more,
  openRow,
  row,
  tab,
} from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** Types into a search box that has the focus of a click or of Tab, and takes the first answer. */
const choose = async (
  page: Page,
  field: RegExp,
  words: string
): Promise<void> => {
  const box = page.getByRole("combobox", { name: field }).last();
  await box.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type(words);
  await expect(
    page.getByRole("option", { name: new RegExp(words) }).first()
  ).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(box).toContainText(words);
};
const today = new Date().toLocaleDateString("sv-SE", {
  timeZone: "Europe/Istanbul",
});
const closeDialog = async (page: Page): Promise<void> => {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
};

test("a club and a care centre: members, the door, a match, the day's flow", async () => {
  test.setTimeout(300_000);
  const { app, page, folder } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Moda Spor", isSample: true });
  const task = await clickCounter(page);

  await task("S1", 7, "a membership is sold and its card printed", async () => {
    await menu(page, "Bugün");
    await task.restart();
    await button(page, "Yeni kayıt").click();
    await page.getByRole("textbox", { name: /^Ad/ }).first().fill("Efe Us");
    await button(page, "İleri").click();
    await choose(page, /Hizmet/, "Konuşma");
    await button(page, "İleri").click();
    await button(page, "İleri").click();
    await page.getByLabel("Kaydedince kartını bas").click();
    await button(page, "Kaydet").click();
    await expect(dialog(page).getByText("Efe Us").first()).toBeVisible();
  });
  await closeDialog(page);

  await task(
    "S2",
    1,
    "a card is read at the door, and refused with its reason",
    async () => {
      await menu(page, "Giriş");
      await page.keyboard.type("100235");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("status").getByText("Geçemez")).toBeVisible();
      await page.keyboard.type("104");
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("status").getByText(/Geçebilir|Çıkış yapıldı/)
      ).toBeVisible();
    }
  );

  await test.step("two cards read at once are both answered, wherever the focus is", async () => {
    const all = page.getByRole("tab", { name: /^Tümü/ });
    const count = async (): Promise<number> =>
      Number(/\d+/.exec(await all.innerText())?.[0]);
    const before = await count();
    // The press leaves the focus on the menu's link.
    await menu(page, "Giriş");
    for (const card of ["777001", "777002"]) {
      await page.keyboard.type(card);
      await page.keyboard.press("Enter");
    }
    await expect.poll(count).toBe(before + 2);
  });

  await task("S3", 4, "a membership is stopped for fifteen days", async () => {
    await menu(page, "Kayıtlar");
    await openRow(page, /Ada Şahin/);
    await more(page, "Dondur");
    await dialog(page).getByLabel("Neden", { exact: false }).fill("Tatil");
    await page.keyboard.press("Enter");
    await expect(page.getByText(/dondurul/i).first()).toBeVisible();
  });

  await test.step("a match is written", async () => {
    await menu(page, "Maçlar");
    await button(page, "Yeni maç").click();
    await choose(page, /Grup|Takım/, "Etüt");
    await fillDialog(
      page,
      { Rakip: "Deniz Gücü", Tarih: "2027-03-06", Saat: "15:00" },
      "Kaydet"
    );
  });
  await task(
    "S4",
    7,
    "a squad is set, who lacks a paper is seen, the party printed",
    async () => {
      await menu(page, "Maçlar");
      await openRow(page, /Deniz Gücü/);
      await button(page, "Kadroyu kur").click();
      await button(dialog(page), /Kadroya al|kişiyi/).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await button(page, "Kafile listesi yazdır").click();
      await expect(
        dialog(page)
          .getByText(/Deniz Gücü/)
          .first()
      ).toBeVisible();
    }
  );
  await closeDialog(page);

  await task(
    "K6",
    4,
    "one who is late is written in, then handed to the parent",
    async () => {
      await menu(page, "Günün akışı");
      await button(row(page, /Deniz Aksoy/), "Geldi").click();
      await tab(page, /^Geldi/);
      await button(row(page, /Deniz Aksoy/), "Hülya Aksoy aldı").click();
      await expect(
        page.getByText("Deniz Aksoy teslim edildi.").first()
      ).toBeVisible();
    }
  );
  await task(
    "A1",
    3,
    "who came is written in with one click each",
    async () => {
      await menu(page, "Günün akışı");
      await button(row(page, /Selin Arslan/), "Geldi").click();
      await expect(page.getByText("Selin Arslan geldi.").first()).toBeVisible();
    }
  );
  await task(
    "A3",
    5,
    "a child is handed to one not on the list, with the parent's word",
    async () => {
      await menu(page, "Günün akışı");
      await tab(page, /^Geldi/);
      await button(row(page, /Ada Şahin/), "Başkası aldı").click();
      await dialog(page).getByText("Listede olmayan biri").click();
      await fillDialog(
        page,
        {
          "Adı soyadı": "Oya Komşu",
          "Velinin onayı": "Annesi telefonla onayladı",
        },
        "Teslim et"
      );
      await expect(
        page.getByText("Ada Şahin teslim edildi.").first()
      ).toBeVisible();
    }
  );
  await task(
    "A2",
    5,
    "a class's meal is written and the parents' summary printed",
    async () => {
      await menu(page, "Günlük kayıt");
      await page.getByRole("gridcell", { name: "·" }).first().click();
      await page.keyboard.type("hepsini yedi");
      await page.keyboard.press("Enter");
      await button(page, "Kaydet").click();
      await expect(page.getByText("Günlük kaydedildi.").first()).toBeVisible();
      await button(page, "Veli özeti").click();
      await button(dialog(page), "Hepsini yazdır").click();
      await expect(dialog(page).getByText("Gün özeti").first()).toBeVisible();
    }
  );
  await closeDialog(page).catch(() => closeDialog(page));

  const file = join(folder, "sonuc.csv");
  writeFileSync(
    file,
    "\uFEFFÖğrenci No;Adı Soyadı;Kitapçık;Cevaplar\n101;;A;ABCDEABCDEEDCBAEDCBA\n102;;A;     ABCDE    AEDCBA\n103;;A;     ABCDE    AEDCBA\n"
  );
  await answerDialogs(app, { open: file, save: join(folder, "x.xlsx") });
  await task(
    "K5",
    8,
    "a mock's results are taken in and study groups opened",
    async () => {
      await menu(page, "Denemeler");
      await openRow(page, /TYT Deneme 2/);
      await button(page, "Sonuç dosyası yükle").click();
      // The publisher's columns are known and every row has its student: nothing is left to ask.
      await expect(row(page, /Selin Arslan/)).toContainText("11");
      await tab(page, /^Etüt grubu önerisi/);
      // No topic is taken by itself: a group is opened only for the ones picked.
      await expect(button(page, "Etüt gruplarını aç")).toBeDisabled();
      await page
        .getByRole("checkbox", { name: / seçili$/ })
        .first()
        .click();
      await button(page, "Etüt gruplarını aç").click();
      await expect(page.getByText(/etüt grubu açıldı/i).first()).toBeVisible();
    }
  );
  await app.close();
});

test("a building: an expense shared, a fault seen to, an assembly", async () => {
  test.setTimeout(180_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, {
    company: "Çınar Sitesi",
    isSample: true,
    kind: "Site yönetimi",
  });
  const task = await clickCounter(page);

  await task("Y3", 6, "an expense is shared by the land shares", async () => {
    await menu(page, "Kasa ve giderler");
    await tab(page, /^Dağıtılmadı/);
    await button(row(page, /Merdiven temizliği/), /Dağıt/).click();
    await button(page, "İleri").click();
    await button(page, /daireye borç yaz$/).click();
    await expect(page.getByText(/daireye borç yazıldı/).first()).toBeVisible();
  });

  await task(
    "Y5",
    6,
    "a fault is written, given to one of the staff, closed",
    async () => {
      await menu(page, "Arıza ve bakım");
      await button(page, "Yeni arıza").click();
      await choose(page, /Yer/, "A Blok");
      await choose(page, /Arıza türü/, "Elektrik");
      await dialog(page)
        .getByRole("textbox", { name: /^Arıza/ })
        .fill("Giriş lambası yanmıyor");
      await choose(page, /Görevli/, "Hasan");
      await button(dialog(page), "Kaydet").click();
      await heading(page, /A Blok · Elektrik/);
      await button(page, "Kapat").click();
      await dialog(page)
        .getByLabel("Yapılan iş", { exact: false })
        .fill("Ampul değişti");
      // The cross in the corner is "Kapat" as well.
      await dialog(page).locator("button[type=submit]").click();
      await expect(page.getByText("Kapandı").first()).toBeVisible();
    }
  );
  await test.step("an assembly meets today", async () => {
    await menu(page, "Toplantılar ve kararlar");
    await button(page, "Yeni toplantı").click();
    await fillDialog(
      page,
      { Tarih: today, Saat: "00:01", Yer: "Toplantı odası" },
      "Kaydet"
    );
  });
  await task(
    "S6",
    8,
    "an assembly's roll is taken and its resolution written",
    async () => {
      await menu(page, "Toplantılar ve kararlar");
      await openRow(
        page,
        new RegExp(`${today.split("-").reverse().join("\\.")}.*Genel kurul`)
      );
      await button(page, "Hazirunu al").click();
      await page.getByRole("checkbox").first().click();
      await button(page, "İleri").click();
      await button(page, "Hazirunu kapat").click();
      await button(page, "Karar ekle").click();
      await dialog(page)
        .getByLabel("Karar", { exact: false })
        .first()
        .fill("Yıllık aidatın artırılması kabul edildi.");
      await button(dialog(page), "Karar defterine yaz").click();
      await expect(page.getByText(/2026\/|2027\//).first()).toBeVisible();
    }
  );
  await app.close();
});

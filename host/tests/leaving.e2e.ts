// Whoever opens another page while a save is being written stays where they went.
import { expect, test } from "@playwright/test";

import { button, heading, menu, openRow, row } from "./drive";
import { launchHost, passFirstStart } from "./launch";

test("a slow save does not pull the user back", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, {
    company: "Çınar Sitesi",
    isSample: true,
    kind: "Site yönetimi",
  });
  await menu(page, "Borçlar ve tahsilat");
  await button(page, "Toplu aidat").click();
  await button(page, /aidatı yaz$/).waitFor();
  // Every answer of the dues' writing comes two seconds late from here on.
  const slowed = await app.evaluate(({ ipcMain }) => {
    const { _invokeHandlers: handlers } = ipcMain as unknown as {
      _invokeHandlers: Map<string, (...args: unknown[]) => unknown>;
    };
    const own = [...handlers];
    for (const [channel, handle] of own)
      handlers.set(channel, async (...args) => {
        const answer = await handle(...args);
        if (
          `${channel} ${JSON.stringify(args.slice(1))}`.includes(
            "billing.run.post"
          )
        )
          await new Promise((resolve) => setTimeout(resolve, 2_000));
        return answer;
      });
    return own.length;
  });
  expect(slowed).toBeGreaterThan(0);
  await button(page, /aidatı yaz$/).click();
  await menu(page, "Raporlar");
  await heading(page, "Raporlar");
  await expect(
    page.getByText(/kişiye .* aidatı yazıldı/).first()
  ).toBeVisible();
  await heading(page, "Raporlar");
  await app.close();
});

test("a list is found as it was left when the menu is pressed again", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, {
    company: "Demir Kurs",
    isSample: true,
    kind: "Kurs",
  });
  await menu(page, "Öğrenciler");
  const search = page.getByRole("searchbox").first();
  await search.fill("Emre");
  await expect(row(page, /Emre Uslu/)).toBeVisible();
  await expect(row(page, /Ada Şahin/)).toHaveCount(0);
  await menu(page, "Raporlar");
  await heading(page, "Raporlar");
  await menu(page, "Öğrenciler");
  await expect(search).toHaveValue("Emre");
  // What narrows it is in sight, and gone at once.
  await search.fill("");
  await expect(row(page, /Ada Şahin/)).toBeVisible();
  await openRow(page, /Ada Şahin/);
  await heading(page, "Ada Şahin");
  // The menu goes back to the list, not to the card opened from it.
  await menu(page, "Öğrenciler");
  await expect(row(page, /Emre Uslu/)).toBeVisible();
  await app.close();
});

test("a form keeps what is typed in its tab, and asks only when that is closed", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, {
    company: "Demir Kurs",
    isSample: true,
    kind: "Kurs",
  });
  const drop = button(page, "Sil ve kapat");
  const close = async (): Promise<void> => {
    await button(page, /^Yeni kayıt.* sekmesini kapat$/).click();
  };
  const convert = async (): Promise<void> => {
    await menu(page, "Adaylar");
    await button(page, "Kayda çevir").first().click();
    await heading(page, "Yeni kayıt");
    // The one who asked is chosen already.
    await expect(
      page.getByRole("combobox", { name: /^Öğrenci/ })
    ).not.toHaveValue("");
  };
  // Filled by the program, untouched by the user: it goes without a word.
  await convert();
  await close();
  await expect(drop).toHaveCount(0);
  await heading(page, "Adaylar");

  await convert();
  await page.getByRole("radio", { name: /^Yeni/ }).first().click();
  const name = page.getByRole("textbox", { name: /^Ad/ }).first();
  await name.fill("Ece Güneş");
  await menu(page, "Raporlar");
  await heading(page, "Raporlar");
  await page
    .getByRole("navigation", { name: "Açık sekmeler" })
    .getByRole("button", { name: /^Yeni kayıt/ })
    .first()
    .click();
  await expect(name).toHaveValue("Ece Güneş");
  await close();
  await drop.click();
  await heading(page, "Adaylar");
  await app.close();
});

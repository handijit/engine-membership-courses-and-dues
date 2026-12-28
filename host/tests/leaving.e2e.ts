// Whoever opens another page while a save is being written stays where they went.
import { expect, test } from "@playwright/test";

import { button, heading, menu } from "./drive";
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

test("a form that came filled asks nothing until the user changes it", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, {
    company: "Demir Kurs",
    isSample: true,
    kind: "Kurs",
  });
  const leave = button(page, "Kaydetmeden devam et");
  const convert = async (): Promise<void> => {
    await menu(page, "Adaylar");
    await button(page, "Kayda çevir").first().click();
    await heading(page, "Yeni kayıt");
    // The one who asked is chosen already.
    await expect(page.getByRole("combobox").first()).not.toHaveText("Seçin");
  };
  await convert();
  await menu(page, "Raporlar");
  await heading(page, "Raporlar");
  await expect(leave).toHaveCount(0);

  await convert();
  await page.getByRole("radio", { name: /^Yeni/ }).first().click();
  await page.getByRole("textbox", { name: /^Ad/ }).first().fill("Ece Güneş");
  await menu(page, "Raporlar");
  await leave.click();
  await heading(page, "Raporlar");
  await app.close();
});

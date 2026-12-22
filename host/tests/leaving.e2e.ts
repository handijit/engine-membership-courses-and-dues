// Whoever opens another page while a save is being written stays where they went.
import { expect, test } from "@playwright/test";

import { button, heading, menu, more } from "./drive";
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
  await more(page, "Toplu aidat");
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

// What a user reads while a large file opens: the wait says itself, the window is never empty.
import { expect, test } from "@playwright/test";
import type { ElectronApplication } from "@playwright/test";

import { launchHost, passFirstStart } from "./launch";

/** Every answer of the data process comes this late (ms), as behind a large file's first work. */
const LATE = 2500;
/** The text is held back half a second, so a quick start does not flash it. */
const HELD_BACK = 500;

type Handler = (...args: readonly unknown[]) => unknown;

const slowDown = (app: ElectronApplication, late: number): Promise<void> =>
  app.evaluate(({ ipcMain }, wait) => {
    const { _invokeHandlers: handlers } = ipcMain as unknown as {
      readonly _invokeHandlers: Map<string, Handler>;
    };
    for (const [channel, handler] of [...handlers.entries()])
      handlers.set(channel, async (...args) => {
        const answer = await handler(...args);
        await new Promise((resolve) => setTimeout(resolve, wait));
        return answer;
      });
  }, late);

test("a file that opens slowly says so until the day is on screen", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Kurs", isSample: true });
  await slowDown(app, LATE);
  await page.reload();
  await page
    .getByRole("link", { name: "Ayarlar", exact: true })
    .first()
    .waitFor();
  const framed = Date.now();
  await expect(page.getByText("Gün hazırlanıyor…")).toBeVisible();
  // Said soon after the frame, not at the end of the wait.
  expect(Date.now() - framed).toBeLessThan(HELD_BACK + 1000);
  await expect(
    page.getByRole("heading", { name: "Bugün" }).first()
  ).toBeVisible({ timeout: 20_000 });
  await app.close();
});

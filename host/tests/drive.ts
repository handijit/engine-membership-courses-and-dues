// What every host test does: go to a menu item or a settings section, open a row, fill a dialog,
// answer the file dialogs.
import { expect, test } from "@playwright/test";
import type { ElectronApplication, Locator, Page } from "@playwright/test";

/** Answers the system's file dialogs, which no test can click. */
export const answerDialogs = (
  app: ElectronApplication,
  paths: { open: string; save: string }
) =>
  app.evaluate(({ dialog }, { open, save }) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({ canceled: false, filePaths: [open] });
    dialog.showSaveDialog = () =>
      Promise.resolve({ canceled: false, filePath: save });
  }, paths);

export const menu = (page: Page, name: string) =>
  page.getByRole("link", { name, exact: true }).first().click();

export const settings = async (page: Page, section: string): Promise<void> => {
  await menu(page, "Ayarlar");
  await page
    .getByRole("navigation", { name: "Ayar bölümleri" })
    .getByRole("button", { name: section, exact: true })
    .click();
};

/** Opens the record of the row with `text` by its first cell that is not edited in place. */
export const openRow = (page: Page, text: RegExp): Promise<void> =>
  page
    .getByRole("row", { name: text })
    .first()
    .getByRole("cell")
    .filter({ hasNot: page.locator("[data-ui-cell-stop]") })
    .first()
    .click();

export const button = (page: Page | Locator, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" }).first();
export const dialog = (page: Page) => page.getByRole("dialog").last();
/** The tab of the open page. */
export const tab = (page: Page, name: RegExp) =>
  page.getByRole("tab", { name }).click();
export const row = (page: Page, text: string | RegExp) =>
  page.getByRole("row", { name: text }).first();
export const heading = (page: Page, name: string | RegExp) =>
  expect(page.getByRole("heading", { name }).first()).toBeVisible();

/** An action under the record's "Diğer işlemler". */
export const more = async (page: Page, name: string): Promise<void> => {
  await button(page, "Diğer işlemler").click();
  await page.getByRole("menuitem", { name, exact: true }).click();
};

/** Picks a record in a dialog's search box; it is in once the answer to what was typed has it. */
export const pick = async (
  page: Page,
  field: RegExp,
  words: string
): Promise<void> => {
  const box = dialog(page).getByRole("combobox", { name: field });
  await box.click();
  await page.keyboard.type(words);
  await page
    .getByRole("option", { name: new RegExp(words) })
    .first()
    .click();
  await expect(box).toContainText(words);
};

/** Fills a dialog's text fields by label and submits it; the dialog goes when it is done. */
export const fillDialog = async (
  page: Page,
  fields: Readonly<Record<string, string>>,
  submit: string
): Promise<void> => {
  const box = dialog(page);
  for (const [label, value] of Object.entries(fields))
    await box.getByLabel(label, { exact: false }).first().fill(value);
  await button(box, submit).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
};

/** Turns a dialog's switch on or off. */
export const toggle = (page: Page, name: string): Promise<void> =>
  dialog(page).getByRole("switch", { name, exact: true }).press("Space");

/**
 * Runs a task of ux section 6 as a step and holds it to its clicks, counted as the page gets them
 * (a click a label sends on to its control is not another one). `restart` counts from there.
 */
export const clickCounter = async (page: Page) => {
  const set = () =>
    page.evaluate(() => {
      document.body.dataset["clicks"] = "0";
    });
  await page.evaluate(() => {
    document.addEventListener(
      "click",
      (event) => {
        if (event.isTrusted && event.detail > 0)
          document.body.dataset["clicks"] = String(
            Number(document.body.dataset["clicks"] ?? 0) + 1
          );
      },
      true
    );
  });
  const task = (
    code: string,
    most: number,
    what: string,
    run: () => Promise<void>
  ): Promise<void> =>
    test.step(`${code}: ${what} within ${String(most)} clicks`, async () => {
      await set();
      await run();
      const count = await page.evaluate(() =>
        Number(document.body.dataset["clicks"])
      );
      expect(count, `${code} took ${String(count)} clicks`).toBeLessThanOrEqual(
        most
      );
    });
  return Object.assign(task, { restart: set });
};

export type Row = Readonly<Record<string, unknown>>;
export type Rows = { readonly rows: readonly Row[] };

/** Asks the program what its own screens ask, to write in seconds what takes a user years. */
export const ask = <Answer>(
  page: Page,
  channel: string,
  inputs: readonly unknown[]
): Promise<Answer[]> =>
  page.evaluate(
    async (asked) => {
      const { desktop } = window as unknown as {
        desktop: {
          invoke: Record<string, (request: unknown) => Promise<unknown>>;
        };
      };
      const answers: unknown[] = [];
      for (const input of asked.inputs)
        answers.push(
          await desktop.invoke["program:invoke"]?.({
            channel: asked.channel,
            input,
          })
        );
      return answers as never;
    },
    { channel, inputs }
  );

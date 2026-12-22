// What every host test does: go to a menu item or a settings section, open a row, fill a dialog,
// answer the file dialogs.
import { expect } from "@playwright/test";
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

/** Opens the record of the row with `text`, by its first cell: a link in another opens its own. */
export const openRow = (page: Page, text: RegExp): Promise<void> =>
  page
    .getByRole("row", { name: text })
    .first()
    .getByRole("cell")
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

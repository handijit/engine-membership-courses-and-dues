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

/**
 * Leaves "Bugün" alone open, as the program starts: a page in a tab stays as it was left, and a test
 * that means a page as it opens would find it so. Pressed in the page, as a question may stand over it.
 */
export const closeTabs = async (page: Page): Promise<void> => {
  /** Presses the first one in sight whose name passes; false when there is none. */
  const press = (css: string, name: string): Promise<boolean> =>
    page.evaluate(
      async ([found, named]) => {
        const target = [
          ...document.querySelectorAll<HTMLElement>(found as string),
        ].find(
          (each) =>
            each.checkVisibility() &&
            new RegExp(named as string, "u").test(
              each.getAttribute("aria-label") ?? each.textContent
            )
        );
        target?.click();
        // What it opens is drawn a frame after.
        await new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done))
        );
        return target !== undefined;
      },
      [css, name]
    );
  await press('nav a[href="#today"]', "");
  // A guided tour opens the whole menu. A tab that would not close is the test's to find.
  for (let left = 60; left > 0; left -= 1) {
    if (!(await press(".hd-tab-strip__close", "^(?!Bugün sekmesini kapat$)"))) {
      // The question fades out: whoever comes next would still find its buttons.
      await page
        .getByRole("button", { name: /^Sil ve (kapat|çık)$/ })
        .filter({ visible: true })
        .first()
        .waitFor({ state: "hidden" });
      return;
    }
    // What was typed in it is asked about, by a dialog's own question or the page's.
    await press("button", "^Sil ve (kapat|çık)$");
  }
  throw new Error("A tab stays open.");
};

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
/** Words on the open page: the tabs behind it keep theirs in the document, hidden. */
export const seen = (page: Page, text: string | RegExp) =>
  page.getByText(text).filter({ visible: true }).first();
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
  await expect(box).toHaveValue(new RegExp(words));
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

/** The page on view: neither the strip of open tabs above it nor a page behind another tab. */
export const onView = (page: Page): Locator =>
  page.locator(".hd-app-shell__content").filter({ visible: true });

/** The money columns of the tables on view whose right edge stands outside what is seen of them. */
export const cutMoney = (page: Page): Promise<string[]> =>
  onView(page)
    .getByRole("table")
    .or(onView(page).getByRole("grid"))
    .evaluateAll((tables) => {
      const said = (cell: Element): string =>
        cell.querySelector("input")?.value ?? cell.textContent?.trim() ?? "";
      return tables.flatMap((table) => {
        let edge = window.innerWidth;
        for (let box = table.parentElement; box; box = box.parentElement)
          if (getComputedStyle(box).overflowX !== "visible")
            edge = Math.min(edge, box.getBoundingClientRect().right);
        const heads = [...table.querySelectorAll("th, [role=columnheader]")];
        const cells = [...table.querySelectorAll("td, [role=gridcell]")];
        return heads.flatMap((head) => {
          const { right, width } = head.getBoundingClientRect();
          const isMoney = cells.some(
            (cell) =>
              Math.abs(cell.getBoundingClientRect().right - right) < 2 &&
              /\d,\d\d\s(TL|₺|[A-Z]{3})( borçlu| alacaklı)?$/.test(said(cell))
          );
          return isMoney && width > 0 && right > edge + 1
            ? [
                `${table.getAttribute("aria-label") ?? ""} › ${said(head)} (${String(Math.round(right - edge))} px)`,
              ]
            : [];
        });
      });
    });

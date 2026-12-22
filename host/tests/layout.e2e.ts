// What the eye catches in a full window and a unit test cannot: a dialog whose lines are cut. On
// the sample, whose records hold lines of every kind.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { button, dialog, menu, more, openRow, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** A cell a value is written in is not narrower than this. */
const NARROWEST = 60;

/** What is cut in the open dialog: a value wider than its box, a box out of what scrolls. */
const cutIn = (page: Page): Promise<string[]> =>
  dialog(page).evaluate((box, narrowest) => {
    const found: string[] = [];
    const frame = box.getBoundingClientRect();
    if (box.scrollWidth > box.clientWidth + 1) found.push("the dialog scrolls");
    const pen = document.createElement("canvas").getContext("2d")!;
    for (const table of box.querySelectorAll("table")) {
      let holder = table.parentElement!;
      while (
        holder !== box &&
        !/auto|scroll/.test(getComputedStyle(holder).overflowX)
      )
        holder = holder.parentElement!;
      const held = holder.getBoundingClientRect();
      if (held.right > frame.right + 1) found.push("the table leaves the box");
      if (table.getBoundingClientRect().width > held.width + 1)
        found.push("the table is wider than what holds it");
    }
    const fields = box.querySelectorAll<HTMLElement>(
      'td input:not([type="checkbox"]), td select, td [role="combobox"]'
    );
    for (const field of fields) {
      const style = getComputedStyle(field);
      const text =
        field instanceof HTMLInputElement
          ? field.value
          : field instanceof HTMLSelectElement
            ? (field.selectedOptions[0]?.textContent ?? "")
            : field.innerText;
      const name = `${field.getAttribute("aria-label") ?? field.tagName}: ${text}`;
      if (field.clientWidth < narrowest) found.push(`${name} is narrow`);
      const room =
        field.clientWidth -
        parseFloat(style.paddingInlineStart) -
        parseFloat(style.paddingInlineEnd);
      pen.font = style.font;
      if (pen.measureText(text.trim()).width > room + 1)
        found.push(`${name} is cut`);
    }
    return found;
  }, NARROWEST);

/** Its rows are drawn (a dialog of no lines proves nothing), then it is closed. */
const expectWhole = async (page: Page, name: string): Promise<void> => {
  const cells = dialog(page).locator("td input, td select, td [role=combobox]");
  await expect(cells.first(), name).toBeVisible();
  // Soft: one run names every dialog that is cut.
  expect.soft(await cutIn(page), name).toEqual([]);
  await test.info().attach(name, {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
};

test("a course: the lines of a record are read whole", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });

  await menu(page, "Günün akışı");
  await tab(page, /^Servis güzergâhları/);
  await openRow(page, /Moda servisi/);
  await more(page, "Düzenle");
  await expectWhole(page, "Stops");

  await menu(page, "Denemeler");
  await openRow(page, /TYT Deneme 2/);
  await more(page, "Düzenle");
  await expectWhole(page, "Exam");

  await menu(page, "Değerlendirme");
  await tab(page, /^Şablonlar/);
  await openRow(page, /Kur sonu karnesi/);
  await expectWhole(page, "Report template");

  await menu(page, "Malzeme");
  await tab(page, /^Malzeme ve bedenler/);
  await openRow(page, /Forma/);
  await expectWhole(page, "Sizes");

  await menu(page, "Hizmetler");
  await openRow(page, /10 derslik birebir/);
  await page
    .getByRole("region", { name: "Kullanım ve iade" })
    .getByRole("button", { name: "Düzenle" })
    .click();
  await expectWhole(page, "Entry hours");
  await app.close();
});

test("a building: a meeting's agenda is read whole", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, {
    company: "Çınar Sitesi",
    isSample: true,
    kind: "Site yönetimi",
  });
  await menu(page, "Toplantılar ve kararlar");
  await openRow(page, /Genel kurul/);
  await more(page, "Düzenle");
  await expectWhole(page, "Agenda");
  await app.close();
});

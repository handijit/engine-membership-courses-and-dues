// What a bulk act is done to: exactly the rows chosen, those not drawn or not found among them.
import { expect, test } from "@playwright/test";

import { ask, button, menu, row } from "./drive";
import type { Row, Rows } from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** The flats of each of two new blocks: past the hundred rows a table draws at first. */
const FLATS = 120;

type Saved = { readonly row: { readonly id: string } };
type Preview = {
  readonly value: {
    readonly lines: readonly { readonly unit: string | null }[];
  };
};

test("a month's dues go to the chosen flats alone, drawn or not", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, {
    company: "Çınar Sitesi",
    isSample: true,
    kind: "Site yönetimi",
  });
  const fresh = { id: null, version: null };
  const on = "2026-01-01";
  const numbers = Array.from({ length: FLATS }, (_, at) => String(at + 1));
  const units: string[] = [];
  for (const block of ["Y Blok", "Z Blok"]) {
    const [made] = await ask<Saved>(page, "units.unit:save", [
      { ...fresh, name: block, kind: "block" },
    ]);
    const flats = await ask<Saved>(
      page,
      "units.unit:save",
      numbers.map((name) => ({
        ...fresh,
        name,
        kind: "apartment",
        parent: made?.row.id,
      }))
    );
    const owners = await ask<Saved>(
      page,
      "party.contact:save",
      numbers.map((name) => ({ ...fresh, name: `Malik ${block} ${name}` }))
    );
    await ask(
      page,
      "units.owner.change",
      flats.map((flat, at) => ({
        unit: flat.row.id,
        role: "owner",
        contact: owners[at]?.row.id,
        on,
      }))
    );
    units.push(...flats.map((flat) => flat.row.id));
  }
  const [services] = await ask<Rows>(page, "catalog.service:list", [
    { limit: 50 },
  ]);
  const service = services?.rows.find((each: Row) =>
    String(each["name"]).includes("idat")
  );
  await ask(page, "enrollment.units.enroll", [
    { service: service?.["id"], units, startsOn: on },
  ]);

  await menu(page, "Borçlar ve tahsilat");
  await button(page, "Toplu aidat").click();
  const month = await page.evaluate(() => {
    const now = new Date();
    return `${String(now.getFullYear() + (now.getMonth() === 11 ? 1 : 0))}-${String(((now.getMonth() + 1) % 12) + 1).padStart(2, "0")}`;
  });
  const waiting = async (): Promise<string[]> => {
    const [read] = await ask<Preview>(page, "billing.run.preview", [{ month }]);
    return (read?.value.lines ?? []).map(({ unit }) => String(unit)).sort();
  };
  const total = (await waiting()).length;
  expect(total).toBeGreaterThanOrEqual(2 * FLATS);
  const finish = (count: number) =>
    expect(button(page, `${String(count)} aidatı yaz`)).toBeVisible();
  const said = (words: string) =>
    expect(page.getByText(words, { exact: true })).toBeVisible();
  const box = (name: string | RegExp) =>
    page.getByRole("checkbox", { name, exact: true });
  const search = page.getByPlaceholder("Daire ya da ad");

  // All are in at first, and the table says so of those it does not draw.
  await said(`${String(total)} kayıttan ilk 100 tanesi`);
  await said(
    `${String(total)} kayıt seçili, ${String(total - 100)} tanesi şu an listede görünmüyor.`
  );
  await finish(total);

  // With a search the box is about what was found: one block goes out whole, the other stays.
  await search.fill("Z Blok");
  await said(`${String(FLATS)} kayıttan ilk 100 tanesi`);
  await box("Bulunanların hepsini seç").click();
  await finish(total - FLATS);
  // Some of them come back by another search.
  await search.fill("Z Blok / 11");
  await box("Bulunanların hepsini seç").click();
  const back = numbers.filter((name) => name.startsWith("11")).length;
  await finish(total - FLATS + back);

  // One more is left out; drawing the rest changes nothing that was chosen.
  await search.fill("");
  const one = row(page, /Y Blok \/ 5 /).getByRole("checkbox");
  await one.click();
  const chosen = total - FLATS + back - 1;
  while (await button(page, "Daha fazla göster").isVisible())
    await button(page, "Daha fazla göster").click();
  await said(`${String(total)} kayıt`);
  await said(`${String(chosen)} kayıt seçili.`);
  await expect(one).not.toBeChecked();
  await expect(
    row(page, /Z Blok \/ 20 /).getByRole("checkbox")
  ).not.toBeChecked();
  await expect(row(page, /Z Blok \/ 115 /).getByRole("checkbox")).toBeChecked();
  await finish(chosen);

  await button(page, `${String(chosen)} aidatı yaz`).click();
  await expect(
    page.getByText(new RegExp(`^${String(chosen)} kişiye .* aidatı yazıldı`))
  ).toBeVisible();
  // What still waits for its dues is what was left out, no more and no less.
  expect(await waiting()).toEqual(
    [
      "Y Blok / 5",
      ...numbers
        .filter((name) => !name.startsWith("11"))
        .map((name) => `Z Blok / ${name}`),
    ].sort()
  );
  await app.close();
});

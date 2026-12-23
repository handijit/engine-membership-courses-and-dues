// What a page holds is not all there is: the older rows are a page away, and a search looks in all.
import { expect, test } from "@playwright/test";
import { ask, button, menu, more, openRow, row, tab } from "./drive";
import type { Row, Rows } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const FAULTS = 201;

test("a flat's 201st fault and an old bank line are reached", async () => {
  test.setTimeout(180_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(15_000);
  await passFirstStart(page, {
    company: "Çınar Sitesi",
    isSample: true,
    kind: "Site yönetimi",
  });
  const [units] = await ask<Rows>(page, "units.unit:list", [{ limit: 50 }]);
  const flat = units?.rows.find((row) => row["owner"] === "Orhan Çelik");
  const [kinds] = await ask<Rows>(page, "facility.kind:list", [{ limit: 1 }]);
  await ask(
    page,
    "facility.request:save",
    Array.from({ length: FAULTS }, (_, at) => ({
      id: null,
      version: null,
      unit: flat?.["id"],
      fault_kind: kinds?.rows[0]?.["id"],
      detail: `Arıza ${String(at + 1)}.`,
    }))
  );
  await menu(page, "Daireler");
  await openRow(page, /Orhan Çelik/);
  await tab(page, /^Arızalar/);
  const last = row(page, `Arıza ${String(FAULTS)}.`);
  const rest = button(page, "Daha fazla göster");
  await expect(row(page, "Arıza 100.")).toBeVisible();
  await expect(page.getByText("201 kayıttan ilk 100 tanesi")).toBeVisible();
  await expect(last).toHaveCount(0);
  await rest.click();
  await expect(page.getByText("201 kayıttan ilk 200 tanesi")).toBeVisible();
  await rest.click();
  await expect(last).toBeVisible();
  await expect(page.getByText("201 kayıt", { exact: true })).toBeVisible();
  await expect(rest).toHaveCount(0);

  const bank = { name: "Uzun Banka", kind: "bank", opening_balance: 0 };
  const [account] = await ask<{ row: Row }>(page, "treasury.account:save", [
    { id: null, version: null, ...bank },
  ]);
  const [added] = await ask<Row>(page, "treasury.statement.add", [
    {
      account: account?.row["id"],
      fileName: "yil.xlsx",
      rows: [
        ["Tarih", "Açıklama", "Gönderen", "Tutar", "Bakiye"],
        ...Array.from({ length: 520 }, (_, at) => [
          at === 0 ? "01.01.2026" : "15.12.2026",
          `HAVALE ${String(at)}`,
          at === 0 ? "Şule Işık" : `Firma${String(at)}`,
          1000,
          (at + 1) * 1000,
        ]),
      ],
    },
  ]);
  expect(added).toMatchObject({ value: { added: 520 } });
  await menu(page, "Borçlar ve tahsilat");
  await more(page, "Banka ekstresi");
  await expect(page.getByText("520 kayıttan ilk 100 tanesi")).toBeVisible();
  await button(page, "Daha fazla göster").click();
  await expect(page.getByText("520 kayıttan ilk 200 tanesi")).toBeVisible();
  await expect(row(page, /Şule Işık/)).toHaveCount(0);
  await page.getByPlaceholder("Gönderen ya da açıklama").fill("şule");
  await expect(row(page, /Şule Işık/)).toBeVisible();
  await app.close();
});

// Two tills on one day: each is counted for itself and the closed days say whose each row is.
import { expect, test } from "@playwright/test";

import { ask, button, menu, more, row, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

test("a day end of two tills", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, {
    company: "Çınar Sitesi",
    isSample: true,
    kind: "Site yönetimi",
  });
  await ask(page, "treasury.account:save", [
    { id: null, version: null, name: "Akşam kasası", kind: "cash" },
  ]);
  await menu(page, "Kasa ve giderler");
  await more(page, "Gün sonu");
  // The first till holds what it should, the second what nobody wrote.
  const counted = (till: string) =>
    page.getByRole("textbox", {
      name: new RegExp(`^Sayılan tutar \\(TL\\) · ${till}`),
    });
  await counted("Kasa").fill("0");
  await counted("Akşam kasası").fill("1");
  await page
    .getByRole("textbox", { name: /^Fark nedeni · Akşam kasası/ })
    .fill("Sayım farkı");
  await button(page, /Kasa.*kapat/).click();
  await expect(page.getByText(/kapandı/).first()).toBeVisible();
  await menu(page, "Kasa ve giderler");
  await tab(page, /^Gün sonları/);
  await expect(row(page, /Akşam kasası.*Fazla/)).toBeVisible();
  await expect(row(page, /\d Kasa .*Fark yok/)).toBeVisible();
  await app.close();
});

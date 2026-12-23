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
  await page.getByRole("textbox").first().fill("0");
  await button(page, "İleri").click();
  await expect(page.getByText("Akşam kasası").first()).toBeVisible();
  await page.getByRole("textbox").first().fill("1");
  await button(page, "İleri").click();
  const reasons = page.getByRole("textbox", { name: /Fark nedeni/ });
  await reasons.last().fill("Sayım farkı");
  await button(page, /Kasa.*kapat/).click();
  await expect(page.getByText(/kapandı/).first()).toBeVisible();
  await menu(page, "Kasa ve giderler");
  await tab(page, /^Gün sonları/);
  await expect(row(page, /Akşam kasası.*Fazla/)).toBeVisible();
  await expect(row(page, /\d Kasa .*Fark yok/)).toBeVisible();
  await app.close();
});

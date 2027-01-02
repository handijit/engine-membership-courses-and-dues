// Long names and seven-digit amounts in the tables, measured in the smallest window: the till and a
// bank's statement as they are written, then every list and record of two kinds of business.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { ask, cutMoney, menu, more, onView, tab } from "./drive";
import type { Row, Rows } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const NAME = "Küçükosmanoğulları Yedek Parça Sanayi ve Ticaret Limited Şirketi";
const WORDS = "Dükkânın ocak ayı kirası ile geçen yıldan kalan elektrik borcu";
/** Seven digits before the comma. */
const AMOUNT = 123_456_789;

test("rows with every word filled show their amounts in a 1280x720 window", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, {
    company: "Çınar Sitesi",
    isSample: true,
    kind: "Site yönetimi",
  });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 720);
  });
  /** Writes it, and fails with what the program answers when it is refused. */
  const write = async (channel: string, input: object): Promise<Row> => {
    const [answer] = await ask<Row>(page, channel, [input]);
    expect(answer?.["ok"], `${channel}: ${JSON.stringify(answer)}`).not.toBe(
      false
    );
    return answer as Row;
  };
  const rowsOf = async (channel: string): Promise<readonly Row[]> =>
    ((await write(channel, { limit: 100 })) as unknown as Rows).rows;
  const date = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Europe/Istanbul",
  });
  const till = (await rowsOf("treasury.account:list")).find(
    (row) => row["kind"] === "cash"
  );
  await write("treasury.move", {
    account: till?.["id"],
    isIn: true,
    amount: 3 * AMOUNT,
    date,
    description: WORDS,
  });
  await write("treasury.expense:save", {
    id: null,
    version: null,
    account: till?.["id"],
    date,
    category: (await rowsOf("treasury.category:list")).find(
      (row) => row["name"] === "Kira"
    )?.["id"],
    amount: AMOUNT,
    party_name: NAME,
    document_ref: "FTR2026000000123",
    description: WORDS,
  });
  const { row: bank } = (await write("treasury.account:save", {
    id: null,
    version: null,
    name: "Ziraat",
    kind: "bank",
    opening_balance: 0,
  })) as { row: Row };
  await write("treasury.statement.add", {
    account: bank["id"],
    fileName: "ocak.xlsx",
    rows: [
      ["Tarih", "Açıklama", "Gönderen", "Tutar", "Bakiye"],
      ["15.12.2026", WORDS, NAME, AMOUNT / 100, AMOUNT / 100],
    ],
  });
  const cut: string[] = [];
  const look = async (where: string, words: string): Promise<void> => {
    await expect(
      onView(page).getByRole("row").filter({ hasText: words }).first()
    ).toBeVisible();
    await page.waitForTimeout(400);
    for (const column of await cutMoney(page)) cut.push(`${where}: ${column}`);
  };
  await menu(page, "Kasa ve giderler");
  await look("Giderler", WORDS);
  await tab(page, /^Dağıtılmadı/u);
  await look("Dağıtılmadı", WORDS);
  await tab(page, /^Giriş ve çıkışlar/u);
  await look("Giriş ve çıkışlar", WORDS);
  await more(page, "Banka ekstresi");
  await look("Banka ekstresi", NAME);
  await app.close();
  expect(cut).toEqual([]);
});

/** The columns whose words have no end: whoever it is, whatever it is for. */
const NAMED =
  "^(Ad|Kişi|Kime|Kimden|Ne için|Açıklama|Konusu|Ödeyen|Öğrenci|Üye|Veli|Sakin|Oturan|Malik|Hizmet|Ders|Kurs|Paket|Grup|Sınıf|Firma|Tedarikçi|Sözleşme)$";

/** Writes long words into those columns of every row on view, and seven digits into its amounts. */
const fill = (page: Page): Promise<void> =>
  onView(page)
    .getByRole("table")
    .or(onView(page).getByRole("grid"))
    .evaluateAll(
      (tables, { name, named }) => {
        for (const table of tables) {
          const heads = [...table.querySelectorAll("thead tr:last-child > *")];
          for (const row of table.querySelectorAll<HTMLTableRowElement>(
            "tbody tr"
          )) {
            if (row.cells.length !== heads.length) continue;
            for (const [at, cell] of [...row.cells].entries()) {
              const text = document
                .createTreeWalker(cell, NodeFilter.SHOW_TEXT)
                .nextNode();
              const said = text?.nodeValue ?? "";
              if (text === null || /^\d+$/u.test(said)) continue;
              if (
                new RegExp(named, "u").test(heads[at]?.textContent.trim() ?? "")
              )
                text.nodeValue = name;
              else if (/^\d[\d.]*,\d\d\s(?:TL|₺)/u.test(said))
                text.nodeValue = said.replace(
                  /^\d[\d.]*,\d\d/u,
                  "1.234.567,89"
                );
            }
          }
        }
      },
      { name: NAME, named: NAMED }
    );

for (const kind of ["Kurs", "Site yönetimi"])
  test(`${kind}: every list and record shows its amounts beside long names`, async () => {
    test.setTimeout(15 * 60_000);
    const { app, page } = await launchHost();
    page.setDefaultTimeout(8_000);
    await passFirstStart(page, {
      company: "Demir Ticaret",
      isSample: true,
      kind,
    });
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 720);
    });
    const content = onView(page);
    const cut = new Set<string>();
    let tables = 0;
    const look = async (where: string): Promise<void> => {
      await page.waitForTimeout(400);
      tables += await content.getByRole("table").count();
      await fill(page);
      // The names of an account's statement wrap from app-kit 8.40.1 on: measured here with it.
      for (const column of await cutMoney(page))
        if (!column.startsWith("Hesap dökümü › "))
          cut.add(`${where}: ${column}`);
    };
    const tabs = async (): Promise<string[]> =>
      (await content.getByRole("tab").allInnerTexts()).map((name) =>
        name.replace(/\s*\d+$/u, "").trim()
      );
    const press = (name: string): Promise<void> =>
      content.getByRole("tab", { name }).first().click();
    const items = (
      await page
        .locator("nav a")
        .filter({ visible: true })
        .evaluateAll((all) =>
          all
            .filter((item) => item.getBoundingClientRect().right <= 260)
            .map((item) => item.textContent.replace(/\d+$/u, "").trim())
        )
    ).filter((name) => !["", "Bugün", "Raporlar", "Ayarlar"].includes(name));
    for (const item of new Set(items)) {
      const go = async (list: string): Promise<void> => {
        await page.getByRole("link", { name: item }).first().click();
        if (list !== "") await press(list);
        await page.waitForTimeout(300);
      };
      await go("");
      // "Yardım" is no page: it opens over the one on view.
      if ((await page.getByRole("dialog").count()) > 0) {
        await page.keyboard.press("Escape");
        continue;
      }
      const lists = await tabs();
      for (const list of lists.length === 0 ? [""] : lists) {
        await go(list);
        await look(`${item} › ${list}`);
        const heading = await content.getByRole("heading").first().innerText();
        const plain = content
          .getByRole("table")
          .first()
          .locator("tbody tr")
          .first()
          .getByRole("cell")
          .filter({ hasNot: page.locator("a, button, [data-ui-cell-stop]") });
        if ((await plain.count()) === 0) continue;
        await plain.first().click();
        await page.waitForTimeout(500);
        if ((await page.getByRole("dialog").count()) > 0) {
          await page.keyboard.press("Escape");
          continue;
        }
        const opened = await content.getByRole("heading").first().innerText();
        if (opened === heading) continue;
        await look(`${item} › ${list} › ${opened}`);
        for (const part of await tabs()) {
          await press(part);
          await look(`${item} › ${list} › ${opened} › ${part}`);
        }
      }
    }
    await app.close();
    expect(tables).toBeGreaterThan(15);
    expect([...cut]).toEqual([]);
  });

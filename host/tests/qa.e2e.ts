// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The engine adds its screens, dialogs and tasks (program-docs ux/) here.
import { join } from "node:path";

import {
  assertQaPassed,
  DEFAULT_ALLOW,
  defineQa,
  electronHooks,
  runQa,
} from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import { test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { PROGRAM } from "../program";
import { menu, more as under, openRow, settings } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

/** qa hands its structural page; the program's page is Playwright's. */
const asPage = (page: QaPage): Page => page as unknown as Page;

const section = (name: string) => ({
  name: `Ayarlar: ${name}`,
  open: (page: QaPage) => settings(asPage(page), name),
});

const click = (page: Page, name: string | RegExp) =>
  page
    .getByRole("button", { name, exact: typeof name === "string" })
    .first()
    .click();
const tab = (page: Page, name: RegExp) =>
  page.getByRole("tab", { name }).click();
/** Opens the page of the row with `text` in the list of a menu item, on its tab if named. */
const opening =
  (item: string, text: RegExp, listTab?: RegExp) =>
  async (qaPage: QaPage): Promise<void> => {
    const page = asPage(qaPage);
    await menu(page, item);
    if (listTab !== undefined) await tab(page, listTab);
    await openRow(page, text);
  };
const dialog = (name: string, ...steps: readonly string[]) => ({
  name,
  open: async (qaPage: QaPage): Promise<void> => {
    const page = asPage(qaPage);
    const [first = name, item] = steps;
    await click(page, first);
    if (item !== undefined)
      await page.getByRole("menuitem", { name: item, exact: true }).click();
  },
});
/** A dialog under the record's "Diğer işlemler". */
const more = (name: string) => dialog(name, "Diğer işlemler", name);

type Kind = "Kurs" | "Site yönetimi";

const report = (name: string) => ({
  name: `Rapor: ${name}`,
  open: async (page: QaPage) => {
    await menu(asPage(page), "Raporlar");
    await click(asPage(page), new RegExp(`^${name}`));
  },
});
/** Ayarlar's sections, each with the dialogs its buttons open. */
const sections = (list: readonly (readonly string[])[]) =>
  list.map(([name = "", ...dialogs]) => ({
    ...section(name),
    dialogs: dialogs.map((each) => dialog(each)),
  }));
const SHARED = [
  ["Firma"],
  ["Hizmetler", "Hizmet ekle"],
  ["Ücretler ve gecikme", "Ücret kalemi ekle", "Gecikme kuralı ekle"],
  ["İndirimler", "İndirim ekle"],
  ["Belge türleri", "Belge türü ekle"],
  ["Mesaj metinleri"],
  ["İçe ve dışa aktarma"],
  ["Örnek veri"],
  ["Yedekleme"],
  ["Lisans"],
];

/** A course's screens. */
const COURSE = [
  { name: "Bugün", open: { menu: "Bugün" }, dialogs: [dialog("Yeni öğrenci")] },
  {
    name: "Öğrenciler",
    open: { menu: "Öğrenciler" },
    tabs: ["Aktif", "Borçlu", "Belgesi eksik", "Ayrılan", "Tümü"],
    dialogs: [dialog("Yeni öğrenci")],
  },
  {
    name: "Öğrenci",
    open: opening("Öğrenciler", /Ada Şahin/),
    tabs: ["Özet", "Gruplar", "Hesap", "Belgeler"],
    dialogs: [
      more("Yakın ekle"),
      more("Hatırlatma ekle"),
      more("Aynı kişiyi birleştir"),
      more("Öğrenciyi sil"),
    ],
  },
  {
    name: "Borçlu öğrenci",
    open: opening("Öğrenciler", /Selin Arslan.*borçlu/),
    dialogs: [more("Aynı kişiyi birleştir")],
  },
  {
    name: "Aileler ve borçlar",
    open: async (page: QaPage) => {
      await menu(asPage(page), "Öğrenciler");
      await under(asPage(page), "Aileler ve borçlar");
    },
    tabs: ["Gecikmiş", "Borçlu", "Tümü"],
    dialogs: [dialog("Yeni aile")],
  },
  {
    name: "Aile",
    open: async (page: QaPage) => {
      await menu(asPage(page), "Öğrenciler");
      await under(asPage(page), "Aileler ve borçlar");
      await openRow(asPage(page), /Şahin Ailesi/);
    },
    dialogs: [
      more("Düzenle"),
      more("Fatura bilgileri"),
      more("Önceki borcunu yaz"),
    ],
  },
  {
    name: "Yerler",
    open: { menu: "Yerler" },
    tabs: ["Borçlu", "Kiracılı", "Boş", "Tümü"],
    dialogs: [dialog("Yeni yer")],
  },
  {
    name: "Gruplar",
    open: { menu: "Gruplar" },
    tabs: ["Açık", "Açılacak", "Kapandı", "Tümü"],
    dialogs: [dialog("Yeni grup")],
  },
  {
    name: "Grup",
    open: opening("Gruplar", /Cumartesi sabah/),
    tabs: ["Öğrenciler", "Bilgiler"],
    dialogs: [dialog("Öğrenci ekle"), more("Düzenle"), more("Grubu sil")],
  },
  { name: "Raporlar", open: { menu: "Raporlar" } },
  ...["Grup doluluğu", "Süresi yaklaşan belgeler"].map(report),
  {
    name: "Hizmet",
    open: async (page: QaPage) => {
      await settings(asPage(page), "Hizmetler");
      await openRow(asPage(page), /10 derslik birebir/);
    },
  },
  {
    name: "İçe aktarma",
    open: async (page: QaPage) => {
      await settings(asPage(page), "İçe ve dışa aktarma");
      await click(asPage(page), "İçe aktarmayı başlat");
    },
  },
  ...sections([
    ["Eğitmenler", "Eğitmen ekle"],
    ["Dönemler ve seviyeler", "Dönem ekle", "Seviye ekle"],
    ["Branşlar", "Branş ekle"],
    ...SHARED,
  ]),
];

/** A building's: the screens that its words and its flats make different. */
const BUILDING = [
  { name: "Site: Bugün", open: { menu: "Bugün" } },
  {
    name: "Site: Daireler",
    open: { menu: "Daireler" },
    tabs: ["Borçlu", "Kiracılı", "Boş", "Tümü"],
    dialogs: [dialog("Yeni daire")],
  },
  {
    name: "Site: Daire",
    open: opening("Daireler", /Nermin Aydın/),
    dialogs: [
      dialog("Kiracı değiştir"),
      more("Malik değiştir"),
      more("Başka daire için taşı"),
      more("Düzenle"),
    ],
  },
  {
    name: "Site: Boş daire",
    open: opening("Daireler", /A Blok.*3/, /^Boş/),
    dialogs: [dialog("Malik ekle")],
  },
  {
    name: "Site: Sakinler",
    open: { menu: "Sakinler" },
    tabs: ["Aktif", "Borçlu", "Belgesi eksik", "Ayrılan", "Tümü"],
    dialogs: [dialog("Yeni sakin")],
  },
  {
    name: "Site: Kiracı",
    open: opening("Sakinler", /Tolga Er/),
    tabs: ["Özet", "Hesap", "Belgeler"],
  },
  {
    name: "Site: Daire borcu",
    open: async (page: QaPage) => {
      await menu(asPage(page), "Sakinler");
      await under(asPage(page), "Aileler ve borçlar");
      await openRow(asPage(page), /A Blok/);
    },
    dialogs: [more("Aidat ihtarı")],
  },
  { name: "Site: Raporlar", open: { menu: "Raporlar" } },
];

const ROUTES = { Kurs: COURSE, "Site yönetimi": BUILDING };

/** The number on a member's own card (qa's word for a part or a service is another thing). */
const allow = [...DEFAULT_ALLOW, "Kart no", "Kart bas"];

/** Where a link lands that is not named after its page: a reminder's person, a flat's own account. */
const TARGETS = {
  "Deneme sınavı sonucunu konuş": "Öğrenciler",
  "2.400,00 TL borçlu": "Sakinler",
  "Hesabı kapalı": "Sakinler",
};

const app = (host: Parameters<typeof electronHooks>[0]) => ({
  name: PROGRAM.name,
  surface: "desktop" as const,
  ...electronHooks(host),
});

for (const kind of ["Kurs", "Site yönetimi"] as const satisfies Kind[]) {
  test(`QA gates: ${kind}`, async () => {
    test.setTimeout(30 * 60_000);
    const { app: host, page } = await launchHost();
    await passFirstStart(page, {
      company: "Demir Ticaret",
      isSample: true,
      kind,
    });
    const report = await runQa(
      page,
      defineQa({ app: app(host), allow, routes: ROUTES[kind] }),
      {
        out: join(import.meta.dirname, `../qa-report/${kind}`),
        checks: ["tour"],
      }
    );
    await host.close();
    assertQaPassed(report);
  });

  // Every button of every screen, a few screens at a time: pressing them changes the data, so each
  // group starts on a sample of its own. What a button does depends on neither theme nor size.
  const GROUP = 5;
  for (let from = 0; from < ROUTES[kind].length; from += GROUP) {
    const group = ROUTES[kind].slice(from, from + GROUP);
    test(`QA buttons: ${group.map(({ name }) => name).join(", ")}`, async () => {
      test.setTimeout(30 * 60_000);
      const { app: host, page } = await launchHost();
      await passFirstStart(page, {
        company: "Demir Ticaret",
        isSample: true,
        kind,
      });
      const report = await runQa(
        page,
        defineQa({
          app: app(host),
          allow,
          routes: group,
          targets: TARGETS,
          viewports: [{ width: 1280, height: 800 }],
          themes: ["light"],
        }),
        {
          out: join(
            import.meta.dirname,
            `../qa-report/buttons-${kind}-${from / GROUP}`
          ),
          checks: ["buttons"],
        }
      );
      await host.close();
      assertQaPassed(report);
    });
  }
}

test("QA gates of the read-only program", async () => {
  test.setTimeout(30 * 60_000);
  const { app: host, page } = await launchReadOnlyHost("Demir Ticaret");
  const report = await runQa(
    page,
    defineQa({
      app: app(host),
      allow,
      // No dialog and no import opens: the ways in are greyed.
      routes: COURSE.filter(({ name }) => name !== "İçe aktarma").map(
        (route) => ({ ...route, dialogs: [] })
      ),
    }),
    {
      out: join(import.meta.dirname, "../qa-report/read-only"),
      // Its buttons are the shell test's: which are greyed, which stay open.
      checks: ["tour"],
    }
  );
  await host.close();
  assertQaPassed(report);
});

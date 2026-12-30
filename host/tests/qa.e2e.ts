// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The engine adds its screens, dialogs and tasks (program-docs ux/) here.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  assertQaPassed,
  DEFAULT_ALLOW,
  defineQa,
  electronHooks,
  engineOf,
  keepScreenList,
  runQa,
} from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { formatMoney, todayIso } from "@handijitcom/app-kit";
import { addDays } from "@handijitcom/date";

import { PROGRAM } from "../program";
import { pressedOf, titleOf } from "./buttons";
import {
  answerDialogs,
  closeTabs,
  menu as press,
  more as under,
  openRow,
  settings,
} from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

/** The engine's own folder, and the folder of the runs' reports. */
const ROOT = join(import.meta.dirname, "../..");
const REPORTS_FOLDER = join(import.meta.dirname, "../qa-report");
const ENGINE = engineOf(ROOT);

/** qa hands its structural page; the program's page is Playwright's. */
const asPage = (page: QaPage): Page => page as unknown as Page;

/** A menu item; a screen left with something entered on it (a chosen file) asks first. */
const menu = async (page: Page, item: string): Promise<void> => {
  await press(page, item);
  // The question is drawn a frame after the press.
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done))
      )
  );
  const leave = page.getByRole("button", { name: "Sil ve çık" });
  if (await leave.isVisible()) await leave.click();
};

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
/** Ayarlar is app-kit's closed list. */
const SETTINGS = [
  "Firma",
  "Belge seçenekleri",
  "Cihazlar",
  "Mesaj metinleri",
  "İçe ve dışa aktarma",
  "Yedekleme",
  "Örnek veri",
  "Lisans",
].map(section);

/** A small list or the rules of a page: its tab, with the dialog its button opens. */
const listTab = (
  item: string,
  name: string,
  ...dialogs: readonly string[]
) => ({
  name: `${item}: ${name}`,
  open: async (qaPage: QaPage): Promise<void> => {
    await menu(asPage(qaPage), item);
    await tab(asPage(qaPage), new RegExp(`^${name}`));
  },
  dialogs: dialogs.map((each) => dialog(each)),
});
/** A screen under a list's "Diğer işlemler". */
const behind = (item: string, name: string) => ({
  name,
  open: async (qaPage: QaPage): Promise<void> => {
    await menu(asPage(qaPage), item);
    await under(asPage(qaPage), name);
  },
});

/** A button of a list's own page, under its tab if named, that opens a screen. */
const pressing = (
  name: string,
  item: string,
  press: string,
  under?: RegExp
) => ({
  name,
  open: async (qaPage: QaPage): Promise<void> => {
    const page = asPage(qaPage);
    await menu(page, item);
    if (under !== undefined) await tab(page, under);
    await click(page, press);
  },
});
/** A dialog behind a tab of the open record: the tab first, then its button. */
const within = (record: RegExp, press: string | RegExp, name: string) => ({
  name,
  open: async (qaPage: QaPage): Promise<void> => {
    await tab(asPage(qaPage), record);
    await click(asPage(qaPage), press);
  },
});

const DUES_TABS = ["Vadesi gelen", "Gecikmiş", "Tümü"];
const MONEY = (dues: string) => [
  {
    name: dues,
    open: { menu: dues },
    tabs: DUES_TABS,
    dialogs: [dialog("Tahsil et")],
  },
  listTab(dues, "Aileler", "Yeni aile"),
  listTab(dues, "Kurallar", "Yeni gecikme kuralı"),
  pressing("Toplu aidat", dues, "Toplu aidat"),
  behind(dues, "Gecikme bedeli uygula"),
  {
    ...behind(dues, "Faturalar"),
    tabs: ["Taslak", "e-Belgesi girilmemiş", "Tümü"],
  },
  {
    ...behind(dues, "Banka ekstresi"),
    tabs: ["Bekleyen", "Eşleşen", "Dışarıda bırakılan", "Tümü"],
  },
  {
    name: "Ekstre yükle",
    open: async (qaPage: QaPage): Promise<void> => {
      await menu(asPage(qaPage), dues);
      await under(asPage(qaPage), "Banka ekstresi");
      await click(asPage(qaPage), "Ekstre yükle");
    },
  },
  listTab("Kasa ve giderler", "Giderler", "Gider ekle"),
  listTab("Kasa ve giderler", "Teminatlar", "Teminat al"),
  listTab("Kasa ve giderler", "Gün sonları"),
  listTab("Kasa ve giderler", "Kasa ve bankalar", "Kasa ya da banka ekle"),
  listTab("Kasa ve giderler", "Gider kalemleri", "Yeni gider kalemi"),
  behind("Kasa ve giderler", "Gün sonu"),
  {
    name: "Hizmetler",
    open: { menu: "Hizmetler" },
    tabs: ["Satışta", "Tümü"],
    dialogs: [dialog("Yeni hizmet")],
  },
  listTab("Hizmetler", "İndirimler", "Yeni indirim"),
  listTab("Hizmetler", "Ücret kalemleri", "Yeni ücret kalemi"),
  {
    name: "Eğitmenler",
    open: { menu: "Eğitmenler" },
    tabs: ["Çalışan", "Ayrılan", "Tümü"],
    dialogs: [dialog("Yeni eğitmen")],
  },
  listTab("Eğitmenler", "Branşlar", "Yeni branş"),
];

/** The boards: what a club and a building share. */
const ASSEMBLY = [
  {
    name: "Toplantılar",
    open: { menu: "Toplantılar ve kararlar" },
    tabs: ["Planlanan", "Yapılan", "Karar defteri"],
    dialogs: [dialog("Yeni toplantı")],
  },
];

/**
 * The day's page. One who is late is named on it and their name opens the day's flow, not their own
 * page; who is late follows the hour the test runs at. On every other screen the name is the person's.
 */
const late = new Set<string>();
const forgetLate = (): void => {
  for (const name of late) delete TARGETS[name];
  late.clear();
};
const TODAY = {
  name: "Bugün",
  open: async (qaPage: QaPage): Promise<void> => {
    const page = asPage(qaPage);
    await menu(page, "Bugün");
    await page.locator(".hd-home__tile").first().waitFor();
    const rows = page
      .locator(".hd-home__row")
      .filter({ hasText: "bekleniyordu" });
    for (const name of await rows
      .locator(".hd-home__row-title")
      .allInnerTexts()) {
      late.add(name);
      TARGETS[name] = "Günün akışı";
    }
  },
};

/** The page each figure under the page opens; its button is named with the amount, which changes. */
const FIGURES: Record<string, string> = {
  Bugünkü: "Yoklama",
  Alacak: "Borçlar ve tahsilat",
  Gecikmiş: "Borçlar ve tahsilat",
  Kasa: "Kasa ve giderler",
  Banka: "Kasa ve giderler",
};
const nameFigures = async (page: Page): Promise<void> => {
  const figures = page
    .locator(".hd-status-bar button")
    .filter({ visible: true });
  for (const said of await figures.allInnerTexts()) {
    const label = said.replace(/\s+/gu, " ").trim();
    const opened = FIGURES[label.split(" ")[0] ?? ""];
    if (opened !== undefined) TARGETS[label] = opened;
  }
};

/** A course's screens. */
const COURSE = [
  TODAY,
  {
    name: "Öğrenciler",
    open: { menu: "Öğrenciler" },
    tabs: ["Aktif", "Borçlu", "Belgesi eksik", "Ayrılan", "Tümü"],
    dialogs: [dialog("Yeni öğrenci")],
  },
  listTab("Öğrenciler", "Belge türleri", "Yeni belge türü"),
  {
    name: "Öğrenci",
    open: opening("Öğrenciler", /Ada Şahin/),
    tabs: [
      "Özet",
      "Gruplar",
      "Kayıtlar",
      "Yoklama",
      "Girişler",
      "Günlük",
      "Karneler",
      "Denemeler",
      "Malzeme",
      "Hesap",
      "Belgeler",
    ],
    dialogs: [
      more("Yakın ekle"),
      more("Hatırlatma ekle"),
      more("Aynı kişiyi birleştir"),
      more("Öğrenciyi sil"),
      more("Kart bas"),
      more("Sertifika bas"),
      within(/^Denemeler/, "Hedef yaz", "Hedef yaz"),
      within(/^Malzeme/, "Malzeme ver", "Malzeme ver"),
      within(/^Malzeme/, "Teslim al", "Malzeme teslim al"),
    ],
  },
  {
    name: "Borçlu öğrenci",
    open: opening("Öğrenciler", /Selin Arslan.*borçlu/),
    dialogs: [dialog("Tahsil et"), more("Aynı kişiyi birleştir")],
  },
  {
    name: "Kayıtlar",
    open: { menu: "Kayıtlar" },
    tabs: [
      "Sürüyor",
      "Bitmek üzere",
      "Hakkı azalan",
      "Dondurulmuş",
      "Bitti",
      "Tümü",
      "Kurallar",
    ],
  },
  {
    name: "Kayıt",
    open: opening("Kayıtlar", /Ada Şahin/),
    tabs: ["Özet", "Dondurma ve değişiklikler"],
    dialogs: [more("Dondur"), more("Uzat"), more("İptal ve iade")],
  },
  {
    name: "Hak paketi kaydı",
    open: opening("Kayıtlar", /Deniz Aksoy.*birebir/),
    dialogs: [more("Hak ekle"), more("İptal ve iade")],
  },
  {
    name: "Yeni kayıt",
    open: async (qaPage: QaPage): Promise<void> => {
      await menu(asPage(qaPage), "Kayıtlar");
      await click(asPage(qaPage), "Yeni kayıt");
    },
  },
  {
    name: "Adaylar",
    open: { menu: "Adaylar" },
    tabs: [
      "Yeni",
      "Görüşüldü",
      "Deneme dersi",
      "Kayıp",
      "Tümü",
      "Bekleme listesi",
      "Kurallar",
    ],
    dialogs: [
      dialog("Yeni aday"),
      dialog("Deneme dersi ver"),
      dialog("Kayıp aday", "Kayıp"),
    ],
  },
  {
    name: "Yerler",
    open: { menu: "Yerler" },
    tabs: ["Borçlu", "Kiracılı", "Boş", "Tümü"],
    dialogs: [dialog("Yeni yer")],
  },
  {
    name: "Ders programı",
    open: { menu: "Ders programı" },
    dialogs: [dialog("Seri oluştur"), dialog("Tek ders ekle")],
  },
  {
    name: "Yoklama",
    open: { menu: "Yoklama" },
    tabs: ["Bugün", "Kapanmamış", "Tümü", "Telafi bekleyenler"],
    dialogs: [dialog("Föy yazdır")],
  },
  listTab("Yoklama", "Kurallar"),
  {
    name: "Ders",
    open: opening("Yoklama", /Cumartesi sabah/),
    dialogs: [
      more("Kişi ekle"),
      more("Dersi değiştir"),
      more("Dersi iptal et"),
    ],
  },
  behind("Yoklama", "Föyden gir"),
  {
    name: "Gruplar",
    open: { menu: "Gruplar" },
    tabs: ["Açık", "Açılacak", "Kapandı", "Tümü"],
    dialogs: [dialog("Yeni grup")],
  },
  listTab("Gruplar", "Dönemler", "Yeni dönem"),
  listTab("Gruplar", "Seviyeler", "Yeni seviye"),
  {
    name: "Grup",
    open: opening("Gruplar", /Cumartesi sabah/),
    tabs: ["Öğrenciler", "Bilgiler"],
    dialogs: [dialog("Öğrenci ekle"), more("Düzenle"), more("Grubu sil")],
  },
  behind("Gruplar", "Dönemi kapat"),
  {
    name: "Günün akışı",
    open: { menu: "Günün akışı" },
    tabs: ["Bekleniyor", "Geç kaldı", "Geldi", "Teslim edildi", "Gelmedi"],
    dialogs: [
      within(/^Geldi/, "Başkası aldı", "Teslim et"),
      within(/^Geldi/, "Saati düzelt", "Saati düzelt"),
    ],
  },
  listTab("Günün akışı", "Servis güzergâhları", "Yeni güzergâh"),
  listTab("Günün akışı", "Kurallar"),
  {
    name: "Güzergâh",
    open: opening("Günün akışı", /Moda servisi/, /^Servis güzergâhları/),
    tabs: ["Biniş", "Yolcular", "Duraklar"],
    dialogs: [
      more("Yolcu ekle"),
      more("Düzenle"),
      more("Güzergâhı sil"),
      within(/^Yolcular/, "Durağı değiştir", "Durağı değiştir"),
    ],
  },
  {
    name: "Günlük kayıt",
    open: { menu: "Günlük kayıt" },
    dialogs: [dialog("Veli özeti")],
  },
  {
    name: "Değerlendirme",
    open: { menu: "Değerlendirme" },
    tabs: ["Karneler", "Sertifikalar"],
    dialogs: [within(/^Sertifikalar/, "Sertifika ver", "Sertifika ver")],
  },
  listTab("Değerlendirme", "Şablonlar", "Yeni şablon"),
  pressing("Not gir", "Değerlendirme", "Not gir"),
  {
    name: "Denemeler",
    open: { menu: "Denemeler" },
    tabs: ["Bu dönem", "Tümü"],
    dialogs: [dialog("Yeni deneme")],
  },
  listTab("Denemeler", "Kurallar"),
  {
    name: "Deneme",
    open: opening("Denemeler", /TYT Deneme 2/),
    tabs: ["Sonuçlar", "Konu eksikleri", "Etüt grubu önerisi", "Rehberlik"],
    dialogs: [
      more("Elle sonuç gir"),
      more("Düzenle"),
      more("Denemeyi sil"),
      within(/^Rehberlik/, "Hatırlatma ekle", "Görüşme hatırlatması"),
    ],
  },
  {
    name: "Cevaplar ve konular",
    open: async (qaPage: QaPage): Promise<void> => {
      await opening("Denemeler", /TYT Deneme 2/)(qaPage);
      await under(asPage(qaPage), "Cevaplar ve konular");
    },
  },
  {
    name: "Giriş",
    open: { menu: "Giriş" },
    tabs: ["Giriş ekranı", "Bugünkü girişler", "Reddedilen", "Tümü"],
    dialogs: [within(/^Bugünkü girişler/, "Geri al", "Geçişi geri al")],
  },
  listTab("Giriş", "Kurallar"),
  {
    name: "Maçlar",
    open: { menu: "Maçlar" },
    tabs: ["Yaklaşan", "Oynandı", "Tümü"],
    dialogs: [dialog("Yeni maç")],
  },
  {
    name: "Maç",
    open: opening("Maçlar", /Yıldız Spor/),
    tabs: ["Kadro ve davet", "Kafile", "Masraflar ve bütçe"],
    dialogs: [
      dialog("Başka birini ekle"),
      within(/^Masraflar/, "Masraf ekle", "Masraf ekle"),
      more("Düzenle"),
      more("Sil"),
    ],
  },
  ...ASSEMBLY,
  listTab("Toplantılar ve kararlar", "Kurallar"),
  {
    name: "Toplantı",
    open: opening("Toplantılar ve kararlar", /Yönetim kurulu/, /^Yapılan/),
    tabs: ["Gündem ve kararlar", "Kurul üyeleri", "Çağrı"],
    dialogs: [dialog("Karar ekle"), dialog("Kararı iptal et", "İptal et")],
  },
  {
    name: "Sponsorlar",
    open: { menu: "Sponsorlar" },
    tabs: ["Etkin", "Bitecek", "Biten", "Tümü"],
    dialogs: [dialog("Yeni sözleşme")],
  },
  {
    name: "Sponsor",
    open: opening("Sponsorlar", /Marmara Un/),
    tabs: ["Sözleşme", "Haklar", "Ödemeler", "Dosyalar"],
    dialogs: [
      more("Düzenle"),
      more("Yenile"),
      more("Firma bilgilerini düzenle"),
      more("Sonlandır"),
      within(/^Ödemeler/, "Geri al", "Bedeli geri al"),
    ],
  },
  {
    name: "Malzeme",
    open: { menu: "Malzeme" },
    tabs: ["Dağıtılan", "Geri alınacak", "Tümü"],
    dialogs: [
      dialog("Malzeme ver"),
      dialog("Teslim al"),
      more("Toplu malzeme dağıt"),
    ],
  },
  listTab("Malzeme", "Malzeme ve bedenler", "Yeni malzeme"),
  listTab("Eğitmenler", "Kurallar", "Yeni ücret kuralı"),
  pressing("Hakediş", "Eğitmenler", "Ayın hakedişini hesapla", /^Hakediş/),
  ...MONEY("Borçlar ve tahsilat"),
  {
    name: "Aile",
    open: opening("Borçlar ve tahsilat", /Şahin Ailesi/, /^Aileler/),
    dialogs: [
      dialog("Tahsil et"),
      more("Düzenle"),
      more("Fatura bilgileri"),
      more("Önceki borcunu yaz"),
      more("Borç yaz"),
    ],
  },
  {
    name: "Hizmet",
    open: opening("Hizmetler", /10 derslik birebir/),
  },
  { name: "Raporlar", open: { menu: "Raporlar" } },
  ...[
    "Grup doluluğu",
    "Süresi yaklaşan belgeler",
    "İşlem günlüğü",
    "Giriş sayıları ve yoğun saatler",
    "Geç varış ve teslim",
    "Konu eksikleri",
    "Dağıtılan malzemeler",
  ].map(report),
  {
    name: "İçe aktarma",
    open: async (page: QaPage) => {
      await settings(asPage(page), "İçe ve dışa aktarma");
      await click(asPage(page), "İçe aktarmayı başlat");
    },
  },
  ...SETTINGS,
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
    tabs: ["Özet", "Sakinler", "Hesap", "Arızalar"],
    dialogs: [
      more("Kiracı değiştir"),
      more("Malik değiştir"),
      more("Başka daire için taşı"),
      more("Düzenle"),
    ],
  },
  {
    name: "Site: Boş daire",
    open: opening("Daireler", /A Blok.*3/, /^Boş/),
    dialogs: [more("Kiracı ekle")],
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
    tabs: ["Özet", "Kayıtlar", "Hesap", "Belgeler"],
  },
  {
    name: "Site: Kayıtlar",
    open: { menu: "Kayıtlar" },
    tabs: ["Sürüyor", "Bitmek üzere", "Bitti", "Tümü"],
    dialogs: [
      dialog("Dairelere aidat başlat"),
      {
        name: "Dairelere aidat başlat: daireler",
        open: async (qaPage: QaPage): Promise<void> => {
          const page = asPage(qaPage);
          await click(page, "Dairelere aidat başlat");
          const form = page.getByRole("dialog");
          await form.getByRole("combobox").first().click();
          await page.getByRole("option", { name: "Aylık aidat" }).click();
          await form.getByText("İndirim (%)").first().waitFor();
        },
      },
    ],
  },
  {
    name: "Site: Aidat kaydı",
    open: opening("Kayıtlar", /Orhan Çelik/),
    tabs: ["Özet", "Değişiklikler"],
    dialogs: [more("Yenile"), more("İptal ve iade")],
  },
  {
    name: "Site: Borçlar",
    open: { menu: "Borçlar ve tahsilat" },
    tabs: DUES_TABS,
  },
  {
    name: "Site: Daire borcu",
    open: opening("Borçlar ve tahsilat", /A Blok/, /^Gecikmiş/),
    dialogs: [more("Aidat ihtarı")],
  },
  {
    name: "Site: Hukuki takip",
    open: opening("Borçlar ve tahsilat", /Tolga Er/, /^Hukuki takipte/),
    dialogs: [dialog("Hukuki takibi güncelle", "Güncelle")],
  },
  listTab("Borçlar ve tahsilat", "Hukuki takipte"),
  behind("Borçlar ve tahsilat", "Fon için para iste"),
  {
    name: "Ziyaretçiler",
    open: { menu: "Ziyaretçiler" },
    tabs: ["İçeride", "Bugün", "Tümü"],
    dialogs: [dialog("Yeni ziyaretçi")],
  },
  listTab("Kasa ve giderler", "Dağıtılmadı"),
  listTab("Kasa ve giderler", "Dağıtılan"),
  listTab("Kasa ve giderler", "Fonlar", "Yeni fon"),
  listTab("Kasa ve giderler", "Dağıtım anahtarları", "Yeni dağıtım anahtarı"),
  {
    name: "Fon",
    open: opening("Kasa ve giderler", /Çatı yenileme/, /^Fonlar/),
    dialogs: [more("Düzenle"), more("Fonu sil")],
  },
  behind("Kasa ve giderler", "Gider dağıt"),
  {
    ...behind("Kasa ve giderler", "Sayaç okuma"),
    dialogs: [dialog("Sayaç değişti")],
  },
  listTab("Kasa ve giderler", "Bütçe"),
  {
    name: "Arıza ve bakım",
    open: { menu: "Arıza ve bakım" },
    tabs: ["Açık", "Atandı", "Kapandı", "Tümü"],
    dialogs: [dialog("Yeni arıza")],
  },
  listTab("Arıza ve bakım", "Yaklaşan bakım", "Yeni bakım planı"),
  {
    ...listTab("Arıza ve bakım", "Bakım planları", "Yeni bakım planı"),
    dialogs: [
      dialog("Yeni bakım planı"),
      dialog("Bakım yapıldı", "Yapıldı"),
      dialog("Bakım geçmişi", "Geçmiş"),
    ],
  },
  listTab("Arıza ve bakım", "Arıza türleri", "Yeni arıza türü"),
  {
    name: "Açık arıza",
    open: opening("Arıza ve bakım", /Giriş kapısı/),
    dialogs: [
      dialog("Ata"),
      more("Atamadan kapat"),
      more("Düzenle"),
      more("Arızayı iptal et"),
      more("Arızayı sil"),
    ],
  },
  {
    name: "Kapanmış arıza",
    open: opening("Arıza ve bakım", /Mutfak gideri/, /^Kapandı/),
    dialogs: [more("Yeniden aç")],
  },
  {
    name: "Firmalar",
    open: { menu: "Firmalar" },
    tabs: ["Etkin", "Bitecek", "Biten", "Tümü"],
    dialogs: [dialog("Yeni sözleşme")],
  },
  {
    name: "Firma",
    open: opening("Firmalar", /Yükseliş Asansör/),
    tabs: ["Sözleşme", "Kapsam", "Dosyalar"],
    dialogs: [dialog("Yenile"), more("Sonlandır")],
  },
  ...ASSEMBLY,
  {
    name: "Genel kurul",
    open: opening("Toplantılar ve kararlar", /Genel kurul/),
    tabs: ["Gündem ve kararlar", "Hazirun", "Çağrı"],
    dialogs: [
      within(/^Çağrı/, "Hepsini çağrıldı say", "Hepsi çağrıldı"),
      more("Düzenle"),
      more("Toplantıyı iptal et"),
      more("Sil"),
    ],
  },
  { name: "Site: Raporlar", open: { menu: "Raporlar" } },
  ...["Devir teslim raporu", "Bütçe ve gerçekleşen", "Fon durumu"].map(report),
];

const ROUTES = { Kurs: COURSE, "Site yönetimi": BUILDING };

/**
 * The number on a member's own card (qa's word for a part or a service is another thing), and a
 * bank account's own number.
 */
const allow = [
  ...DEFAULT_ALLOW,
  "Kart no",
  "Kart bas",
  /^Kart · /u,
  // The member's own card at the door, and a card as a way to pay.
  "Kartı okutun",
  "Kart, ad ya da telefon",
  "Kartı yanında değilse",
  "Aynı kart kaç saniye sonra yeniden okunsun",
  "Üst üste okutulan kart ikinci kez sayılmaz.",
  "Kart (TL)",
  "Hesap numarası",
];

/** Where a link lands that is not named after its page: a reminder's person, a flat's own account. */
const TARGETS: Record<string, string> = {
  "Deneme sınavı sonucunu konuş": "Öğrenciler",
  "Borç yok": "Borçlar ve tahsilat",
  "Mutfak gideri tıkalı.": "Arıza ve bakım",
  "Cumartesi sabah: yer boşaldı": "Adaylar",
  // Whatever the number is by then: it follows the day and what was pressed before.
  ...Object.fromEntries(
    Array.from({ length: 100 }, (_, count) => [
      `Geç kalan ${String(count)} Listeyi gör →`,
      "Günün akışı",
    ])
  ),
  ...Object.fromEntries(
    Array.from({ length: 100 }, (_, count) => [
      `Gelmeyen ${String(count)} Listeyi gör →`,
      "Günün akışı",
    ])
  ),
  ...Object.fromEntries(
    ["kaydın bitmesine bir haftadan az kaldı", "kaydın hakkı azaldı"].flatMap(
      (line) =>
        Array.from({ length: 100 }, (_, count) => [
          `${String(count)} ${line}`,
          "Kayıtlar",
        ])
    )
  ),
  "Kayda çevir": "Yeni kayıt",
  "Gerçekleşenle karşılaştır": "Bütçe ve gerçekleşen",
  // What a flat owes follows the month: its link opens the account in Borçlar ve tahsilat.
  ...Object.fromEntries(
    Array.from({ length: 1000 }, (_, count) => [
      `${formatMoney((count * 10_000) as never)} borçlu`,
      "Borçlar ve tahsilat",
    ])
  ),
  "Yaz dönemi bitti, kapatılmadı": "Dönem kapatma",
  "Asansör bakımı": "Arıza ve bakım",
  ...Object.fromEntries(
    Array.from({ length: 100 }, (_, count) => [
      `Açık arıza ${String(count)} Listeyi gör →`,
      "Arıza ve bakım",
    ])
  ),
  ...Object.fromEntries(
    Array.from({ length: 100 }, (_, count) => [
      `Yaklaşan bakım ${String(count)} Listeyi gör →`,
      "Arıza ve bakım",
    ])
  ),
  // A share of the month's debts, not the count of a list: it opens where the debts are.
  ...Object.fromEntries(
    ["–", ...Array.from({ length: 101 }, (_, pct) => `%${String(pct)}`)].map(
      (share) => [
        `Bu ayın tahsilatı ${share} Listeyi gör →`,
        "Borçlar ve tahsilat",
      ]
    )
  ),
  // The decision's number carries the year of its meeting, thirty days before the sample's day.
  [`Yönetim kurulu kararı ${addDays(todayIso(), -30).slice(0, 4)}/1: Yıllık bakım için üç firmadan teklif alınmasına karar verildi.`]:
    "Toplantılar ve kararlar",
};

/** The fields of the page itself: a choice from a list and one of a dialog are other things. */
const FIELDS =
  "input:not([type=checkbox], [type=radio], [type=file], [type=search], [role=combobox], [readonly]), textarea:not([readonly])";
/** Types in every field of the page and says what each holds then. */
const typeEverywhere = async (page: Page): Promise<readonly string[]> => {
  const fields = page.locator(FIELDS).filter({ visible: true });
  for (let index = 0; index < (await fields.count()); index += 1) {
    const field = fields.nth(index);
    if (!(await field.isEditable())) continue;
    const { mode, type } = await field.evaluate((each: HTMLInputElement) => ({
      mode: each.inputMode,
      type: each.type,
    }));
    await field.fill(
      type === "date"
        ? addDays(todayIso(), 3)
        : type === "time"
          ? "10:15"
          : type === "tel"
            ? "0532 111 22 33"
            : type === "number" || mode === "numeric" || mode === "decimal"
              ? "7"
              : "Deneme"
    );
    await field.blur();
  }
  return typedIn(page);
};
const typedIn = async (page: Page): Promise<readonly string[]> => {
  // What is read for it is read again when its tab comes back: that is waited for too.
  await page.waitForTimeout(400);
  await expect(page.locator("[aria-busy=true]:visible")).toHaveCount(0);
  return page
    .locator(FIELDS)
    .filter({ visible: true })
    .evaluateAll((all: HTMLInputElement[]) => all.map(({ value }) => value));
};

/** The kind whose every button and field is tried here, and the screens of another no program tries. */
const PRESSED = "Kurs";
const ONLY_HERE = ["Rapor: Devir teslim raporu", "Rapor: Fon durumu"];

/** The screens that only write: their way in is greyed while the program is read-only. */
const WRITING = [
  "İçe aktarma",
  "Yeni kayıt",
  "Föyden gir",
  "Toplu aidat",
  "Gecikme bedeli uygula",
  "Ekstre yükle",
  "Gün sonu",
  "Dönemi kapat",
  "Not gir",
  "Hakediş",
];

const app = (host: Parameters<typeof electronHooks>[0]) => ({
  name: PROGRAM.name,
  surface: "desktop" as const,
  ...electronHooks(host),
  // Each screen is looked at as it opens, not as the one before it left its tab.
  reset: (page: QaPage) => closeTabs(asPage(page)),
});

/** What a template cannot know: the names of the sample's records, and where a kind is listed. */
const importsOf = (
  enrolled: { contact: string; service: string },
  account: string
) => ({
  open: async (qaPage: QaPage): Promise<void> => {
    await settings(asPage(qaPage), "İçe ve dışa aktarma");
    await click(asPage(qaPage), "İçe aktarmayı başlat");
  },
  values: {
    "enrollment.enrollment": enrolled,
    "treasury.expense": { category: "Kira", account },
  },
  names: { "enrollment.enrollment": "contact" },
  lists: {
    "treasury.expense": async (qaPage: QaPage): Promise<void> => {
      await menu(asPage(qaPage), "Kasa ve giderler");
      await tab(asPage(qaPage), /^Giderler/);
    },
  },
  // Written money is never removed: it is reversed.
  reversed: { "treasury.expense": "Geri alındı" },
});
const IMPORTS = {
  Kurs: importsOf({ contact: "Emre Uslu", service: "Konuşma kulübü" }, "Kasa"),
  // The building's till is empty, and a till never pays what it does not hold.
  "Site yönetimi": importsOf(
    { contact: "Sevgi Arslan", service: "Aylık aidat" },
    "Ziraat Bankası"
  ),
};

/** The tables on the open page with an amount, and those whose last amount is past what is seen. */
const moneyOutOfSight = (): { count: number; cut: string[] } => {
  const cut: string[] = [];
  let count = 0;
  // "1.200,00 TL borçlu" is an amount too, whatever kind of column it stands in.
  const amount = /\d,\d{2} TL(?: \p{L}+)?$/u;
  for (const table of document.querySelectorAll<HTMLElement>(
    "table, [role=grid]"
  )) {
    if (!table.checkVisibility()) continue;
    const cells = [
      ...table.querySelectorAll<HTMLElement>("tbody td, [role=gridcell]"),
    ].filter(
      (cell) =>
        cell.className.includes("cell--money") ||
        amount.test(cell.innerText.trim())
    );
    if (cells.length === 0) continue;
    count += 1;
    let holder = table.parentElement!;
    while (
      holder !== document.body &&
      !/auto|scroll|hidden|clip/.test(getComputedStyle(holder).overflowX)
    )
      holder = holder.parentElement!;
    const edge = Math.min(
      holder.getBoundingClientRect().right,
      window.innerWidth
    );
    const over = Math.max(
      ...cells.map((cell) => {
        // The words themselves, which may run over a cell that keeps its width.
        const words = document.createRange();
        words.selectNodeContents(cell);
        const { right } = cell.getBoundingClientRect();
        const said = words.getBoundingClientRect().right;
        return Math.max(right - edge, said - edge, said - right);
      })
    );
    if (over > 1)
      cut.push(
        `${table.querySelector("thead, [role=row]")?.textContent.replace(/\s+/g, " ") ?? ""}: ${String(Math.round(over))}px`
      );
  }
  return { count, cut };
};

/** `QA_SCREENS="Ders|Grup"`: the button and typing tours of these screens alone. */
const PICKED = process.env["QA_SCREENS"]?.split("|");

for (const kind of ["Kurs", "Site yönetimi"] as const satisfies Kind[]) {
  test(`QA gates: ${kind}`, async () => {
    test.setTimeout(30 * 60_000);
    const { app: host, page, folder } = await launchHost();
    await passFirstStart(page, {
      company: "Demir Ticaret",
      isSample: true,
      kind,
    });
    // The bank's file, for the screen that asks its columns.
    const file = join(folder, "ekstre.csv");
    writeFileSync(file, "\uFEFFTarih;Açıklama;Tutar\n01.12.2026;EFT;50,00\n");
    await answerDialogs(host, { open: file, save: join(folder, "x.xlsx") });
    const report = await runQa(
      page,
      defineQa({
        app: app(host),
        engine: ENGINE,
        allow,
        routes: ROUTES[kind],
        // Every cell is edited in place or says why it is not (TASARIM section 6).
        rules: { cells: true },
      }),
      {
        out: join(REPORTS_FOLDER, kind),
        checks: ["tour"],
      }
    );
    await host.close();
    assertQaPassed(report);
  });

  test(`QA guided tours: ${kind}`, async () => {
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
        engine: ENGINE,
        allow,
        routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
        viewports: [{ width: 1280, height: 800 }],
        themes: ["light"],
        tours: {
          open: () => page.getByText("Yardım", { exact: true }).first().click(),
        },
      }),
      {
        out: join(REPORTS_FOLDER, `tours-${kind}`),
        checks: ["tours"],
      }
    );
    await host.close();
    assertQaPassed(report);
  });

  test(`QA imports: ${kind}`, async () => {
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
        engine: ENGINE,
        allow,
        routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
        viewports: [{ width: 1280, height: 800 }],
        themes: ["light"],
        imports: IMPORTS[kind],
      }),
      {
        out: join(REPORTS_FOLDER, `imports-${kind}`),
        checks: ["imports"],
      }
    );
    await host.close();
    assertQaPassed(report);
  });

  // A long description never pushes the amounts out of sight on the smallest screen it is sold for.
  test(`the last amount of every table is seen at 1280x720: ${kind}`, async () => {
    test.setTimeout(10 * 60_000);
    const { app: host, page } = await launchHost();
    page.setDefaultTimeout(10_000);
    await passFirstStart(page, {
      company: "Demir Ticaret",
      isSample: true,
      kind,
    });
    await host.evaluate(({ BrowserWindow, dialog }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 720);
      // No file is picked: a button that asks for one waits for the answer.
      dialog.showOpenDialog = () =>
        Promise.resolve({ canceled: true, filePaths: [] });
    });
    let measured = 0;
    const measure = async (name: string): Promise<void> => {
      // What is read is drawn once nothing says it is still loading.
      await expect(page.locator("[aria-busy=true]:visible"), name).toHaveCount(
        0
      );
      const { count, cut } = await page.evaluate(moneyOutOfSight);
      measured += count;
      expect.soft(cut, name).toEqual([]);
    };
    for (const { name, open, tabs = [] } of ROUTES[kind] as readonly {
      name: string;
      open: { menu: string } | ((page: QaPage) => Promise<void>);
      tabs?: readonly string[];
    }[]) {
      // Each page from its beginning: a list is otherwise where the page before left it.
      await closeTabs(page);
      await (typeof open === "function"
        ? open(page as unknown as QaPage)
        : menu(page, open.menu));
      await measure(name);
      for (const each of tabs) {
        await tab(page, new RegExp(`^${each}`));
        await measure(`${name}, ${each}`);
      }
    }
    // Every account's statement: the widest amounts and words are not the first one's.
    const all = async (): Promise<Locator> => {
      await closeTabs(page);
      await menu(page, "Borçlar ve tahsilat");
      await tab(page, /^Tümü/);
      await expect(page.locator("[aria-busy=true]:visible")).toHaveCount(0);
      return page.locator("tbody tr").filter({ visible: true });
    };
    const accounts = await (await all()).count();
    let statements = 0;
    for (let index = 0; index < accounts; index += 1) {
      await (
        await all()
      )
        .nth(index)
        .getByRole("cell")
        .filter({ hasNot: page.locator("[data-ui-cell-stop]") })
        .first()
        .click();
      await page
        .getByTestId(/^(person|account)$/)
        .filter({ visible: true })
        .waitFor();
      await measure(`Hesap ${String(index + 1)}`);
      // Who owes nothing of their own is shown the family's account in its place.
      if (
        await page
          .getByRole("button", { name: "Hesap dökümünü yazdır" })
          .filter({ visible: true })
          .isVisible()
      )
        statements += 1;
    }
    expect(statements).toBeGreaterThan(3);
    // A page without amounts proves nothing.
    expect(measured).toBeGreaterThan(10);
    await host.close();
  });

  // A page behind another tab is read again when it comes back: what was typed on it stays.
  test(`what is typed on a page is there when its tab comes back: ${kind}`, async () => {
    test.setTimeout(10 * 60_000);
    const { app: host, page } = await launchHost();
    page.setDefaultTimeout(10_000);
    await passFirstStart(page, {
      company: "Demir Ticaret",
      isSample: true,
      kind,
    });
    await host.evaluate(({ dialog }) => {
      dialog.showOpenDialog = () =>
        Promise.resolve({ canceled: true, filePaths: [] });
    });
    const strip = page.getByRole("navigation", { name: "Açık sekmeler" });
    const typed: string[] = [];
    for (const { name, open } of ROUTES[kind] as readonly {
      name: string;
      open: { menu: string } | ((page: QaPage) => Promise<void>);
    }[]) {
      await closeTabs(page);
      await (typeof open === "function"
        ? open(page as unknown as QaPage)
        : menu(page, open.menu));
      // A window over the page keeps the user on it: there is no other tab to go to.
      if (await page.locator("dialog[open]").first().isVisible()) continue;
      const before = await typeEverywhere(page);
      const shown = strip.locator("[aria-current=page]");
      const label = (await shown.count()) === 0 ? "" : await shown.innerText();
      if (before.length === 0 || label === "" || label === "Bugün") continue;
      typed.push(name);
      await strip.getByRole("button", { name: "Bugün", exact: true }).click();
      await expect(page.locator(".hd-home__tile").first()).toBeVisible();
      await strip.getByRole("button", { name: label, exact: true }).click();
      expect.soft(await typedIn(page), name).toEqual(before);
    }
    console.log(`Yazılan sayfalar (${kind}): ${typed.join(", ")}`);
    expect(typed).not.toEqual([]);
    await host.close();
  });

  // Every button of every screen pressed and every field typed in, a few screens at a time: pressing
  // changes the data, so each group starts on a sample of its own. Neither depends on theme or size.
  // Here for the kind with the most screens; a program presses those this list does not hold itself.
  const GROUP = 5;
  const screens = ROUTES[kind].filter(
    ({ name }) =>
      (kind === PRESSED || ONLY_HERE.includes(name)) &&
      (PICKED === undefined || PICKED.includes(name))
  );
  const routes = screens.map((route) => {
    const { open } = route;
    return {
      ...route,
      open: async (page: QaPage): Promise<void> => {
        forgetLate();
        // A button pressed on the screen before may have changed something there: the menu then asks.
        await (typeof open === "function"
          ? open(page)
          : menu(asPage(page), open.menu));
        await nameFigures(asPage(page));
      },
    };
  });
  const typed = Array.from(
    { length: Math.ceil(routes.length / GROUP) },
    (_, at) => ({ routes: routes.slice(at * GROUP, (at + 1) * GROUP) })
  );
  for (const [check, runs] of [
    ["buttons", pressedOf(routes)],
    ["typing", typed],
  ] as const)
    for (const [at, run] of runs.entries())
      test(`QA ${check}: ${titleOf(run.routes)}`, async () => {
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
            engine: ENGINE,
            allow,
            ...run,
            targets: TARGETS,
            viewports: [{ width: 1280, height: 800 }],
            themes: ["light"],
          }),
          {
            out: join(REPORTS_FOLDER, `${check}-${kind}-${String(at)}`),
            checks: [check],
          }
        );
        await host.close();
        assertQaPassed(report);
      });
}

test("QA gates of the read-only program", async () => {
  test.setTimeout(30 * 60_000);
  const { app: host, page } = await launchReadOnlyHost("Demir Ticaret");
  const report = await runQa(
    page,
    defineQa({
      app: app(host),
      allow,
      routes: COURSE.filter(({ name }) => !WRITING.includes(name)).map(
        (route) => ({ ...route, dialogs: [] })
      ),
    }),
    {
      out: join(REPORTS_FOLDER, "read-only"),
      // Its buttons are the shell test's: which are greyed, which stay open.
      checks: ["tour"],
    }
  );
  await host.close();
  assertQaPassed(report);
});

test("QA screen list", () => {
  keepScreenList({
    reports: REPORTS_FOLDER,
    engine: ENGINE,
    program: PROGRAM,
    file: join(ROOT, "qa-screens.json"),
  });
});

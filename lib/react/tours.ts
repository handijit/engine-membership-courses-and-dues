import {
  hasFlatDues,
  hasFlats,
} from "@handijitcom/engine-membership-courses-and-dues";
import { tourTargets } from "@handijitcom/app-kit/react";
import type { GuidedTour, GuidedTourStep } from "@handijitcom/app-kit/react";
import type {
  MenuItemId,
  ProgramFace,
} from "@handijitcom/engine-membership-courses-and-dues";

import { capital } from "./kit";
import { MENU, SETTINGS_ITEM } from "./menu";
import type { Route } from "./routes";
import type { SectorPage } from "./slots";

const { action, button, listRow, menu, tab } = tourTargets;

type Step = GuidedTourStep<Route>;
type Tour = GuidedTour<Route> & {
  /** The menu items its screens stand in: a program without one has no such tour. */
  readonly needs: readonly MenuItemId[];
  readonly module?: string;
  /** Only where there are flats. */
  readonly isForFlats?: true;
};

type Says = (face: ProgramFace) => string;

const lowerOf = (face: ProgramFace, key: string): string =>
  face.term(key).toLocaleLowerCase("tr-TR");

/** What the general tour says of each menu item: an item without its words does not compile. */
const WORDS: Readonly<Record<MenuItemId, Says>> = {
  today: () =>
    "Günün özeti buradadır. Bir kutuya tıklayınca listesi açılır; Bekleyenler’de bugün yapılacaklar durur.",
  people: () =>
    "Herkes burada: iletişim bilgisi, yakınları, belgeleri, kaydı ve borcu kendi sayfasındadır.",
  enrollments: (face) =>
    `Her ${lowerOf(face, "enrollment")} burada durur. Yenisini buradan açar, süresi bitmek üzere olanı buradan yenilersiniz.`,
  leads: () =>
    "Arayan, soran herkesi yazın. Görüşmeleri ve yer bekleyenleri buradan izler, karar vereni kayda çevirirsiniz.",
  units: (face) =>
    !hasFlats(face)
      ? `Her ${lowerOf(face, "unit")} bir kez yazılır; aynı yere aynı saatte iki ${lowerOf(face, "lesson")} konursa program uyarır.`
      : `Her ${lowerOf(face, "unit")} için malik, kiracı ve borç kendi sayfasındadır. Oturan değişince eski borç eski kişide kalır.`,
  schedule: () =>
    "Haftanın planı takvimdedir. Tek tek ya da seri olarak ekler, sürükleyip başka saate taşırsınız.",
  attendance: () =>
    "Günün yoklamaları burada durur. Satıra tıklayıp gelenleri işaretleyin, sonra yoklamayı kapatın.",
  groups: (face) =>
    `Her ${lowerOf(face, "group")} için kontenjan, doluluk ve katılanlar buradadır. ${face.term("period.plural")} ve ${lowerOf(face, "level.plural")} kendi sekmelerindedir.`,
  flow: () =>
    "Kim geldi, kim bekleniyor, kim teslim edildi: gün boyunca bu sayfa açık durabilir.",
  logbook: (face) =>
    `Günün notlarını ${lowerOf(face, "group")} ${lowerOf(face, "group")} yazın; veliye gidecek özet bunlardan hazırlanır.`,
  assessment: (face) =>
    `Notları girin, ${lowerOf(face, "reportCard.plural")} hazır olsun. Neye not vereceğinizi Şablonlar sekmesinde yazarsınız.`,
  exams: () =>
    "Sınav sonuçlarını dosyadan alın: netler, sıralama, konu eksikleri ve neti düşenler burada çıkar.",
  gate: () =>
    "Girişler buraya düşer: kimin girdiği, girişi reddedilenin nedeniyle birlikte görünür.",
  visitors: () =>
    "Gelen ziyaretçiyi, gittiği yeri ve araç plakasını yazın; çıkınca satırındaki Çıktı düğmesine basın.",
  matches: () =>
    "Her maçın kadrosu, davetlere gelen yanıtlar, kafile ve masraflar kendi sayfasındadır.",
  meetings: () =>
    "Toplantı çağrısı, hazirun, oylama ve karar defteri aynı sayfadadır.",
  requests: () =>
    "Arızayı yazın, bakacak kişiye atayın. Düzenli bakımların sıradaki günü de buradadır.",
  contracts: (face) =>
    `${face.term("partner.plural")} ile yaptığınız sözleşmeler, tutarları ve bitiş günleri burada durur.`,
  equipment: () =>
    "Kime ne verdiğinizi yazın, geri alınca işaretleyin. Bedenleri ve depoda kalanı ikinci sekmede görürsünüz.",
  dues: () =>
    "Kim ne kadar borçlu, hangi gün ödeyecek: tahsilatı ve toplu aidatı buradan yaparsınız.",
  cash: () => "Giderleri yazdığınız ve gün sonunda kasayı saydığınız yer.",
  services: (face) =>
    `Fiyatlar burada: her ${lowerOf(face, "service")}, ${lowerOf(face, "discount.plural")} ve ${lowerOf(face, "revenueItem.plural")} kendi sekmesinde.`,
  staff: (face) =>
    face.isModuleOn("commission")
      ? "Çalışanlarınız ve hakedişleri buradadır. Ne kadar ödeneceğini Kurallar sekmesinde bir kez yazarsınız."
      : "Çalışanlarınızın iletişim bilgileri ve görevleri buradadır.",
  reports: () => "Listeleri tarihe göre süzün, yazdırın ya da Excel’e aktarın.",
};

/** The general tour first (the first start offers it), then one for each main task it has. */
const toursOf = (
  face: ProgramFace,
  pages: readonly SectorPage[] = []
): readonly GuidedTour<Route>[] => {
  const { isModuleOn, menu: items, term } = face;
  const lower = (key: string): string => term(key).toLocaleLowerCase("tr-TR");
  const label = (id: MenuItemId): string => {
    const item = MENU[id];
    return item.term === undefined ? item.label : term(item.term);
  };
  const person = lower("person");
  const enrollment = lower("enrollment");
  const isOfFlats = hasFlatDues(face);
  const step = (
    id: string,
    target: Step["target"],
    [title, content]: readonly [string, string],
    route: Route,
    open?: Step["open"]
  ): Step => ({
    id,
    target,
    title,
    content,
    route,
    ...(open === undefined ? {} : { open }),
  });

  const general: GuidedTour<Route> = {
    id: "general",
    title: "Programı tanıyın",
    summary: "Sol menünün her bölümü, baştan sona.",
    // Every item of the menu in its own order, then the two that stand under it.
    steps: [
      ...items.flatMap((id) => [
        step(id, menu(label(id)), [label(id), WORDS[id](face)], MENU[id].route),
        ...pages
          .filter(({ after }) => after === id)
          .map((page) =>
            step(page.id, menu(page.label), [page.label, page.tour], {
              view: `sector:${page.id}`,
            })
          ),
      ]),
      step(
        "settings",
        menu("Ayarlar"),
        [
          "Ayarlar",
          "Firma bilgileriniz ve logonuz, mesaj metinleri, dosyadan aktarma, yedekleme ve lisans buradadır.",
        ],
        SETTINGS_ITEM.route
      ),
      step(
        "help",
        menu("Yardım"),
        [
          "Yardım",
          "Takıldığınızda buraya ya da F1’e basın: açık sayfanın konusu önce gelir, bu turlar da oradadır.",
        ],
        { view: "today" }
      ),
    ],
  };

  const tasks: readonly Tour[] = [
    {
      id: "enroll",
      needs: ["enrollments", "people"],
      ...(isOfFlats
        ? {
            title: "Dairelere aidat başlatın",
            summary: "Bütün dairelere birden ya da yalnız seçtiklerinize.",
          }
        : {
            title: `Yeni ${enrollment} yapın`,
            summary: "Kişi, hizmet, indirim ve taksitler tek ekranda.",
          }),
      steps: [
        isOfFlats
          ? step(
              "new",
              action("Dairelere aidat başlat"),
              [
                "Dairelere aidat başlat",
                "Aidatı seçince, o aidatı olmayan daireler seçili gelir. Başlamayacak dairenin işaretini kaldırın, az ödeyenin indirimini yazın.",
              ],
              { view: "enrollments" }
            )
          : step(
              "new",
              action(`Yeni ${enrollment}`),
              [
                `Yeni ${enrollment}`,
                `Yeni ${person} için de kayıtlı olan için de buradan başlayın. Kişi, hizmet, indirim ve taksitler tek ekrandadır; ücret yanında görünür.`,
              ],
              { view: "enrollments" }
            ),
        step(
          "list",
          tab("Bitmek üzere"),
          [
            "Süresi bitenler",
            "Bir hafta içinde bitecekler bu sekmededir; satırdaki Yenile aynı koşullarla yeni süreyi başlatır.",
          ],
          { view: "enrollments" }
        ),
      ],
    },
    {
      id: "freeze",
      needs: ["enrollments", "gate"],
      title: `Bir ${enrollment} dondurun`,
      summary: "Dondurulan günler sürenin sonuna eklenir.",
      steps: [
        step(
          "row",
          listRow,
          [
            "Kaydı açın",
            "Satıra tıklayın. Dondur, Uzat ve İptal açılan sayfada Diğer işlemler altındadır.",
          ],
          { view: "enrollments", tab: "all" }
        ),
        step(
          "frozen",
          tab("Dondurulmuş"),
          [
            "Dondurulanlar",
            "Kimin ne zamana kadar dondurulduğunu bu sekmeden izleyin; erken dönen için kaydından Erken bitir deyin.",
          ],
          { view: "enrollments" }
        ),
      ],
    },
    {
      id: "roll",
      needs: ["attendance"],
      title: "Yoklama alın",
      summary: "Gelmeyenleri işaretleyip yoklamayı kapatın.",
      steps: [
        step(
          "today",
          tab("Bugün"),
          [
            "Bugünün yoklamaları",
            "Satıra tıklayın: herkes listelenir. Yalnız gelmeyenleri işaretleyin; Yoklamayı kapat ötekileri geldi yazar.",
          ],
          { view: "attendance", tab: "today" }
        ),
        step(
          "open",
          tab("Kapanmamış"),
          [
            "Unutulanlar",
            "Bitip de yoklaması kapanmayanlar burada bekler; yoklama kapanmadan kimsenin hakkı düşmez.",
          ],
          { view: "attendance" }
        ),
      ],
    },
    {
      id: "collect",
      needs: ["dues"],
      title: "Tahsilat alın",
      summary: "Borcu bulun, tutarı yazın, makbuzu yazdırın.",
      steps: [
        step(
          "late",
          tab("Gecikmiş"),
          [
            "Kim gecikti",
            "Son ödeme günü geçmiş borçlar buradadır. Satırdaki Tahsil et tutarı hazır getirir.",
          ],
          { view: "dues", tab: "overdue" }
        ),
        step(
          "collect",
          action("Tahsil et"),
          [
            "Tahsil et",
            "Listede aramadan da başlayabilirsiniz: adı yazın, tutarı ve ödeme türünü seçin. Makbuz kendiliğinden hazırlanır.",
          ],
          { view: "dues", tab: "all" }
        ),
      ],
    },
    {
      id: "dues-run",
      needs: ["dues"],
      title: "Aylık aidatı yazın",
      summary: "Bütün borçları tek seferde, önce görerek.",
      steps: [
        step(
          "run",
          menu(label("dues")),
          [
            "Toplu aidat",
            "Bu sayfadaki Diğer işlemler › Toplu aidat, ayın borcunu herkese birden yazar.",
          ],
          { view: "dues" }
        ),
        step(
          "month",
          '[data-testid="dues-run"]',
          [
            "Önce görün, sonra yazın",
            "Ayı ve son ödeme gününü seçin; kime ne yazılacağı listelenir. İstemediğinizin işaretini kaldırıp onaylayın.",
          ],
          { view: "dues-run" }
        ),
      ],
    },
    {
      id: "late",
      needs: ["dues"],
      title: `${term("lateFee")} uygulayın`,
      summary: `Geciken borçlar, bedelleri ve ${lower("notice")}.`,
      steps: [
        step(
          "apply",
          '[data-testid="late"]',
          [
            term("lateFee"),
            "Her borcun kaç gün geciktiği ve bedeli listelenir; istemediğinizin işaretini kaldırın. Onaylayınca bedel borca eklenir.",
          ],
          { view: "late" }
        ),
        step(
          "notice",
          action(`${term("notice")} yazdır`),
          [
            `${term("notice")} yazdır`,
            "Gecikenlerin hepsine birden yazı hazırlar; sayfalar tek belgede yazdırılır.",
          ],
          { view: "dues", tab: "overdue" }
        ),
      ],
    },
    {
      id: "statement",
      needs: ["dues"],
      title: "Borç ve ödeme dökümünü yazdırın",
      summary: "Bütün borç ve ödemeler, istediğiniz tarihler arasında.",
      steps: [
        step(
          "find",
          tab("Tümü"),
          [
            "Ödeyeni bulun",
            "Adı arayıp satıra tıklayın. Açılan sayfada dökümün üstündeki Yazdır, seçili tarihlerin dökümünü hazırlar.",
          ],
          { view: "dues", tab: "all" }
        ),
      ],
    },
    {
      id: "invoice",
      needs: ["dues"],
      title: `${term("invoice")} kesin`,
      summary: "Yazılmış borçtan, KDV’si hesaplanmış olarak.",
      steps: [
        step(
          "make",
          tab("Tümü"),
          [
            "Ödeyenden başlayın",
            "Ödeyenin sayfasını açın, Açık borçlar kartındaki Fatura kes ile satırları seçin.",
          ],
          { view: "dues", tab: "all" }
        ),
        step(
          "list",
          tab("e-Belgesi girilmemiş"),
          [
            "Kesilen faturalar",
            "e-Fatura XML dosyasını faturanın sayfasından kaydedin. Numarası henüz girilmeyenler bu sekmede bekler.",
          ],
          { view: "invoices" }
        ),
      ],
    },
    {
      id: "bank",
      needs: ["dues"],
      title: "Banka ekstresini işleyin",
      summary: "Gelen havaleler borçlarla eşleşir.",
      steps: [
        step(
          "load",
          action("Ekstre yükle"),
          [
            "Ekstre yükle",
            "Bankanızın verdiği Excel ya da CSV dosyasını seçin. Aynı satır ikinci kez alınmaz.",
          ],
          { view: "bank" }
        ),
        step(
          "waiting",
          tab("Bekleyen"),
          [
            "Bekleyenler",
            "Kesin eşleşenleri tek düğmeyle onaylayın, kalanların kime ait olduğunu satırından seçin.",
          ],
          { view: "bank" }
        ),
      ],
    },
    {
      id: "day-end",
      needs: ["cash"],
      title: "Gider yazın, gün sonunu yapın",
      summary: "Kasadaki parayı sayıp kaydedin.",
      steps: [
        step(
          "expense",
          action("Gider ekle"),
          [
            "Gider ekle",
            "Kalemini, tutarını ve hangi hesaptan ödendiğini yazın; fişini de ekleyebilirsiniz.",
          ],
          { view: "cash" }
        ),
        step(
          "close",
          tab("Gün sonları"),
          [
            "Gün sonu",
            "Akşam bu sekmeden kasayı sayın. Sayılan ile olması gereken arasındaki fark nedeniyle birlikte saklanır.",
          ],
          { view: "cash" }
        ),
      ],
    },
    {
      id: "lead",
      needs: ["leads"],
      title: `${term("lead")} takip edin`,
      summary: items.includes("attendance")
        ? "İlk aramadan denemeye ve kayda."
        : "İlk aramadan kayda.",
      steps: [
        step(
          "new",
          action(`Yeni ${lower("lead")}`),
          [
            `Yeni ${lower("lead")}`,
            "Adını ve telefonunu yazmanız yeter. Uzun süre aranmayan Bugün’de hatırlatılır.",
          ],
          { view: "leads" }
        ),
        step(
          "trial",
          tab("Tümü"),
          items.includes("attendance")
            ? [
                "Denemeye ve kayda",
                "Satırdaki Deneme dersi ver deneme için yer ayırır; Kayda çevir, bilgileriyle Yeni kayıt ekranını açar.",
              ]
            : [
                "Kayda çevirin",
                "Satırdaki Kayda çevir, bilgileriyle Yeni kayıt ekranını açar.",
              ],
          { view: "leads" }
        ),
      ],
    },
    {
      id: "exam",
      needs: ["exams"],
      title: `${term("exam")} sonucunu alın`,
      summary: "Optik dosyasından karneye ve etüt grubuna.",
      steps: [
        step(
          "new",
          action(`Yeni ${lower("exam")}`),
          [
            `Yeni ${lower("exam")}`,
            "Yayınını, bölümlerini ve cevap anahtarını bir kez yazın.",
          ],
          { view: "exams" }
        ),
        step(
          "file",
          tab("Tümü"),
          [
            "Sonuçları yükleyin",
            "Denemeyi açın: Sonuç dosyası yükle yanıtları alır. Konu eksikleri sekmesi kimin hangi konuda etüde ihtiyacı olduğunu gösterir.",
          ],
          { view: "exams" }
        ),
      ],
    },
    {
      id: "flow",
      needs: ["flow"],
      title: "Geleni ve gideni işaretleyin",
      summary: "Varış, geç kalan ve teslim.",
      steps: [
        step(
          "arrive",
          tab("Bekleniyor"),
          [
            "Varış",
            "Gelenin satırında Varış al’a basmanız yeter; saati kendiliğinden yazılır.",
          ],
          { view: "flow", tab: "expected" }
        ),
        step(
          "hand",
          tab("Geldi"),
          [
            "Teslim",
            "Akşam alanın adına, birden çok kişi alabiliyorsa Teslim et’e basın. Listede olmayan biri yalnız velinin onayıyla teslim alır.",
          ],
          { view: "flow", tab: "arrived" }
        ),
      ],
    },
    {
      id: "logbook",
      needs: ["logbook"],
      title: "Günlüğü doldurun",
      summary: "Yemek, uyku ve etkinlik; sonra veli özeti.",
      steps: [
        step(
          "sheet",
          menu(label("logbook")),
          [
            "Günlük kayıt",
            "Hücreye tıklayıp yazın; sütunun başlığından herkese aynısını yazabilirsiniz.",
          ],
          { view: "logbook" }
        ),
        step(
          "summary",
          action("Veli özeti"),
          [
            "Veli özeti",
            "Günün özeti her veli için hazırdır: hepsini yazdırın ya da WhatsApp’ta metniyle açın.",
          ],
          { view: "logbook" }
        ),
      ],
    },
    {
      id: "gate",
      needs: ["gate"],
      title: "Kartla giriş alın",
      summary: "Okutun; süresi biten nedeniyle söylenir.",
      steps: [
        step(
          "desk",
          tab("Giriş ekranı"),
          [
            "Giriş ekranı",
            "Bu sekme açıkken kartı okutun ya da numarayı yazıp Enter’a basın. Yeşil geçebilir, kırmızı geçemez demektir.",
          ],
          { view: "gate", tab: "desk" }
        ),
        step(
          "refused",
          tab("Reddedilen"),
          ["Reddedilenler", "Kimin neden giremediği bu sekmede kalır."],
          { view: "gate" }
        ),
      ],
    },
    {
      id: "match",
      needs: ["matches"],
      title: "Maç kadrosunu kurun",
      summary: "Belgesi eksik olanı görerek.",
      steps: [
        step(
          "new",
          action(`Yeni ${lower("match")}`),
          [
            `Yeni ${lower("match")}`,
            `${capital(term("group.acc"))}, rakibi ve günü yazın. Maçın sayfasında Kadroyu kur, lisansı ya da raporu eksik olanı işaretler.`,
          ],
          { view: "matches" }
        ),
      ],
    },
    {
      id: "meeting",
      needs: ["meetings"],
      title: "Genel kurulu yapın",
      summary: "Çağrı, hazirun, oylama ve karar.",
      steps: [
        step(
          "new",
          action("Yeni toplantı"),
          [
            "Yeni toplantı",
            "Gündemi yazın ve çağrıyı yazdırın. Toplantı günü sayfasından önce hazirunu alın, sonra kararları ekleyin.",
          ],
          { view: "meetings" }
        ),
        step(
          "book",
          tab("Karar defteri"),
          [
            "Karar defteri",
            "Alınan kararlar numarasıyla burada durur; takip edilecek olan günü gelince Bugün’de görünür.",
          ],
          { view: "meetings" }
        ),
      ],
    },
    {
      id: "share",
      needs: ["units", "cash"],
      isForFlats: true,
      module: "allocation",
      title: "Gideri dairelere dağıtın",
      summary: "Arsa payı, eşit, alan ya da sayaçla.",
      steps: [
        step(
          "waiting",
          tab("Dağıtılmadı"),
          [
            "Dağıtılmamış giderler",
            "Yazdığınız giderler önce burada bekler. Aidatla karşılanan gider dağıtılmasa da olur.",
          ],
          { view: "cash", tab: "unshared" }
        ),
        step(
          "share",
          button("İleri"),
          [
            "Gider dağıt",
            "Gideri ve dağıtım anahtarını seçip İleri’ye basın: her dairenin payı borç yazılmadan önce görünür.",
          ],
          { view: "share" }
        ),
      ],
    },
    {
      id: "fault",
      needs: ["requests"],
      title: `${term("fault")} kaydını açıp kapatın`,
      summary: "Bakacak kişiye verin, yapılan işi yazın.",
      steps: [
        step(
          "new",
          action(`Yeni ${lower("fault")}`),
          [
            `Yeni ${lower("fault")}`,
            "Yeri ve sorunu yazın. Kaydı açınca birine ya da firmaya verebilir, iş bitince yapılanı yazıp kapatabilirsiniz.",
          ],
          { view: "facility" }
        ),
        step(
          "plans",
          tab("Bakım planları"),
          [
            "Bakım planları",
            "Asansör ve jeneratör gibi düzenli bakımlar; günü gelince Bugün’de hatırlatılır.",
          ],
          { view: "facility", tab: "plans" }
        ),
      ],
    },
    {
      id: "term",
      needs: ["groups"],
      module: "term",
      title: `Biten ${lower("period.acc")} kapatın`,
      summary: `${term("level")} geçişi ve yeni ${lower("period.acc")} açma.`,
      steps: [
        step(
          "periods",
          tab(term("period.plural")),
          [
            term("period.plural"),
            `Günü geçen ${lower("period")} satırındaki Kapat ile kimin ${lower("level")} geçeceğini ve kimin devam edeceğini seçin; yeni ${lower("group.plural")} kendiliğinden açılır.`,
          ],
          { view: "groups", tab: "periods" }
        ),
      ],
    },
  ];
  return [
    general,
    ...tasks.filter(
      ({ isForFlats, module, needs }) =>
        needs.every((item) => items.includes(item)) &&
        (module === undefined || isModuleOn(module)) &&
        (isForFlats === undefined || hasFlats(face))
    ),
  ];
};

export { toursOf };

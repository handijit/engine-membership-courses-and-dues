import { tourTargets } from "@handijitcom/app-kit/react";
import type { GuidedTour, GuidedTourStep } from "@handijitcom/app-kit/react";
import type {
  MenuItemId,
  ProgramFace,
} from "@handijitcom/engine-membership-courses-and-dues";

import { MENU } from "./menu";
import type { Route } from "./routes";

const { action, button, listRow, menu, tab } = tourTargets;

type Step = GuidedTourStep<Route>;
type Tour = GuidedTour<Route> & {
  /** The menu items its screens stand in: a program without one has no such tour. */
  readonly needs: readonly MenuItemId[];
  readonly module?: string;
};

/** What the general tour says of each menu item; it walks the program's own menu, seven at most. */
const WORDS: Partial<Readonly<Record<MenuItemId, string>>> = {
  today:
    "Günün özeti buradadır. Bir kutuya tıklayınca listesi açılır; Bekleyenler’de bugün yapılacaklar durur.",
  people:
    "Herkesin kartı burada: iletişim bilgisi, yakınları, belgeleri, kaydı ve borcu kendi sayfasındadır.",
  units:
    "Her dairenin maliki, kiracısı ve borcu kendi sayfasındadır. Oturan değişince eski borç eski kişide kalır.",
  attendance:
    "Günün yoklamaları burada durur. Satıra tıklayıp gelenleri işaretleyin, sonra yoklamayı kapatın.",
  gate: "Okutulan kart buraya düşer: kimin girdiği, girişi reddedilenin nedeniyle birlikte görünür.",
  flow: "Kim geldi, kim bekleniyor, kim teslim edildi: gün boyunca bu sayfa açık durabilir.",
  meetings:
    "Toplantı çağrısı, hazirun, oylama ve karar defteri aynı sayfadadır.",
  dues: "Kim ne kadar borçlu, hangi gün ödeyecek: tahsilatı ve toplu aidatı buradan yaparsınız.",
  cash: "Giderleri yazdığınız ve gün sonunda kasayı saydığınız yer.",
  reports: "Listeleri tarihe göre süzün, yazdırın ya da Excel’e aktarın.",
};
const GENERAL: readonly MenuItemId[] = [
  "today",
  "people",
  "dues",
  "cash",
  "reports",
  "units",
  "attendance",
  "gate",
  "flow",
  "meetings",
];
const GENERAL_STEPS = 7;

/** The general tour first (the first start offers it), then one for each main task it has. */
const toursOf = (face: ProgramFace): readonly GuidedTour<Route>[] => {
  const { isModuleOn, menu: items, term } = face;
  const lower = (key: string): string => term(key).toLocaleLowerCase("tr-TR");
  const label = (id: MenuItemId): string => {
    const item = MENU[id];
    return item.term === undefined ? item.label : term(item.term);
  };
  const person = lower("person");
  const enrollment = lower("enrollment");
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
    summary: "Bölümler ve günlük işin sırası.",
    // The first ones the program has, walked in its menu's own order.
    steps: GENERAL.filter((id) => items.includes(id))
      .slice(0, GENERAL_STEPS)
      .toSorted((a, b) => items.indexOf(a) - items.indexOf(b))
      .map((id) =>
        step(
          id,
          menu(label(id)),
          [label(id), WORDS[id] as string],
          MENU[id].route
        )
      ),
  };

  const tasks: readonly Tour[] = [
    {
      id: "enroll",
      needs: ["enrollments", "people"],
      title: `Yeni ${enrollment} yapın`,
      summary: "Kişi, hizmet, indirim ve taksitler tek akışta.",
      steps: [
        step(
          "new",
          action(`Yeni ${enrollment}`),
          [
            `Yeni ${enrollment}`,
            `Yeni ${person} için de kayıtlı olan için de buradan başlayın. Adımlar kişiyi, hizmeti, indirim ve taksitleri sorar.`,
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
      summary: "Gelenleri işaretleyip yoklamayı kapatın.",
      steps: [
        step(
          "today",
          tab("Bugün"),
          [
            "Bugünün yoklamaları",
            "Satıra tıklayın: herkes listelenir. Kalanlar geldi hepsini birden işaretler, Yoklamayı kapat listeyi bitirir.",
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
      needs: ["units", "dues"],
      title: "Gecikme bedeli uygulayın",
      summary: `Geciken borçlar, bedelleri ve ${lower("notice")}.`,
      steps: [
        step(
          "apply",
          '[data-testid="late"]',
          [
            "Gecikme bedeli",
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
      summary: "İlk aramadan deneme dersine ve kayda.",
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
          [
            "Denemeye ve kayda",
            "Satırdaki Deneme dersi ver bir derste yer ayırır; Kayda çevir bilgileriyle kayıt sihirbazını açar.",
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
      summary: "Yemek, uyku ve ilaç; sonra veli özeti.",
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
            "Takımı, rakibi ve günü yazın. Maçın sayfasında Kadroyu kur, lisansı ya da raporu eksik olanı işaretler.",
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
      summary: "Görevliye verin, yapılan işi yazın.",
      steps: [
        step(
          "new",
          action(`Yeni ${lower("fault")}`),
          [
            `Yeni ${lower("fault")}`,
            "Yeri ve sorunu yazın. Kaydı açınca görevliye ya da firmaya verebilir, iş bitince yapılanı yazıp kapatabilirsiniz.",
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
      summary: "Seviye geçişi ve yeni gruplara aktarma.",
      steps: [
        step(
          "periods",
          tab(term("period.plural")),
          [
            term("period.plural"),
            `Günü geçen ${lower("period")} satırındaki Kapat ile kimin seviye geçeceğini ve kimin devam edeceğini seçin; yeni gruplar kendiliğinden açılır.`,
          ],
          { view: "groups", tab: "periods" }
        ),
      ],
    },
  ];
  return [
    general,
    ...tasks.filter(
      ({ module, needs }) =>
        needs.every((item) => items.includes(item)) &&
        (module === undefined || isModuleOn(module))
    ),
  ];
};

export { toursOf };

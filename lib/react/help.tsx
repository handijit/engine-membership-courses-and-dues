import {
  hasFlatDues,
  hasFlats,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { HelpArticle } from "@handijitcom/app-kit/react";
import type { ProgramFace } from "@handijitcom/engine-membership-courses-and-dues";

import { capital } from "./kit";
import type { Route } from "./routes";

/** The help panel's articles in the program's words (TASARIM section 11): one per main task. */
const helpOf = (
  face: Pick<
    ProgramFace,
    | "certificateKinds"
    | "hasCards"
    | "hasRights"
    | "isModuleOn"
    | "menu"
    | "records"
    | "term"
  >
): readonly HelpArticle<Route>[] => {
  const { isModuleOn, menu, term } = face;
  const lower = (key: string): string => term(key).toLocaleLowerCase("tr-TR");
  const isHeld = hasFlats(face);
  const isOfFlats = hasFlatDues(face);
  const hasCertificates = face.certificateKinds.length > 0;
  const people = term("person.plural");
  const person = lower("person");
  const group = lower("group");
  const level = lower("level");
  const lesson = lower("lesson");
  const lessons = lower("lesson.plural");
  return [
    {
      id: "person",
      title: `Yeni ${person} eklemek`,
      summary: `${people} > Yeni ${person}: ad ve telefon yeter.`,
      body: (
        <p>
          {people} sayfasında Yeni {person} düğmesine basın, adını ve telefonunu
          yazın. Veli, kardeş ya da acil durumda aranacak kişiyi Özet sekmesinde
          Yakın ekle ile bağlayın.
        </p>
      ),
      keywords: ["yeni", "kayıt", "veli", "kardeş", "yakın"],
      screens: ["people"],
      route: { view: "people" },
    },
    ...(isOfFlats
      ? []
      : [
          {
            id: "enroll",
            title: `Yeni ${term("enrollment").toLocaleLowerCase("tr-TR")} yapmak`,
            summary: `${term("enrollment.plural")} > Yeni ${term("enrollment").toLocaleLowerCase("tr-TR")}: kişi, hizmet, ödeme planı, sözleşme.`,
            body: (
              <p>
                Kişiyi yazın ya da kayıtlı olanı seçin, hizmeti belirleyin;
                hepsi tek ekrandadır.{" "}
                {face.hasCards
                  ? "Bitiş, ilk ödeme günü ve kart basma"
                  : "Bitiş ve ilk ödeme günü"}{" "}
                Diğer bilgiler&apos;dedir. Taksit sayısını yazınca borç ve son
                ödeme günleri kendiliğinden çıkar. Kaydettikten sonra sözleşmeyi
                yazdırabilirsiniz.
              </p>
            ),
            keywords: ["kayıt", "taksit", "indirim", "sözleşme", "kardeş"],
            screens: ["today", "enrollments"],
            route: { view: "enroll" as const },
          },
        ]),
    ...(isOfFlats
      ? []
      : [
          {
            id: "rebate",
            title: "Sonradan iskonto yapmak",
            summary: `${term("enrollment.plural")} > İskonto hücresi: 250 ya da %10 yazın.`,
            body: (
              <p>
                Tutarı ya da yüzdeyi listedeki ya da kaydın sayfasındaki İskonto
                hücresine yazın. Taksitli kayıtta kalan borçtan, son taksitten
                başlayarak düşer; her ay yazılan ücrette bundan sonra
                yazılacaklardan düşer. Ödenmiş ya da faturası kesilmiş taksit
                değişmez. Hücreyi boşaltınca iskonto kalkar.
              </p>
            ),
            keywords: ["iskonto", "indirim", "yüzde", "taksit", "ücret"],
            screens: ["enrollments"],
            route: { view: "enrollments" as const },
          },
        ]),
    {
      id: "freeze",
      title: face.hasRights
        ? "Dondurmak, uzatmak, iptal etmek"
        : "Uzatmak, iptal etmek",
      summary: `${term("enrollment.plural")} > kaydı açın > Diğer işlemler.`,
      body: (
        <p>
          {face.hasRights &&
            "Dondurulan günler kadar bitiş ileri gider, aidat düşer. "}
          İptal ve iade&apos;de program kanunun izin verdiği kesintiyi hesaplar
          ve yazmadan önce gösterir. Yanlış yapılanı aynı sayfadan geri alın.
        </p>
      ),
      keywords: [
        ...(face.hasRights ? ["dondurma"] : []),
        "uzatma",
        "iptal",
        "iade",
        "cayma",
      ],
      screens: ["enrollments"],
      route: { view: "enrollments" },
    },
    ...(isModuleOn("attendance")
      ? [
          {
            id: "attendance",
            title: "Yoklama almak",
            summary: `Yoklama > ${term("lesson.acc")} açın > işaretleyin > Yoklamayı kapat.`,
            body: (
              <p>
                Yalnız gelmeyenleri işaretleyin ve Yoklamayı kapat&apos;a basın:
                ötekiler geldi yazılır, hak o anda düşer. Yanlış işareti
                değiştirince hak geri gelir. Kâğıtta aldıysanız Diğer
                işlemler&apos;den Föyden gir&apos;i açın.
              </p>
            ),
            keywords: ["yoklama", "geldi", "gelmedi", "föy", "telafi"],
            screens: ["attendance", "schedule"],
            route: { view: "attendance" as const },
          },
        ]
      : []),
    ...(menu.includes("schedule")
      ? [
          {
            id: "own-lesson",
            title: `Özel ${lesson} yazmak`,
            summary: `${term("schedule")} > Tek ${lesson} ekle > Bir ${person} (özel ${lesson}).`,
            body: (
              <p>
                Tek kişi için {group} açmak gerekmez: kişiyi, kimin vereceğini
                ve saati seçin. Her hafta aynı saatteyse haftalık yazın.
                Yoklamada geldi yazılınca kişinin hakkından düşer.
              </p>
            ),
            keywords: ["özel", "birebir", "tek kişi", "haftalık"],
            screens: ["schedule", "people"],
            route: { view: "schedule" as const },
          },
          {
            id: "absences",
            title: "İzin yazmak, yerine birini vermek",
            summary: `${term("staff.plural")} > İzinler > İzin yaz.`,
            body: (
              <p>
                Günleri yazıp kaydedin; o günlerde {lesson} varsa liste
                kendiliğinden açılır. Yerine geleni seçip Yerine ver&apos;e
                basın. Birkaç kişiye bölmek için önce bir kısmını seçin,
                kalanını İzinler sekmesinden verin.
              </p>
            ),
            keywords: ["izin", "rapor", "yerine", "gelmedi"],
            screens: ["staff", "schedule"],
            route: { view: "staff", tab: "absences" } as const,
          },
        ]
      : []),
    ...(isModuleOn("commission")
      ? [
          {
            id: "earnings",
            title: "Hakediş hesaplamak ve ödemek",
            summary: `${term("staff.plural")} > Hakediş > Ayın hakedişini hesapla.`,
            body: (
              <p>
                Önce Kurallar sekmesine {lesson}, saat ya da kişi başına ne
                ödediğinizi yazın. Ay bitince Hakediş sekmesinde ayı hesaplayın,
                listeye bakıp onaylayın; onaylanan ay değişmez. Öde&apos;ye
                basınca tutar kasadan gider olarak çıkar. Yalnız yoklaması
                kapanmış {lessons} sayılır.
              </p>
            ),
            keywords: [
              "hakediş",
              "ücret",
              "eğitmen",
              "maaş",
              `${lesson} ücreti`,
            ],
            screens: ["staff"],
            route: { view: "staff" as const, tab: "earnings" as const },
          },
        ]
      : []),
    ...(menu.includes("flow")
      ? [
          {
            id: "flow",
            title: "Varışı almak, teslim etmek",
            summary: `${term("flow")} > Geldi; giderken alanın adına ya da Teslim et'e basın.`,
            body: (
              <p>
                Bugün beklenenler listede hazır gelir. Gelince Geldi&apos;ye,
                giderken alanın adına basın; birden çok kişi alabiliyorsa Teslim
                et&apos;ten seçin. Teslim alan listede yoksa adını ve velinin
                nasıl onayladığını yazın. Teslim alabilecekleri{" "}
                {term("person.gen").toLocaleLowerCase("tr-TR")} kartında Yakın
                ekle ile belirlersiniz.
              </p>
            ),
            keywords: ["varış", "teslim", "geç", "veli", "geldi", "gelmedi"],
            screens: ["flow"],
            route: { view: "flow" as const },
          },
        ]
      : []),
    ...(menu.includes("flow") && isModuleOn("routes")
      ? [
          {
            id: "routes",
            title: "Servis güzergâhı ve biniş föyü",
            summary: `${term("flow")} > ${term("route.plural")}: durakları yazın, yolcuları ekleyin, föyü yazdırın.`,
            body: (
              <p>
                Güzergâha durakları saatleriyle yazın, Yolcu ekle ile kimin
                nerede bindiğini belirleyin. O gün binmeyecek biri olursa Bugün
                sekmesinde Binmeyecek&apos;e basın: föyden çıkar, şoföre hazır
                mesaj açılır. Dönen föyü aynı sekmede işaretleyin.
              </p>
            ),
            keywords: ["servis", "şoför", "durak", "föy", "biniş"],
            screens: ["flow", "route"],
            route: { view: "flow" as const, tab: "routes" as const },
          },
        ]
      : []),
    ...(isModuleOn("logbook")
      ? [
          {
            id: "logbook",
            title: "Günlük yazmak, veliye özet vermek",
            summary: `${menu.includes("logbook") ? "" : `${term("flow")} > `}${term("logbook")} > ${group} seçin, satırlara yazın, Kaydet; sonra Veli özeti.`,
            body: (
              <p>
                Her satır bir {person}, her sütun günün bir işi. Enter alt
                satıra, Tab yan sütuna geçer. Veli özeti yazılanları toplar:
                hepsini yazdırın ya da velisine tek tek mesaj yazın. Mesajı siz
                gönderirsiniz.
              </p>
            ),
            keywords: [
              "günlük",
              ...(menu.includes("logbook") ? ["öğün", "uyku"] : []),
              "ödev",
              "özet",
              "veli",
            ],
            screens: ["logbook"],
            route: { view: "logbook" as const },
          },
        ]
      : []),
    ...(menu.includes("meetings")
      ? [
          {
            id: "meetings",
            title: "Hazirun almak ve kararı deftere yazmak",
            summary: `${term("meetings")} > toplantı > Hazirunu al; sonra Karar ekle.`,
            body: (
              <p>
                Yeni toplantıda günü, yeri ve gündemi yazın; Çağrı sekmesinden
                çağrıyı yazdırın ya da ileti gönderin. Toplantı günü Hazirunu al
                ile gelenleri işaretleyin; program çoğunluk olup olmadığını
                söyler. Çoğunluk yoksa ikinci toplantı çağrıda yazan güne
                açılır. Çoğunluk varsa Karar ekle ile yazılan karar sıradaki
                numarayı alır ve değişmez; yanlış yazılan karar gerekçesiyle
                iptal edilir. Yazdırılan karar defteri, noter onaylı defterin
                yerine geçmez.
              </p>
            ),
            keywords: [
              "toplantı",
              "genel kurul",
              "hazirun",
              "vekâlet",
              "karar defteri",
              "yönetim kurulu",
            ],
            screens: ["meetings", "meeting"],
            route: { view: "meetings" as const },
          },
        ]
      : []),
    ...(menu.includes("requests")
      ? [
          {
            id: "facility",
            title: "Arızayı yazmak, birine vermek ve kapatmak",
            summary: `${term("facility")} > Yeni ${term("fault").toLocaleLowerCase("tr-TR")}; sonra Ata ve Kapat.`,
            body: (
              <p>
                Arızanın yerini, türünü ve ne olduğunu yazın; bildireni
                seçerseniz kimin söylediği de kalır. Ata ile bir{" "}
                {lower("staff")} seçin ya da çağırdığınız firmayı yazın. İş
                bitince Kapat deyip ne yapıldığını yazın. Aynı yerde aynı tür
                arıza 90 günde yeniden çıkarsa arızanın sayfasında görünür.
                Belli aralıkla bakılanları Bakım planları sekmesine ekleyin;
                günü yaklaşınca Bugün&apos;de çıkar.
              </p>
            ),
            keywords: ["arıza", "tamir", "bakım", "asansör", "firma"],
            screens: ["facility", "fault"],
            route: { view: "facility" as const },
          },
        ]
      : []),
    ...(menu.includes("matches")
      ? [
          {
            id: "matches",
            title: "Maç kadrosu kurmak ve kafileyi yazdırmak",
            summary: `${term("match.plural")} > maç > Kadroyu kur; sonra Kafile listesi yazdır.`,
            body: (
              <p>
                {capital(term("group.acc"))} seçili maçta Kadroyu kur, o günkü
                kişileri getirir; lisansı, vizesi ya da raporu eksik olan adının
                yanında yazar.
                {term("staff")} gibi başkalarını Başka birini ekle ile alın.
                Davet iletisini gönderdikten sonra gelen yanıtı satırdan seçin.
                Kafile sekmesinde gitmeyenin işaretini kaldırın. Masraflar
                kasadan düşer ve bütçeyle karşılaştırılır.
              </p>
            ),
            keywords: ["maç", "kadro", "kafile", "deplasman", "lisans"],
            screens: ["matches", "match"],
            route: { view: "matches" as const },
          },
        ]
      : []),
    ...(menu.includes("equipment")
      ? [
          {
            id: "equipment",
            title: "Malzeme vermek ve geri almak",
            summary: `${term("equipment")} > Malzeme ver; geri gelince Teslim al.`,
            body: (
              <p>
                Malzeme ve bedenler sekmesinde malzemeyi, bedenlerini ve depoda
                kaç tane olduğunu yazın. Malzeme verdikçe depodaki sayı düşer,
                teslim aldıkça artar; yeni mal gelince sayıyı elle düzeltin. Bir{" "}
                {lower("group.dat")} birden vermek için Diğer işlemler&apos;den
                Toplu malzeme dağıt&apos;ı seçin. Ayrılanlarda kalan malzeme
                Geri alınacak sekmesindedir.
              </p>
            ),
            keywords: ["malzeme", "forma", "beden", "zimmet", "iade"],
            screens: ["equipment"],
            route: { view: "equipment" as const },
          },
        ]
      : []),
    ...(menu.includes("exams")
      ? [
          {
            id: "exams",
            title: "Deneme sonuçlarını almak ve etüt açmak",
            summary: `${term("exam.plural")} > Yeni ${term("exam").toLocaleLowerCase("tr-TR")}: anahtarı yazın, Sonuç dosyası yükle; sonra Etüt grubu önerisi.`,
            body: (
              <p>
                Dersleri, soru sayılarını ve cevap anahtarını bir kez yazın.
                Yayının ya da optik okuyucunun dosyasını yükleyince sütunları
                bir kez eşleştirirsiniz; aynı yayının sonraki dosyasında
                hatırlanır. Dosyadaki numara kimsede yoksa kimin olduğunu seçin.
                Cevaplar ve konular sayfasında soruların konusunu yazarsanız
                konu eksikleri ve etüt grubu önerisi çıkar. Neti düşenler
                Rehberlik sekmesindedir.
              </p>
            ),
            keywords: ["deneme", "sınav", "net", "optik", "etüt", "rehberlik"],
            screens: ["exams", "exam", "exam-questions"],
            route: { view: "exams" as const },
          },
        ]
      : []),
    ...(menu.includes("assessment")
      ? [
          {
            id: "assessment",
            title: hasCertificates
              ? "Not girmek, karne ve belge vermek"
              : "Not girmek ve karne vermek",
            summary: `${term("assessment")} > Not gir: puanları yazın, Kaydet; sonra Hepsini yazdır.`,
            body: (
              <p>
                Şablonlar sekmesinde neye not vereceğinizi bir kez yazın. Not
                gir&apos;de her satır bir {person}, her sütun bir ölçüt;
                ortalama ve sonuç kendiliğinden çıkar. {term("level")} yazılmış{" "}
                {group} için {term("level")} geçişi kimin geçebileceğini
                gösterir.
                {hasCertificates &&
                  " Verdiğiniz belgeyi doğrulama kodunu arayarak bulursunuz."}
              </p>
            ),
            keywords: [
              "not",
              "karne",
              "seviye",
              "puan",
              ...(hasCertificates ? ["sertifika"] : []),
            ],
            screens: ["assessment", "marks"],
            route: { view: "assessment" as const },
          },
        ]
      : []),
    ...(menu.includes("gate")
      ? [
          {
            id: "gate",
            title: "Kapıda giriş almak",
            summary: `${term("gate")} > kartı okutun: geçebilir mi, hakkı kaldı mı hemen görünür.`,
            body: (
              <p>
                {term("gate")} sayfası açıkken kartı okutun, QR kodu da olur;
                kartı yanında değilse numarasını yazıp Enter&apos;a basın.
                Geçemeyenin nedeni yazar; yine de alacaksanız Yine de
                geçir&apos;e basıp nedenini yazın. Kart numarası kişinin
                sayfasında Numarası bölümündedir.
              </p>
            ),
            keywords: ["giriş", "kart", "qr", "turnike", "kapı"],
            screens: ["gate"],
            route: { view: "gate" as const },
          },
        ]
      : []),
    ...(menu.includes("visitors")
      ? [
          {
            id: "visitor",
            title: "Ziyaretçi yazmak",
            summary: `${term("visitor.plural")} > Yeni ziyaretçi; giderken Çıktı.`,
            body: (
              <p>
                Adını, nereye ya da kime geldiğini ve varsa araç plakasını
                yazın; giriş saatini program yazar. Giderken satırdaki
                Çıktı&apos;ya basın.
              </p>
            ),
            keywords: ["ziyaretçi", "misafir", "kurye", "plaka"],
            screens: ["visitors"],
            route: { view: "visitors" as const },
          },
        ]
      : []),
    {
      id: "dues",
      title: "Toplu aidat yazmak",
      summary: `${term("dues")} > Toplu aidat.`,
      body: (
        <p>
          Ayı ve son ödeme gününü seçin; program kime ne yazılacağını gösterir,
          onaylayınca borçlar yazılır. Ay ortasında başlayan
          {face.hasRights && " ya da donduran"} yalnız kendi günlerini öder.
          Tümünü aynı yerden geri alabilirsiniz.
        </p>
      ),
      keywords: ["aidat", "toplu", "borç", "ay", "gecikme"],
      screens: ["dues"],
      route: { view: "dues-run" },
    },
    ...(isOfFlats
      ? [
          {
            id: "flat-dues",
            title: "Dairelere aidat başlatmak, muaf ve az ödeyen daire",
            summary: `${term("enrollment.plural")} > Dairelere aidat başlat; tek daire için dairenin ya da ${lower("person.gen")} sayfasında Aidat başlat.`,
            body: (
              <p>
                Aidatı ve ilk günü seçin; aidatı olmayan daireler seçili gelir,
                başlamayacak olanın işaretini kaldırın. Az ödeyen dairenin
                “İndirim (%)” hücresine indirimini, yönetici gibi hiç ödemeyenin
                hücresine 100 yazın; ötekileri boş bırakın. Muaf daireye borç
                yazılmaz, Toplu aidat’ta “Muaf” diye görünür. İndirimi sonradan
                dairenin aidat kaydında değiştirirsiniz. Aidatın fiyatını
                değiştirince yeni tutar ve indirimi bundan sonra yazılacak
                aidatta geçerlidir; yazılmış borç değişmez. Dağıtılan giderlerde
                muafiyet yoktur, o pay ayrıca yazılır.
              </p>
            ),
            keywords: ["muaf", "yönetici", "indirim", "daire", "zam"],
            screens: ["enrollments"],
            route: { view: "enrollments" as const },
          },
        ]
      : []),
    {
      id: "day-end",
      title: "Gün sonu yapmak",
      summary: `${term("cash")} > Diğer işlemler > Gün sonu.`,
      body: (
        <p>
          Kasadaki parayı sayıp yazın. Programdaki tutarla farkı varsa nedenini
          yazın; gün kapanınca o günün kasası değişmez.
        </p>
      ),
      keywords: ["kasa", "gün sonu", "sayım", "fark"],
      screens: ["cash"],
      route: { view: "day-end" },
    },
    ...(isHeld
      ? []
      : [
          {
            id: "account",
            title: "Borcu tek yerde toplamak",
            summary: `${term("dues")} > ${term("account.plural")} > Yeni ${term("account").toLocaleLowerCase("tr-TR")}.`,
            body: (
              <p>
                Birkaç kişinin borcunu aynı kişi ödüyorsa borçları tek yerde
                toplayın: kimin ödediğini ve kimler için ödendiğini seçin.
                Programa geçmeden önceki borcu Diğer işlemler&apos;den Önceki
                borcunu yaz ile girin.
              </p>
            ),
            keywords: ["borç", "aile", "hesap", "önceki borç", "devir"],
            screens: ["dues", "people"] as const,
            route: { view: "dues", tab: "families" } as const,
          },
        ]),
    {
      id: "tabs",
      title: "Sekmeler ve alttaki rakamlar",
      summary: "Açtığınız her sayfa üstte bir sekmedir; rakamlar en alttadır.",
      body: (
        <p>
          Başka sayfaya geçince yazdıklarınız sekmesinde bıraktığınız gibi
          durur. Sekmeyi çarpısıyla kapatın; kaydedilmemiş bir şey varsa program
          sorar. Alttaki rakama basınca sayılan liste açılır. Yanınızda biri
          varsa Gizle&apos;ye basın, tutarlar görünmez.
        </p>
      ),
      keywords: ["sekme", "rakam", "gizle", "borç", "kasa"],
      screens: ["today"],
      route: { view: "today" },
    },
    {
      id: "documents",
      title: "Belge eklemek ve süresini izlemek",
      summary:
        "Kişinin sayfası > Belgeler: dosyayı ekleyin, bitiş gününü yazın.",
      body: (
        <p>
          Belgeler sekmesine dosyayı sürükleyin ya da Ekle düğmesiyle seçin;
          türünü ve bitiş gününü yazın. Süresi yaklaşan ve eksik belgeler
          Bugün&apos;de görünür. Türleri {people} sayfasının Belge türleri
          sekmesinden değiştirin.
        </p>
      ),
      keywords: ["belge", "sağlık raporu", "lisans", "süre", "dosya"],
      screens: ["people"],
      route: { view: "people", tab: "missing" },
    },
    ...(isModuleOn("program")
      ? [
          {
            id: "group",
            title: `${term("group")} değiştirmek`,
            summary:
              "Eski günler olduğu gibi kalır, yenisi seçtiğiniz gün başlar.",
            body: (
              <p>
                Kişinin {term("group.plural")} sekmesinde Değiştir&apos;e basın,
                yeni {group} ve başlangıç gününü seçin. Yaşı ya da {level}{" "}
                uymayan veya dolu olan için program uyarır; isterseniz yine de
                eklersiniz.
              </p>
            ),
            keywords: ["grup", "sınıf", "takım", "değiştir", "kontenjan"],
            screens: ["groups", "people"],
            route: { view: "groups" as const },
          },
        ]
      : []),
    ...(isModuleOn("term")
      ? [
          {
            id: "term",
            title: `Biten ${term("period.acc").toLocaleLowerCase("tr")} kapatmak`,
            summary: `${term("group.plural")} > Diğer işlemler > ${capital(term("period.acc"))} kapat.`,
            body: (
              <p>
                Program {level} geçecekleri ve yeni {lower("group.plural")}{" "}
                listesini önerir; her satırı değiştirebilirsiniz. Süresi biten
                kayıtlar bugünkü fiyatla yenilenir, süresi devam edenler olduğu
                gibi sürer. Önce bütün yoklamaları alın: kapatılan{" "}
                {lower("period")} yeniden açılmaz.
              </p>
            ),
            keywords: ["dönem", "kapat", "seviye", "yeni dönem", "aktar"],
            screens: ["term", "groups"],
            route: { view: "term" as const },
          },
        ]
      : []),
    ...(isHeld
      ? [
          {
            id: "unit",
            title: "Malik ya da kiracı değiştirmek",
            summary: "Eski borç eski kişide kalır, yenisi yeni kişiye yazılır.",
            body: (
              <p>
                Sayfasını açın, Kiracı değiştir ya da Malik değiştir ile yeni
                kişiyi ve başlangıç gününü seçin. Kiracı çıktı ve yerine gelen
                yoksa bunu işaretleyin.
              </p>
            ),
            keywords: ["malik", "kiracı", "daire", "taşınma"],
            screens: ["units"],
            route: { view: "units" as const },
          },
        ]
      : []),
    ...(menu.includes("contracts")
      ? [
          {
            id: "contracts",
            title: `${term("partner")} sözleşmesi eklemek ve yenilemek`,
            summary: `${term("partner.plural")} > Yeni sözleşme; bitince Yenile.`,
            body: (
              <p>
                Firmayı, konusunu ve bitiş gününü yazın. Bitişine az kalan
                sözleşme Bugün&apos;de ve Bitecek sekmesinde görünür;
                sayfasından Yenile ile yeni süreyi yazın. İmzalı kâğıdı Dosyalar
                sekmesine ekleyin.
              </p>
            ),
            keywords: ["sponsor", "firma", "sözleşme", "yenileme", "bitiş"],
            screens: ["contracts", "contract"],
            route: { view: "contracts" as const },
          },
        ]
      : []),
    ...(isHeld && isModuleOn("allocation")
      ? [
          {
            id: "share",
            title: "Gideri dairelere dağıtmak",
            summary: `${term("cash")} > Dağıtılmadı > Dağıt.`,
            body: (
              <p>
                Gideri ve dağıtım anahtarını seçin; her daireye düşen pay
                yazılmadan önce görünür. Sayaca göre dağıtılan giderde önce iki
                okuma gününün sayaçları girilir. Yanlış dağıtım, Dağıtılan
                sekmesinden bütünüyle geri alınır.
              </p>
            ),
            keywords: ["dağıt", "gider", "pay", "anahtar", "ortak", "yakıt"],
            screens: ["cash", "share"],
            route: { view: "cash" as const, tab: "unshared" as const },
          },
          {
            id: "meters",
            title: "Sayaç okumalarını girmek",
            summary: `${term("cash")} > Diğer işlemler > Sayaç okuma.`,
            body: (
              <p>
                Sayacın türünü ve okuma gününü seçin, her dairenin satırına yeni
                göstergeyi yazın. Sayaç değiştiyse yukarıdaki Sayaç değişti ile
                eskisinin son, yenisinin ilk göstergesini girin; kullanım
                ikisinin toplamıdır.
              </p>
            ),
            keywords: ["sayaç", "su", "ısı", "gösterge", "okuma"],
            screens: ["meters"],
            route: { view: "meters" as const },
          },
        ]
      : []),
    ...(isModuleOn("allocation")
      ? [
          {
            id: "budget",
            title: "Yılın bütçesini yapmak",
            summary: `${term("cash")} > Bütçe.`,
            body: (
              <p>
                Yılı seçin, her kalemin yıllık tutarını yazıp kaydedin.
                Gerçekleşen tutar kasadan kendiliğinden gelir; Bütçe raporu
                ikisini yan yana gösterir.
              </p>
            ),
            keywords: ["bütçe", "işletme projesi", "yıllık", "plan"],
            screens: ["budget"],
            route: { view: "budget" as const },
          },
        ]
      : []),
    ...(isHeld
      ? [
          {
            id: "legal",
            title: "Gecikmiş borcu hukuki takibe almak",
            summary: "Ödeyenin sayfası > Diğer işlemler > Hukuki takibe al.",
            body: (
              <p>
                Takibe alınacak gecikmiş borçları seçin; dosya no ve avukat
                bilgisi sonradan da yazılır. Süren dosyalar {term("dues")}{" "}
                sayfasının Hukuki takipte sekmesindedir; tahsilat yapıldıkça
                kalan tutar kendiliğinden azalır.
              </p>
            ),
            keywords: ["icra", "dava", "avukat", "hukuki takip", "takip"],
            screens: ["account", "dues"],
            route: { view: "dues" as const, tab: "legal" as const },
          },
        ]
      : []),
    ...(isHeld && isModuleOn("fund")
      ? [
          {
            id: "fund",
            title: `${term("fund")} açmak ve para istemek`,
            summary: `${term("cash")} > ${term("fund.plural")}: istenen, toplanan, harcanan, kalan.`,
            body: (
              <p>
                Çatı ya da asansör gibi aidat dışında toplanan para için bir fon
                açın, sayfasından Para iste ile tutarı ve ay sayısını yazın. Her
                dairenin borcu yazılmadan önce görünür.
              </p>
            ),
            keywords: ["fon", "demirbaş", "çatı", "ek ödeme", "para iste"],
            screens: ["fund", "levy"],
            route: { view: "cash" as const, tab: "funds" as const },
          },
        ]
      : []),
    {
      id: "merge",
      title: "Aynı kişinin iki kaydını birleştirmek",
      summary: "Kişinin sayfası > Diğer işlemler > Aynı kişiyi birleştir.",
      body: (
        <p>
          Kalacak kaydın sayfasını açın, Diğer işlemler&apos;den Aynı kişiyi
          birleştir&apos;i seçin ve öteki kaydı gösterin. Borç, belgeler ve
          yakınlar kalan kayda geçer; öteki kayıt silinir. Yanlış kaydı
          birleştirdiyseniz aynı menüden Birleştirmeyi geri al&apos;ı seçin:
          öteki kayıt kendi borcu, belgeleri ve yakınlarıyla geri gelir. Kalan
          kayda bu arada yeni bir işlem yazıldıysa birleştirme geri alınmaz.
        </p>
      ),
      keywords: [
        "birleştir",
        "mükerrer",
        "çift kayıt",
        "birleştirmeyi geri al",
      ],
      screens: ["people"],
      route: { view: "people" },
    },
    {
      id: "backup",
      title: "Yedek almak ve geri yüklemek",
      summary:
        "Ayarlar > Yedekleme: otomatik yedek, şimdi yedek al, geri yükle.",
      body: (
        <p>
          Program her gün bir kez ve kapanırken yedek alır. Ayarlar &gt;
          Yedekleme&apos;den hemen yedek alabilir, bir USB belleği ikinci klasör
          seçebilir ve eski bir yedeği geri yükleyebilirsiniz.
        </p>
      ),
      keywords: ["yedek", "geri yükle", "usb"],
      screens: ["settings"],
      route: { view: "settings", section: "backup" },
    },
  ];
};

export { helpOf };

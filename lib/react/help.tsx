import type { HelpArticle } from "@handijitcom/app-kit/react";
import type { ProgramFace } from "@handijitcom/engine-membership-courses-and-dues";

import type { Route } from "./routes";

/** The help panel's articles in the program's words (TASARIM section 11): one per main task. */
const helpOf = ({
  isModuleOn,
  menu,
  term,
}: Pick<
  ProgramFace,
  "isModuleOn" | "menu" | "term"
>): readonly HelpArticle<Route>[] => {
  const people = term("person.plural");
  const person = term("person").toLocaleLowerCase("tr-TR");
  const group = term("group").toLocaleLowerCase("tr-TR");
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
    {
      id: "account",
      title: "Borcu tek yerde toplamak",
      summary: `${people} > Diğer işlemler > ${term("account.plural")} ve borçlar.`,
      body: (
        <p>
          Birkaç kişinin borcunu aynı kişi ödüyorsa ortak bir hesap açın: kimin
          ödediğini ve kimler için ödendiğini seçin. Programa geçmeden önceki
          borcu Diğer işlemler&apos;den Önceki borcunu yaz ile girin.
        </p>
      ),
      keywords: ["borç", "aile", "hesap", "önceki borç", "devir"],
      screens: ["people"],
      route: { view: "accounts" },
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
          Bugün&apos;de görünür. Türleri Ayarlar&apos;dan değiştirin.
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
                yeni {group} ve başlangıç gününü seçin. Yaşı ya da seviyesi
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
    ...(menu.includes("units")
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
    {
      id: "merge",
      title: "Aynı kişinin iki kaydını birleştirmek",
      summary: "Kişinin sayfası > Diğer işlemler > Aynı kişiyi birleştir.",
      body: (
        <p>
          Kalacak kaydın sayfasını açın, Diğer işlemler&apos;den Aynı kişiyi
          birleştir&apos;i seçin ve öteki kaydı gösterin. Borç, belgeler ve
          yakınlar kalan kayda geçer; öteki kayıt silinir.
        </p>
      ),
      keywords: ["birleştir", "mükerrer", "çift kayıt"],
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

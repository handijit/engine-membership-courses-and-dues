import { discountName } from "@handijitcom/app-kit";
import { daysBetween } from "@handijitcom/date";
import type { PlanId } from "@handijitcom/domain-billing-schedule";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import type { Contact, ContactId } from "@handijitcom/domain-party";
import type { companyLetterhead } from "@handijitcom/engine-kit/sqlite";
import {
  CONTACT,
  COURSE_TERMS,
  hasFlatDues,
  membershipError,
  OUTPUT_NAMES,
  rebateOf,
  SCHOOL_TERMS,
  SERVICE,
} from "@handijitcom/engine-membership-courses-and-dues";
import { formatPhone } from "@handijitcom/tr";

import { ENROLLMENT_TYPE, rebateOfSql } from "./dues";
import type { Enrollments } from "./enrollment";
import type { People } from "./people";
import { moneyText } from "./rows";
import { fileName } from "./file-name";
import type { MembershipWorld } from "./world";

type Company = ReturnType<typeof companyLetterhead>;
type Fact = { readonly label: string; readonly value: string };
type Block = { readonly title: string; readonly facts: readonly Fact[] };

const FACTS = `{{#each blocks as block}}
<h2>{{block.title}}</h2>
<table class="hd-table">
<tbody>{{#each block.facts as fact}}<tr><th style="width: 38%">{{fact.label}}</th><td>{{fact.value}}</td></tr>{{/each}}</tbody>
</table>
{{/each}}`;

const SIGNS = `<div class="hd-signs">
{{#each signs as sign}}<div><div class="hd-sign__title">{{sign}}</div><div class="hd-sign__caption">Ad, tarih, imza</div></div>{{/each}}
</div>`;

const CONTRACT: TemplateDefinition = {
  key: "membership.contract",
  name: OUTPUT_NAMES["contract"] as string,
  kind: "contract",
  paper: "A4",
  source: `{{> letterhead}}
${FACTS}
{{#if plan}}
<table class="hd-table">
<thead><tr><th>Ödeme</th><th>Son gün</th><th class="num">Tutar</th></tr></thead>
<tbody>{{#each plan as line}}<tr><td>{{line.name}}</td><td>{{line.dueOn | day}}</td><td class="num">{{line.amount | money}}</td></tr>{{/each}}</tbody>
</table>
{{/if}}
<h2>{{termsTitle}}</h2>
{{#each terms as term}}<p>{{term}}</p>{{/each}}
{{#if notes}}<h2>Özel hususlar</h2>{{#each notes as note}}<p>{{note}}</p>{{/each}}{{/if}}
${SIGNS}
{{> footer}}`,
};

const FORM: TemplateDefinition = {
  key: "membership.enrollment-form",
  name: OUTPUT_NAMES["enrollment-form"] as string,
  kind: "form",
  paper: "A4",
  source: `{{> letterhead}}
${FACTS}
<p>Bilgilerin doğru olduğunu beyan ederim.</p>
${SIGNS}
{{> footer}}`,
};

/** What a blank left for the pen looks like. */
const BLANK = "................................";
const written = (day: string | null): string =>
  day === null || day === "" ? BLANK : day.split("-").reverse().join(".");
const fact = (label: string, value: string | null | undefined): Fact => ({
  label,
  value: value === null || value === undefined || value === "" ? BLANK : value,
});
const numbered = (terms: readonly string[]): string[] =>
  terms.map((term, index) => `${index + 1}. ${term}`);

/** The consumer's way to complain, on every consumer contract (6502, art. 68 and 73). */
const DISPUTE =
  "Uyuşmazlık. Bu sözleşmeden doğan uyuşmazlıkta, kanundaki parasal sınıra göre yerleşim yerinizdeki ya da işlemin yapıldığı yerdeki tüketici hakem heyetine ya da tüketici mahkemesine başvurabilirsiniz.";
const COURSE_REFUND =
  "Ücret iadesi: kurs başlamadan ayrılan kursiyere ücretin yüzde onu dışındaki kısmı; kurs başladıktan sonra ayrılana yüzde on ile aldığı ders saati ücreti dışındaki kısmı, ayrılıştan sonra en geç bir ay içinde iade edilir.";

/** What a price asked for every period is; another is the whole of what is paid. */
const PERIOD_PRICES: Readonly<Record<string, string>> = {
  monthly: "Aylık ücret",
  quarterly: "3 aylık ücret",
  yearly: "Yıllık ücret",
};
const YEAR = 365;
const MONTHS: Readonly<Record<string, number>> = {
  monthly: 1,
  quarterly: 3,
  yearly: 12,
};

/** The contract of an enrolment and its registration form (engine document section 6.4). */
const registerContracts = (
  world: MembershipWorld,
  {
    enrollments,
    people,
  }: {
    readonly enrollments: Enrollments;
    readonly people: People;
  }
): void => {
  const { clock, data, definition, outputs, program, services } = world;
  const { billingSchedule, party, promotions, treasury } = services;

  const load = (id: string) => {
    const row = enrollments.need(id);
    const text = (field: string) => row[field] as string | null;
    const person = party.contacts.get(text("contact") as ContactId) as Contact;
    const guardians = people
      .bonds(person.id)
      .filter(({ kind, isTheirs }) => isTheirs && kind === "guardian");
    const guardian =
      guardians.find(({ isPrimary }) => isPrimary) ?? guardians[0];
    return {
      row,
      text,
      number: text("number") as string,
      contractNo: text("contract_no") ?? (text("number") as string),
      amount: row["net_amount"] as number,
      list: row["list_price"] as number,
      startsOn: text("starts_on") as string,
      endsOn: text("ends_on"),
      service: world
        .record(SERVICE.id)
        .get(text("service") as string) as Record<string, unknown>,
      person,
      guardian:
        guardian === undefined
          ? null
          : (party.contacts.get(guardian.contact as ContactId) as Contact),
    };
  };
  type Loaded = ReturnType<typeof load>;

  const addressOf = ({ address, city, district }: Contact): string =>
    [address, [district, city].filter(Boolean).join(" / ")]
      .filter(Boolean)
      .join(", ");
  const personFacts = (contact: Contact, name: string): Fact[] => [
    fact(name, contact.name),
    fact("T.C. kimlik no", contact.taxNumber),
    fact("Adres", addressOf(contact)),
    fact("Telefon", formatPhone(contact.phoneE164)),
  ];
  const named = (contact: string, kind: string): string =>
    people
      .bonds(contact)
      .filter((bond) => bond.isTheirs && bond.kind === kind)
      .map(({ name, phone }) =>
        [name, phone === null ? "" : formatPhone(phone)]
          .filter(Boolean)
          .join(" ")
      )
      .join(", ");
  /** What the discount given since took off an instalment. */
  const rebateOn = (installment: string): number =>
    (
      data.db
        .prepare(
          `SELECT COALESCE(SUM(${rebateOfSql("r.party_movement_id")}), 0) AS off FROM billingschedule_accrual r
           WHERE r.installment_id = ? AND r.reversal_of IS NULL AND r.reversed_by IS NULL`
        )
        .get(installment) as { off: number }
    ).off;
  const planOf = ({ text }: Loaded) => {
    const plan = text("billing_plan") as PlanId | null;
    return plan === null
      ? []
      : billingSchedule
          .getPlan(plan)
          .installments.filter(({ status }) => status !== "cancelled")
          .map(({ id, amount, dueDate }, index) => ({
            name: `${index + 1}. taksit`,
            dueOn: dueDate,
            amount: amount - rebateOn(id),
          }))
          .filter(({ amount }) => amount > 0);
  };
  /** The discount given on the whole of it after it was written, as it was said. */
  const rebateFacts = (row: Loaded["row"]): Fact[] => {
    const rebate = rebateOf(row);
    return rebate === null
      ? []
      : [fact(discountName(rebate), moneyText(row["rebate_amount"] as number))];
  };
  const priceFacts = ({ amount, list, row, service }: Loaded): Fact[] => {
    const discounts = promotions.applied({
      type: ENROLLMENT_TYPE,
      id: row.id,
    });
    return [
      fact("İlan edilen ücret", moneyText(list)),
      ...(discounts.length === 0
        ? []
        : [
            fact(
              "İndirim",
              discounts
                .map(
                  ({ ruleName, amount: off }) => `${ruleName} ${moneyText(off)}`
                )
                .join(", ")
            ),
          ]),
      ...rebateFacts(row),
      fact(
        `${PERIOD_PRICES[service["billing_period"] as string] ?? "Ödenecek toplam"} (KDV dahil)`,
        moneyText(amount)
      ),
    ];
  };
  /** The account Ayarlar › Firma puts on papers, else the first bank's that has a number. */
  const bankFact = ({ bankAccounts }: Company): Fact =>
    fact(
      "IBAN",
      bankAccounts?.[0]?.iban ??
        treasury
          .listAccounts({ kind: "bank" })
          .map(({ iban }) => iban)
          .find(Boolean)
    );
  const companyFacts = (company: Company): Fact[] => [
    fact("Kurum", company.legalName || company.name),
    fact("Adres", company.address?.replaceAll("\n", ", ")),
    fact("Telefon", company.phone),
  ];

  /** The Ministry's own forms: their headings, order and terms are not changed (MEB Yön. md. 53/1). */
  const official = (loaded: Loaded, company: Company) => {
    const { endsOn, guardian, person, service, startsOn, text } = loaded;
    const isSchool = person.roles.includes("child");
    const units = service["entitlement_amount"] as number | null;
    const home = guardian ?? person;
    const court = [home.district, home.city].filter(Boolean).join(" / ");
    const terms = (isSchool ? SCHOOL_TERMS : COURSE_TERMS).map((term) =>
      term
        .replace("……………………………….", court === "" ? "………………………………." : court)
        .replace("…./…./202…", written(clock.today()))
    );
    return {
      title: isSchool
        ? "Öğrenci kayıt sözleşmesi"
        : "Kursiyer kayıt sözleşmesi",
      blocks: [
        {
          title: "Kurum bilgileri",
          facts: [...companyFacts(company), bankFact(company)],
        },
        {
          title: isSchool ? "Öğrenci bilgileri" : "Kursiyer bilgileri",
          facts: [
            ...personFacts(person, "Adı soyadı"),
            fact("Doğum tarihi", written(person.birthDate)),
            ...(isSchool ? [] : [fact("Öğrenim durumu", null)]),
          ],
        },
        {
          title: "Veli ya da vasi",
          facts:
            guardian === null
              ? [fact("Adı soyadı", null), fact("Telefon", null)]
              : personFacts(guardian, "Adı soyadı"),
        },
        {
          title: "Program",
          facts: [
            fact(
              isSchool ? "Sınıf" : "Öğretim programı",
              isSchool ? text("group_name") : (service["name"] as string)
            ),
            ...(isSchool
              ? []
              : [
                  fact(
                    "Süre (ders saati)",
                    units === null ? null : String(units)
                  ),
                ]),
            fact("Başlangıç", written(startsOn)),
            fact("Bitiş", written(endsOn)),
          ],
        },
        {
          title: "Ücret ve ödemeye ilişkin bilgiler",
          facts: [
            ...(units === null || isSchool
              ? []
              : [
                  fact(
                    "İlan edilen ders saati ücreti",
                    moneyText(Math.round(loaded.list / units))
                  ),
                ]),
            ...priceFacts(loaded),
          ],
        },
      ],
      termsTitle: "Genel hususlar",
      terms,
      notes: isSchool ? [] : [COURSE_REFUND],
      signs: ["Kurum yetkilisi", "Kursiyer ya da veli"].map((sign) =>
        isSchool && sign !== "Kurum yetkilisi" ? "Veli ya da vasi" : sign
      ),
    };
  };

  const creche = (loaded: Loaded, company: Company) => {
    const { endsOn, guardian, person, startsOn, service, text } = loaded;
    return {
      title: "Çocuk kayıt sözleşmesi",
      blocks: [
        { title: "Kuruluş", facts: companyFacts(company) },
        {
          title: "Veli",
          facts:
            guardian === null
              ? [fact("Adı soyadı", null), fact("Telefon", null)]
              : personFacts(guardian, "Adı soyadı"),
        },
        {
          title: "Çocuk ve hizmet",
          facts: [
            fact("Adı soyadı", person.name),
            fact("T.C. kimlik no", person.taxNumber),
            fact("Doğum tarihi", written(person.birthDate)),
            fact(program.term("group"), text("group_name")),
            fact("Hizmet", service["name"] as string),
            fact("Başlangıç", written(startsOn)),
            fact("Bitiş", written(endsOn)),
            fact("İlan edilen aylık ücret", moneyText(loaded.list)),
            ...rebateFacts(loaded.row),
            fact("Aylık ücret (KDV dahil)", moneyText(loaded.amount)),
          ],
        },
      ],
      termsTitle: "Koşullar",
      terms: numbered([
        "Ücret her ayın başında o ay için ödenir. Bir aydan fazlası peşin istenmez, senet alınmaz.",
        "Bu sözleşmede yazmayan hiçbir ad altında ücret, bağış ya da yardım istenmez.",
        "Çocuk en az 15 iş günü süren raporlu hastalıkta gelemezse raporlu süreye düşen ücret iade edilir.",
        "Veli çocuğu yazılı bildirimle istediği zaman ayırabilir. Ayrılıştan sonraki günlere düşen, ödenmiş ücret iade edilir. Kuruluş kapanırsa da aynı kural uygulanır.",
        `Çocuk yalnız veliye ya da velinin yazılı bildirdiği kişilere teslim edilir: ${named(person.id, "pickup") || BLANK}.`,
        "Veli; alerji, sürekli hastalık ve ilaç bilgisini doğru verir, değişikliği hemen bildirir. İlaç yalnız velinin yazılı talimatıyla verilir.",
        "Hastalık ya da kazada kuruluş, veliye hemen haber verir ve gereken acil yardımı çağırır.",
        DISPUTE,
      ]),
      notes: [],
      signs: ["Kuruluş", "Veli"],
    };
  };

  /** A membership's (TKHK md. 52, Abonelik Yön. md. 6); each condition is there when it holds. */
  const subscription = (loaded: Loaded, company: Company) => {
    const { amount, endsOn, guardian, list, person, service, startsOn } =
      loaded;
    const plan = planOf(loaded);
    const freeze = service["freeze_allowance_days"] as number | null;
    const days = endsOn === null ? null : daysBetween(startsOn, endsOn) + 1;
    const months =
      MONTHS[service["billing_period"] as string] ??
      Math.max(1, Math.round((days ?? 30) / 30));
    const rights = service["entitlement_amount"] as number | null;
    const mail = company.email;
    const { isSport = false } = definition.offer;
    // A gym sells a membership, a course an enrolment.
    const [one, whole, during] = isSport
      ? ["Üyelik", "üyeliği", "üyelik"]
      : ["Kayıt", "kaydı", "kayıt"];
    return {
      title: `${one} sözleşmesi`,
      blocks: [
        { title: "İşletme", facts: companyFacts(company) },
        {
          title: isSport ? "Üye" : program.term("person"),
          facts: personFacts(person, "Adı soyadı"),
        },
        ...(guardian === null
          ? []
          : [
              {
                title: "Veli ya da vasi",
                facts: personFacts(guardian, "Adı soyadı"),
              },
            ]),
        {
          title: "Hizmet ve bedel",
          facts: [
            fact("Hizmet", service["name"] as string),
            fact("Başlangıç", written(startsOn)),
            fact("Bitiş", endsOn === null ? "Süresiz" : written(endsOn)),
            ...(rights === null
              ? []
              : [
                  fact(
                    program.term("entitlement"),
                    `${rights} ${{ session: program.lower("lesson"), minute: "dakika", entry: "giriş" }[service["entitlement_unit"] as string] as string}`
                  ),
                ]),
            ...priceFacts(loaded),
          ],
        },
      ],
      termsTitle: "Koşullar",
      terms: numbered([
        "Hizmet. İşletme yukarıdaki hizmeti programına ve çalışma saatlerine göre sunar. Programdaki ve çalışanlardaki değişiklik önceden duyurulur.",
        endsOn === null
          ? `Süre. ${one} süresizdir; siz bitirene kadar sürer.`
          : `Süre. ${one} bitiş tarihinde sona erer; kendiliğinden uzamaz. Bedel ${during} süresince artırılmaz.`,
        ...((freeze ?? 0) > 0
          ? [
              `Dondurma. ${String(freeze)} güne kadar ${whole} dondurabilirsiniz; bitiş tarihi o kadar uzar.`,
            ]
          : []),
        days === null || days >= YEAR
          ? `Bitirme. Neden göstermeden, ceza ödemeden istediğiniz zaman ${whole} bitirebilirsiniz.`
          : `Bitirme. İşletme koşulları değiştirirse ya da hizmetten yararlanmanıza engel geçerli bir nedeniniz olursa ${whole} bitirebilirsiniz.`,
        `Bildirim ve iade. Yazılı bildirim${mail ? ` ya da ${mail} adresine e-posta` : ""} yeterlidir. ${one} en geç 7 gün içinde sonlandırılır. Kullanılmayan döneme düşen ödemeniz, sonraki 15 gün içinde iade edilir.`,
        ...(endsOn !== null && amount < list
          ? [
              `Taahhüt. ${written(endsOn)} tarihine kadar kalma karşılığında aylık ${moneyText(Math.round((list - amount) / months))} indirim aldınız; indirimsiz aylık bedel ${moneyText(Math.round(list / months))}'dir. Erken ayrılırsanız yalnız o güne kadar yararlandığınız indirim toplamı istenir. Bu tutar, kalan ayların bedelinden fazlaysa kalan ayların bedeli esas alınır. Yerleşim yeriniz değişir ve hizmet orada aynı nitelikte sunulamazsa hiçbir bedel istenmez.`,
            ]
          : []),
        ...(plan.length > 1
          ? [
              "Cayma. Sözleşme tarihinden başlayarak 7 gün içinde neden göstermeden cayabilirsiniz; ödediğiniz bedel 7 gün içinde iade edilir. Bu süre içinde sizin onayınızla hizmete başlanırsa cayma hakkı kullanılamaz.",
            ]
          : []),
        "Gecikme. Vadesinde ödenmeyen tutara, 6183 sayılı Kanunun 51. maddesindeki gecikme zammı oranını aşmayan gecikme bedeli uygulanır.",
        "Eksik hizmet. Hizmet işletmenin kusuruyla sözleşmedeki gibi sunulmazsa hizmetin yeniden görülmesini, bedelden indirim yapılmasını ya da sözleşmeden dönmeyi isteyebilirsiniz. Deprem, sel, yangın ya da resmî kapatma kararı yüzünden sunulamayan süre sona eklenir; isterseniz bedeli iade edilir.",
        ...(isSport
          ? [
              "Sağlık. Spora engel bir durumunuz varsa başlamadan önce hekiminize danışınız. İşletmenin can güvenliğine ilişkin sorumluluğu saklıdır.",
            ]
          : []),
        DISPUTE,
      ]),
      notes: [],
      signs: [
        "İşletme",
        guardian === null ? (isSport ? "Üye" : program.term("person")) : "Veli",
      ],
    };
  };

  outputs.register({
    code: "contract",
    fileName: (id) => {
      const { contractNo, person } = load(id);
      return fileName("contract", person.name, contractNo);
    },
    layouts: { A4: CONTRACT },
    title: (id) => {
      const { contractNo, person } = load(id);
      return `${OUTPUT_NAMES["contract"] as string} ${contractNo} · ${person.name}`;
    },
    data: (id, company) => {
      const loaded = load(id);
      const { title, ...paper } = {
        meb: official,
        creche,
        subscription,
      }[
        (loaded.service["refund_regime"] ??
          definition.offer.regime ??
          "subscription") as "meb"
      ](loaded, company);
      return {
        company,
        document: {
          title: title.toLocaleUpperCase("tr"),
          subtitle: `No: ${loaded.contractNo} · Tarih: ${written(clock.today())}`,
        },
        ...paper,
        plan: planOf(loaded),
      };
    },
    frozen: () => true,
  });

  /** The sector's own fields of the person: an allergy, a diet, a chronic illness. */
  const ownFacts = (contact: string): Fact[] => {
    const card = definition.records.find(({ id }) => id === CONTACT.id);
    const row = world.record(CONTACT.id).get(contact) as Record<
      string,
      unknown
    >;
    return Object.entries(card?.fields as Record<string, { label?: unknown }>)
      .filter(([field]) => !Object.hasOwn(CONTACT.fields, field))
      .map(([field, { label }]) =>
        fact(
          program.text(label as never),
          row[field] === true
            ? "Evet"
            : row[field] === false
              ? "Hayır"
              : (row[field] as string | null)
        )
      );
  };
  outputs.register({
    code: "enrollment-form",
    fileName: (id) => {
      const { number, person } = load(id);
      return fileName("enrollment-form", person.name, number);
    },
    layouts: { A4: FORM },
    title: (id) => {
      const { number, person } = load(id);
      return `${OUTPUT_NAMES["enrollment-form"] as string} ${number} · ${person.name}`;
    },
    data: (id, company) => {
      if (hasFlatDues(program.face()))
        throw membershipError("BLOCKED", "Bu programda kayıt formu basılmaz.");
      const loaded = load(id);
      const { guardian, person, text } = loaded;
      const blocks: Block[] = [
        {
          title: program.term("person"),
          facts: [
            ...personFacts(person, "Adı soyadı"),
            fact("Doğum tarihi", written(person.birthDate)),
            fact("E-posta", person.email),
            fact(program.term("group"), text("group_name")),
          ],
        },
        ...(guardian === null
          ? []
          : [
              {
                title: program.term("guardian"),
                facts: personFacts(guardian, "Adı soyadı"),
              },
            ]),
        {
          title: "Güvenlik ve sağlık",
          facts: [
            fact("Acil durumda aranacaklar", named(person.id, "emergency")),
            fact("Teslim alabilecekler", named(person.id, "pickup")),
            ...ownFacts(person.id),
          ],
        },
      ];
      return {
        company,
        document: {
          title: (OUTPUT_NAMES["enrollment-form"] as string).toLocaleUpperCase(
            "tr"
          ),
          subtitle: `No: ${loaded.number} · Tarih: ${written(clock.today())}`,
        },
        blocks,
        signs: [guardian === null ? "İmza" : program.term("guardian")],
      };
    },
  });
};

export { registerContracts };

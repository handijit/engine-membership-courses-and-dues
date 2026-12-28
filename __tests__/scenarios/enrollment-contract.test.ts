import {
  COURSE_TERMS,
  SCHOOL_TERMS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { ServiceOffer } from "@handijitcom/engine-membership-courses-and-dues";
import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Enrolled = { enrollment: string; contact: string; account: string };

const service = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("catalog.service", {
    name: "İngilizce A1",
    kind: "term_course",
    price: 1_600_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "installments",
    ...values,
  });
const enrol = (club: Club, values: Record<string, unknown>): Enrolled =>
  club.call("enrollment.wizard.submit", {
    person: { name: "Elif Kaya" },
    startsOn: TODAY,
    ...values,
  });
/** The paper's text as it is read, tags aside. */
const paper = (club: Club, record: string, output = "contract"): string =>
  club
    .call<{ html: string }>("outputs.render", { output, record })
    .html.replace(/<style>.*?<\/style>/gs, "")
    .replace(/<[^>]+>/g, "\n")
    .replaceAll("&#39;", "'")
    .replaceAll("&quot;", '"')
    .replace(/\n+/g, "\n");
const company = (club: Club): void => {
  const { version } = club.call<Row>("core.company.get");
  club.call("core.company.save", {
    version,
    name: "Mavi Kurs",
    legal_name: "Mavi Kurs Ltd. Şti.",
    address: "Moda Cad. 1",
    phone: "0212 111 22 33",
    email: "bilgi@mavi.example",
  });
};

describe("the contract of an enrolment", () => {
  it("prints the Ministry's trainee contract word for word (MEB Yön. md. 53/1)", () => {
    const club = openClub();
    company(club);
    club.add("treasury.account", {
      name: "Ziraat",
      kind: "bank",
      opening_balance: 0,
      iban: "TR330006100519786457841326",
    });
    const { enrollment, contact } = enrol(club, {
      person: {
        name: "Elif Kaya",
        nationalId: "10000000146",
        birthDate: "2008-04-01",
      },
      guardian: { name: "Ayşe Kaya", phone: "0532 111 22 33" },
      service: service(club, {
        refund_regime: "meb",
        entitlement_unit: "session",
        entitlement_amount: 16,
      }).id,
      installments: 4,
      firstDueOn: "2027-01-05",
    });
    // What was typed in the wizard is on the card, as who they are is.
    expect(club.get("party.contact", contact)).toMatchObject({
      tax_number: "10000000146",
      role: "student",
    });
    const guardian = club.page("party.contact", { search: "Ayşe" })
      .rows[0] as Row;
    expect(guardian["role"]).toBe("guardian");
    club.change("party.contact", guardian, {
      district: "Kadıköy",
      city: "İstanbul",
    });
    const text = paper(club, enrollment);
    for (const term of COURSE_TERMS.slice(0, 8)) expect(text).toContain(term);
    for (const part of [
      "KURSİYER KAYIT SÖZLEŞMESİ",
      "10000000146",
      "01.04.2008",
      "Ayşe Kaya",
      "TR33",
      "16.000,00 TL",
      "1.000,00 TL",
      "4. taksit",
      "05.04.2027",
      "Kadıköy / İstanbul Mahkemelerinin",
      "22.12.2026 tarihinde iki nüsha",
      "Ücret iadesi: kurs başlamadan",
    ])
      expect(text).toContain(part);
    // Looked at, it follows the card: a name typed wrong is put right before it is handed out.
    const rename = (name: string): Row =>
      club.change("party.contact", club.get("party.contact", guardian.id), {
        name,
      });
    rename("Ayşe Kayaoğlu");
    expect(paper(club, enrollment)).toContain("Ayşe Kayaoğlu");
    // Printed, it stays as it was given.
    club.call("outputs.keep", {
      items: [{ output: "contract", record: enrollment }],
    });
    rename("Ayşe Demir");
    expect(paper(club, enrollment)).toContain("Ayşe Kayaoğlu");
  });

  it("prints the pupil contract for a child, with blanks for what is not known", () => {
    const club = openClub({ spec: { roles: ["child", "guardian"] } });
    const { enrollment } = enrol(club, {
      service: service(club, { refund_regime: "meb" }).id,
    });
    const text = paper(club, enrollment);
    for (const term of SCHOOL_TERMS) expect(text).toContain(term);
    expect(text).toContain("ÖĞRENCİ KAYIT SÖZLEŞMESİ");
    expect(text).toContain("................................");
    expect(text).not.toContain("Özel hususlar");
  });

  it("asks for no bill of exchange in a crèche, and names who may fetch the child", () => {
    const club = openClub({ spec: { roles: ["child", "guardian"] } });
    const creche = service(club, {
      refund_regime: "creche",
      billing_period: "monthly",
    });
    const alone = enrol(club, { service: creche.id });
    expect(paper(club, alone.enrollment)).toContain("senet alınmaz");
    const { enrollment, contact } = enrol(club, {
      person: { name: "Can Demir" },
      guardian: { name: "Ece Demir" },
      service: creche.id,
    });
    const aunt = club.person("Hale Demir", { phone: "0532 111 22 33" });
    club.call("party.link", {
      contact,
      related: aunt.id,
      kind: "pickup",
    });
    expect(paper(club, enrollment)).toMatch(
      /teslim edilir: Hale Demir .*532 111 22 33/
    );
  });

  it("says each condition of a membership only where it holds (Abonelik Yön. md. 6)", () => {
    const club = openClub();
    company(club);
    club.add("catalog.discount", {
      name: "Yıllık",
      rate_pct2: 1000,
      when: "manual",
      order_no: 1,
      active: true,
      joins: true,
    });
    const yearly = enrol(club, {
      service: service(club, {
        name: "12 ay",
        price: 1_200_000,
        duration_days: 365,
        freeze_allowance_days: 30,
        freeze_allowance_count: 1,
        entitlement_unit: "entry",
        entitlement_amount: 144,
      }).id,
      guardian: { name: "Ayşe Kaya" },
      discounts: [club.page("catalog.discount").rows[0]?.id],
      installments: 3,
    });
    const long = paper(club, yearly.enrollment);
    for (const part of [
      "144 giriş",
      "3. Dondurma. 30 güne kadar kaydı dondurabilirsiniz",
      "ceza ödemeden istediğiniz zaman",
      "aylık 100,00 TL indirim aldınız; indirimsiz aylık bedel 1.000,00 TL",
      "Cayma. Sözleşme tarihinden",
      "bilgi@mavi.example adresine e-posta",
      "Yıllık 1.200,00 TL",
    ])
      expect(long).toContain(part);
    const short = enrol(club, {
      person: { name: "Can" },
      service: service(club, {
        name: "1 ay",
        billing_period: "once",
        duration_days: 30,
      }).id,
    });
    const text = paper(club, short.enrollment);
    expect(text).toContain("geçerli bir nedeniniz olursa");
    for (const part of ["Dondurma.", "Taahhüt.", "Cayma."])
      expect(text).not.toContain(part);
    const open = enrol(club, {
      person: { name: "Ece" },
      service: service(club, { name: "Aylık", billing_period: "monthly" }).id,
      isFirstCharged: false,
    });
    const endless = paper(club, open.enrollment);
    for (const part of ["Süresiz", "siz bitirene kadar sürer", "Aylık ücret"])
      expect(endless).toContain(part);
    for (const part of ["bitiş tarihinde sona erer", "Spora engel", "Üyelik"])
      expect(endless).not.toContain(part);
  });

  it("speaks as the program sells: a gym's membership, a nursery's own rule", () => {
    const of = (offer: ServiceOffer, days: object = {}): string => {
      const club = openClub({ spec: { offer } });
      company(club);
      const { enrollment } = enrol(club, {
        service: service(club, { billing_period: "monthly", ...days }).id,
      });
      return paper(club, enrollment);
    };
    const gym = of({ isSport: true }, { freeze_allowance_days: 15 });
    for (const part of [
      "ÜYELİK SÖZLEŞMESİ",
      "Spora engel",
      "üyeliği dondurabilirsiniz",
    ])
      expect(gym).toContain(part);
    // A service that names no rule follows the program's.
    expect(of({ regime: "creche" })).toContain("Veli çocuğu yazılı bildirimle");
  });
});

describe("the registration form", () => {
  it("has the card, who to call and the sector's own fields", () => {
    const club = openClub({
      spec: {
        roles: ["child", "guardian"],
        personFields: {
          allergy: { kind: "text", label: "Alerji" },
          diet: { kind: "text", label: "Diyet" },
          has_report: { kind: "boolean", label: "Raporu var" },
          naps: { kind: "boolean", label: "Öğlen uyur" },
        },
      },
    });
    const { id } = service(club);
    const can = club.person("Can Demir", {
      allergy: "Fıstık",
      has_report: true,
      naps: false,
    });
    const { enrollment } = enrol(club, {
      person: { id: can.id },
      guardian: { name: "Ece Demir" },
      service: id,
    });
    const text = paper(club, enrollment, "enrollment-form");
    for (const part of [
      "KAYIT FORMU",
      "Fıstık",
      "Evet",
      "Hayır",
      "Ece Demir",
      "Bilgilerin doğru olduğunu beyan ederim.",
    ])
      expect(text).toContain(part);
    const alone = enrol(club, { service: id });
    expect(paper(club, alone.enrollment, "enrollment-form")).toContain("İmza");
  });
});

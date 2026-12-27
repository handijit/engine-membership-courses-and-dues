import type { JsonValue } from "@handijitcom/data";

/** A ready text of Ayarlar › Mesaj metinleri, in app-kit's `MessageTextDefinition` shape. */
type MessageText = {
  readonly kind: string;
  readonly label: string;
  readonly setting: string;
  /** The marks it fills besides the person's, the company's and its phone. */
  readonly marks: readonly string[];
  /** The module that offers it: a program without the module does not list the text. */
  readonly module: string;
};

const text = (
  kind: string,
  label: string,
  module: string,
  marks: readonly string[]
): MessageText => ({
  kind,
  label,
  setting: `messaging.text.${kind}`,
  marks,
  module,
});

/**
 * The engine's ready texts (engine document section 7.6; ORTAK section 13: the program sends
 * nothing, the user presses Send in WhatsApp). Every text also has the person's mark, {firma}
 * and {telefon}.
 */
const MESSAGE_TEXTS: readonly MessageText[] = Object.freeze([
  text("trial", "Deneme dersi", "leads", ["tarih", "saat"]),
  text("sessionCancelled", "İptal bildirimi", "schedule", [
    "grup",
    "tarih",
    "saat",
  ]),
  text("offer", "Boşalan yer", "leads", ["hizmet", "tarih"]),
  text("documentExpiry", "Belge bitişi", "attachments", ["belge", "tarih"]),
  text("renewal", "Süre bitişi", "enrollment", ["hizmet", "tarih"]),
  text("daySummary", "Gün özeti", "logbook", ["tarih", "özet"]),
  text("late", "Geç varış", "handover", ["saat"]),
  text("routeChange", "Servis değişikliği", "routes", [
    "güzergâh",
    "tarih",
    "değişiklik",
  ]),
  text("invitation", "Davet", "messaging", ["konu", "tarih", "saat", "yer"]),
]);

const TEXTS: Readonly<Record<string, string>> = {
  trial:
    "Merhaba {kişi}, tanışma için sizi {tarih} günü saat {saat} bekliyoruz. Gelemeyecekseniz bize yazın. {firma} {telefon}",
  sessionCancelled:
    "Merhaba {kişi}, {grup} için {tarih} günü saat {saat} programı iptal edildi. Telafi günü ayrıca bildirilecek. {firma}",
  offer:
    "Merhaba {kişi}, beklediğiniz {hizmet} için yer açıldı. {tarih} gününe kadar yanıt verirseniz yeriniz ayrılır. {firma} {telefon}",
  documentExpiry:
    "Merhaba {kişi}, {belge} belgenizin süresi {tarih} günü bitiyor. Yenisini getirmenizi rica ederiz. {firma}",
  renewal:
    "Merhaba {kişi}, {hizmet} süreniz {tarih} günü bitiyor. Yenilemek için bize yazabilirsiniz. {firma} {telefon}",
  daySummary: "Merhaba {kişi}, {tarih} gününün özeti: {özet}. {firma}",
  late: "Merhaba {kişi}, saat {saat} oldu, çocuğunuz henüz gelmedi. Bilgi verir misiniz? {firma} {telefon}",
  routeChange:
    "Merhaba {kişi}, {güzergâh} güzergâhında {tarih} günü için değişiklik: {değişiklik}",
  invitation:
    "Merhaba {kişi}, {tarih} günü saat {saat} {konu} için davetlisiniz. Yer: {yer}. Katılıp katılamayacağınızı yazar mısınız? {firma}",
};

/** The ready texts' first wording, the person said in the program's word (`öğrenci`, `üye`). */
const messageDefaults = (person: string): Readonly<Record<string, string>> =>
  Object.fromEntries(
    MESSAGE_TEXTS.map(({ kind, setting }) => [
      setting,
      (TEXTS[kind] as string).replace("{kişi}", `{${person}}`),
    ])
  );

/** The setting that keeps the kind of business chosen at the first start. */
const SETUP_KIND = "setup.kind";

/** Whether the receipt and the day end's report go to an 80 mm roll instead of a page. */
const RECEIPT_ROLL = "treasury.receiptRoll";

/** Every setting's value until the user changes it; the texts' are `messageDefaults`. */
const SETTING_DEFAULTS: Readonly<Record<string, JsonValue>> = Object.freeze({
  "entitlement.low_threshold": 2,
  "attendance.unclosed_alert_min": 15,
  "attendance.absence_threshold": 3,
  "waitlist.offer_min": 60,
  "gate.repeat_sec": 60,
  "gate.debt_block": false,
  "leads.stage_alert_days": 3,
  "handover.late_min": 20,
  "exams.drop_net": 5,
  "exams.study_miss_pct": 50,
  // Five on the board, three auditors: the fewest an association may have.
  "board.organ_members": 8,
  [RECEIPT_ROLL]: false,
});

export type { MessageText };
export {
  MESSAGE_TEXTS,
  messageDefaults,
  RECEIPT_ROLL,
  SETTING_DEFAULTS,
  SETUP_KIND,
};

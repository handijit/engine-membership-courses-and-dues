/** Each output's name, on screen and as a file, by the code a page asks for it with. */
const OUTPUT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  "account-statement": "Hesap dökümü",
  "call-list": "Arama listesi",
  letter: "Yazı",
  card: "Kart",
  contract: "Kayıt sözleşmesi",
  "enrollment-form": "Kayıt formu",
  payment: "Makbuz",
  "cash-close": "Gün sonu",
  invoice: "Fatura",
  timetable: "Haftalık program",
  "attendance-sheet": "Yoklama föyü",
  "day-summary": "Gün özeti",
  "boarding-sheet": "Servis biniş föyü",
  "report-card": "Karne",
  certificate: "Sertifika",
  "exam-report": "Deneme karnesi",
  squad: "Kafile listesi",
  "meeting-call": "Toplantı çağrısı",
  "attendance-roll": "Hazirun cetveli",
  "proxy-form": "Vekâletname",
  minutes: "Toplantı tutanağı",
  "resolution-book": "Karar defteri",
  "issue-list": "Malzeme teslim listesi",
  "allocation-basis": "Gider dağıtım dökümü",
  "operating-plan": "İşletme projesi",
  "fund-report": "Fon raporu",
  "partner-contract": "Sözleşme",
  "commission-statement": "Hakediş dökümü",
});

/** What a statement's rows stand under where they say whose a debt is. */
const STATEMENT_ABOUT = "Kişi";

/** The letters made from the records (`attachments.letter`). */
const LETTER_KINDS = Object.freeze([
  { value: "membership", label: "Kayıt belgesi" },
  { value: "no-debt", label: "Borcu yoktur yazısı" },
  { value: "dues-notice", label: "Aidat ihtarı" },
  { value: "payment-reminder", label: "Ödeme hatırlatması" },
] as const);

type LetterKind = (typeof LETTER_KINDS)[number]["value"];

export type { LetterKind };
export { LETTER_KINDS, OUTPUT_NAMES, STATEMENT_ABOUT };

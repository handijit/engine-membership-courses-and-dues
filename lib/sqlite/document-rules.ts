import type { DocumentChoiceRules } from "@handijitcom/doc-template";

/** A paper of the business's own, or one whose words are fixed: the note has no place on it. */
const NO_NOTE: DocumentChoiceRules = { note: "never" };
/** What a customer signs: nothing is added to its words, and the business is named with its phone. */
const SIGNED: DocumentChoiceRules = { phone: "always", note: "never" };

/**
 * What each printout does with the company's document choices (Ayarlar, ORTAK section 15). Unsaid,
 * the logo, the phone and the note are the company's to choose, and the rest is always printed: the
 * signature boxes of a contract, a letter, a meeting's papers, a receipt and a day's closing and the
 * VAT of an invoice are never offered.
 */
const DOCUMENT_RULES: Readonly<Record<string, DocumentChoiceRules>> = {
  contract: SIGNED,
  "enrollment-form": SIGNED,
  "partner-contract": SIGNED,
  letter: SIGNED,
  "meeting-call": NO_NOTE,
  "attendance-roll": NO_NOTE,
  "proxy-form": NO_NOTE,
  minutes: NO_NOTE,
  "resolution-book": NO_NOTE,
  "operating-plan": { signs: "on", note: "never" },
  "allocation-basis": NO_NOTE,
  "report-card": { signs: "on" },
  "attendance-sheet": { signs: "on", note: "never" },
  certificate: NO_NOTE,
  card: NO_NOTE,
  "cash-close": NO_NOTE,
  "commission-statement": NO_NOTE,
  "call-list": NO_NOTE,
  "boarding-sheet": NO_NOTE,
  squad: NO_NOTE,
  "issue-list": NO_NOTE,
  report: NO_NOTE,
};

export { DOCUMENT_RULES };

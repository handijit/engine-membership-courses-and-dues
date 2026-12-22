import { ALL_RECORDS } from "@handijitcom/engine-membership-courses-and-dues";
import { auditRecordFields } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

import { screens } from "../support/screens";

/** Their window is given every field of the record (`formFields`), so no field is named in it. */
const WHOLE_FORMS = new Set([
  "employee",
  "exam",
  "expense",
  "fund",
  "level",
  "maintenance",
  "money_account",
  "pay_rule",
  "report_template",
  "share_key",
]);
/** The document's own window (domain-attachment 1.10) asks for these, on the tab "Belgeler". */
const PAPER_FIELDS = new Set(["document.issued_on", "document.expires_on"]);
const isWritten = (line: string): boolean => {
  const [record, field] = line.split(".") as [string, string];
  return (
    WHOLE_FORMS.has(record) ||
    PAPER_FIELDS.has(line) ||
    // The new person's window and "Rolü ve numarası" build the name from the program's roles.
    (record === "contact" && field.startsWith("role_")) ||
    // "Önceki borcunu yaz" on the account, and the import.
    field === "opening_balance"
  );
};

it("asks somewhere for every field a record keeps", () => {
  expect(
    auditRecordFields({ records: ALL_RECORDS, pages: screens() }).filter(
      (line) => !isWritten(line)
    )
  ).toEqual([]);
});

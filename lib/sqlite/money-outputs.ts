import {
  commercialDocumentLiveData,
  commercialDocumentPrintData,
  commercialDocumentTemplates,
} from "@handijitcom/domain-commercial-document";
import { ACCOUNT_LINE_PARTIAL, accountLine } from "@handijitcom/domain-party";
import {
  receiptLiveData,
  receiptPrintData,
  sessionPrintData,
  treasuryTemplates,
} from "@handijitcom/domain-treasury";
import { OUTPUT_NAMES } from "@handijitcom/engine-membership-courses-and-dues";

import type { Accounts } from "./account";
import type { Invoices } from "./invoices";
import type { MembershipWorld } from "./world";

/** The papers of money: the receipt, the day end and the invoice; their look is the packages'. */
const registerMoneyOutputs = (
  { data, outputs, program, services: { treasury } }: MembershipWorld,
  {
    accounts,
    invoices,
  }: { readonly accounts: Accounts; readonly invoices: Invoices }
): void => {
  const templates = treasuryTemplates();
  const receiptOf = (movement: string) =>
    treasury.receiptData(movement as never);
  const sessionOf = (session: string) =>
    treasury.sessionSummary(session as never);
  outputs.register({
    code: "payment",
    layouts: {
      "A5-landscape": templates.receipt,
      "receipt-80": templates.receiptRoll,
    },
    title: (movement) =>
      `${OUTPUT_NAMES["payment"] as string} ${receiptOf(movement).number}`,
    data: (movement, company) =>
      receiptPrintData(receiptOf(movement), { company }),
    frozen: () => true,
    live: (movement) => receiptLiveData(receiptOf(movement)),
  });
  outputs.register({
    code: "cash-close",
    layouts: { A4: templates.closing, "receipt-80": templates.closingRoll },
    data: (session, company) =>
      sessionPrintData(sessionOf(session), { company }),
    // Its status alone: the summary adds up every movement of the day.
    frozen: (session) =>
      data.db
        .prepare(
          "SELECT 1 FROM treasury_session WHERE id = ? AND status = 'closed'"
        )
        .get(session) !== undefined,
  });
  outputs.register({
    code: "invoice",
    layouts: {
      A4: commercialDocumentTemplates(undefined, {
        beforeFooter: ACCOUNT_LINE_PARTIAL,
      }).invoice,
    },
    title: (id) => {
      const document = invoices.need(id);
      return [
        invoices.isReturn(document) ? "İade faturası" : program.term("invoice"),
        document.number,
      ]
        .filter(Boolean)
        .join(" ");
    },
    data: (id, company) => {
      const document = invoices.need(id);
      const charges = document.lines.map(
        ({ origin }) => (origin as { readonly id: string }).id
      );
      return {
        ...commercialDocumentPrintData(document, { company }),
        account: invoices.isReturn(document)
          ? null
          : accountLine(accounts.statement(document.accountId as string), {
              document: document.totals.payable,
              own: invoices.movementsOf(charges),
            }),
      };
    },
    frozen: (id) => invoices.need(id).finalizedAt !== null,
    live: (id) => commercialDocumentLiveData(invoices.need(id)),
  });
};

export { registerMoneyOutputs };

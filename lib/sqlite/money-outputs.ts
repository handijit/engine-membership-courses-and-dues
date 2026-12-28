import {
  commercialDocumentLiveData,
  commercialDocumentPrintData,
  commercialDocumentTemplates,
} from "@handijitcom/domain-commercial-document";
import {
  receiptLiveData,
  receiptPrintData,
  sessionPrintData,
  treasuryTemplates,
} from "@handijitcom/domain-treasury";
import { OUTPUT_NAMES } from "@handijitcom/engine-membership-courses-and-dues";

import type { Invoices } from "./invoices";
import { paidFor } from "./whose";
import type { MembershipWorld } from "./world";

/** The papers of money: the receipt, the day end and the invoice; their look is the packages'. */
const registerMoneyOutputs = (
  { data, outputs, program, services: { treasury } }: MembershipWorld,
  invoices: Invoices
): void => {
  const templates = treasuryTemplates();
  const receiptOf = (movement: string) => {
    const receipt = treasury.receiptData(movement as never);
    const { partyMovementId } = treasury.getMovement(movement as never);
    return {
      ...receipt,
      description:
        (partyMovementId === null ? null : paidFor(data, partyMovementId)) ??
        receipt.description,
    };
  };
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
    // Its row alone: the summary adds up every movement of the day. A day opened again and closed
    // anew is another paper: the first one stays as it was printed.
    frozen: (session) => {
      const closed = data.db
        .prepare(
          "SELECT version FROM treasury_session WHERE id = ? AND status = 'closed'"
        )
        .get(session) as { version: number } | undefined;
      return closed === undefined ? false : `v${String(closed.version)}`;
    },
  });
  outputs.register({
    code: "invoice",
    layouts: {
      // The invoice tells of itself alone: what else is owed is the statement's.
      A4: commercialDocumentTemplates().invoice,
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
    data: (id, company) =>
      commercialDocumentPrintData(invoices.need(id), { company }),
    frozen: (id) => invoices.need(id).finalizedAt !== null,
    live: (id) => commercialDocumentLiveData(invoices.need(id)),
  });
};

export { registerMoneyOutputs };

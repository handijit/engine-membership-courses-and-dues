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

import { formatPhone } from "@handijitcom/tr";

import type { Invoices } from "./invoices";
import { flatOf, paidFor } from "./whose";
import { fileName } from "./file-name";
import type { MembershipWorld } from "./world";

/** The papers of money: the receipt, the day end and the invoice; their look is the packages'. */
const registerMoneyOutputs = (
  { data, outputs, program, services: { treasury } }: MembershipWorld,
  invoices: Invoices
): void => {
  const templates = treasuryTemplates();
  const receiptOf = (movement: string) =>
    treasury.receiptData(movement as never);
  /** Whose the money is, their phone, and what it closed, with the flat it is of. */
  const subjectOf = (movement: string) => {
    const { partyMovementId: credit } = treasury.getMovement(movement as never);
    const whose = data.db
      .prepare(
        `SELECT m.account_id AS account, c.phone_e164 AS phone FROM party_movement m
           JOIN party_account a ON a.id = m.account_id JOIN party_contact c ON c.id = a.contact_id WHERE m.id = ?`
      )
      .get(credit) as { account: string; phone: string } | undefined;
    return whose === undefined
      ? {}
      : {
          partyPhone: formatPhone(whose.phone) ?? "",
          purpose: [
            paidFor(data, credit as string),
            flatOf(data, whose.account)?.code,
          ]
            .filter(Boolean)
            .join(" · "),
        };
  };
  const sessionOf = (session: string) =>
    treasury.sessionSummary(session as never);
  outputs.register({
    code: "payment",
    fileName: (movement) => {
      const { number, partyName } = receiptOf(movement);
      return fileName("payment", partyName, number);
    },
    layouts: {
      "A5-landscape": templates.receipt,
      "receipt-80": templates.receiptRoll,
    },
    title: (movement) => {
      const { number, partyName } = receiptOf(movement);
      return [`${OUTPUT_NAMES["payment"] as string} ${number}`, partyName]
        .filter(Boolean)
        .join(" · ");
    },
    data: (movement, company) =>
      receiptPrintData(receiptOf(movement), {
        company,
        ...subjectOf(movement),
      }),
    frozen: () => true,
    live: (movement) => receiptLiveData(receiptOf(movement)),
  });
  outputs.register({
    code: "cash-close",
    fileName: (_session, _params, { closingDate, openingDate }) =>
      fileName("cash-close", null, closingDate ?? openingDate),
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
    fileName: (id) => {
      const document = invoices.need(id);
      return {
        of: document.party?.name,
        document: invoices.isReturn(document)
          ? "İade faturası"
          : program.term("invoice"),
        detail: document.number ?? "taslak",
      };
    },
    layouts: {
      // The invoice tells of itself alone: what else is owed is the statement's.
      A4: commercialDocumentTemplates().invoice,
    },
    title: (id) => {
      const document = invoices.need(id);
      return [
        [
          invoices.isReturn(document)
            ? "İade faturası"
            : program.term("invoice"),
          document.number,
        ]
          .filter(Boolean)
          .join(" "),
        document.party?.name,
      ]
        .filter(Boolean)
        .join(" · ");
    },
    data: (id, company) => {
      const document = invoices.need(id);
      return commercialDocumentPrintData(document, {
        company,
        purpose: [
          [
            ...new Set(document.lines.map(({ description }) => description)),
          ].join(", "),
          flatOf(data, document.accountId)?.code,
        ]
          .filter(Boolean)
          .join(" · "),
      });
    },
    frozen: (id) => invoices.need(id).finalizedAt !== null,
    live: (id) => commercialDocumentLiveData(invoices.need(id)),
  });
};

export { registerMoneyOutputs };

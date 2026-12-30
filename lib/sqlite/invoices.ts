import { companyVatRate } from "@handijitcom/app-kit";
import { calculateDocument } from "@handijitcom/domain-tax";
import type { AccrualId } from "@handijitcom/domain-billing-schedule";
import { ACCRUAL_SOURCE_TYPE } from "@handijitcom/domain-billing-schedule";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import { documentRecordService } from "@handijitcom/domain-commercial-document/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  membershipError,
  omit,
} from "@handijitcom/engine-membership-courses-and-dues";

import { rebateOfSql } from "./dues";
import type { MembershipWorld } from "./world";

const [SALES_INVOICE, SALES_RETURN] = SALES_INVOICE_TYPES;

/** A charge that may go into an invoice. */
type InvoiceableLine = {
  readonly accrual: string;
  readonly label: string;
  readonly date: string;
  readonly dueOn: string;
  /** What is asked for it now: less what a freeze, an absence or a cancellation took off. */
  readonly amount: number;
  /** The discount given on the whole of its enrolment, which the invoice says on its own. */
  readonly rebate: number;
  readonly vatPct2: number;
  /** Why its service is sold without VAT, as the service's card says; the card has it at the rate 0 alone. */
  readonly exemptionCode: string | null;
  /** The VAT inside the amount, as its invoice will have it. */
  readonly vat: number;
};

type Invoices = {
  readonly record: RecordService;
  readonly need: (id: string) => CommercialDocument;
  readonly isReturn: (document: CommercialDocument) => boolean;
  /** A sale's invoice that was given and stands: what a return may be made of. */
  readonly isIssued: (document: CommercialDocument) => boolean;
  /** The account's charges no invoice stands for. */
  readonly invoiceable: (account: string) => readonly InvoiceableLine[];
  readonly draft: (
    account: string,
    accruals: readonly string[],
    /** Why the lines at the rate 0 whose service does not say it have no VAT. */
    exemption: string | null
  ) => { readonly id: string; readonly version: number };
  /** The lines of an invoice whose charge asks for less now: what its return gives back. */
  readonly returnable: (id: string) => readonly {
    readonly line: string;
    readonly label: string;
    readonly amount: number;
  }[];
  readonly returnDraft: (id: string) => {
    readonly id: string;
    readonly version: number;
  };
  readonly issue: (
    id: string,
    version: number,
    exemption: string | null
  ) => { readonly id: string; readonly number: string };
  /**
   * Takes back an invoice given by mistake: it stays listed with its number, the debts and the
   * payments stay as they are, and its charges can be invoiced again.
   */
  readonly cancel: (id: string) => {
    readonly id: string;
    readonly number: string;
  };
};

/** What a charge asks for: its amount less what a credit of the programme's own closed of it. */
const NET_SQL = `r.amount - COALESCE((SELECT SUM(x.amount) FROM party_allocation x
    JOIN billingschedule_accrual k ON k.party_movement_id = x.credit_id AND k.side = 'credit'
  WHERE x.debit_id = r.party_movement_id AND k.reversal_of IS NULL AND k.reversed_by IS NULL
    AND x.deleted_at IS NULL AND x.reversal_of IS NULL AND x.reversed_by IS NULL), 0)`;

/** What the card of the service a charge is of says. */
const ofService = (column: string): string =>
  `(SELECT s.${column} FROM membership_enrollment e JOIN membership_service s ON s.id = e.service_id
    WHERE e.id = r.source_id OR (r.plan_id IS NOT NULL AND e.billing_plan_id = r.plan_id) LIMIT 1)`;

/** VAT of a charge: its service's, else its revenue item's, else the company's. 0 is a rate, not a blank. */
const VAT_SQL = `COALESCE(${ofService("vat_pct2")},
  (SELECT i.vat_pct FROM billingschedule_revenue_item i WHERE i.id = r.revenue_item_id), ?)`;

/** One piece (UBL "C62") at the amount: an e-invoice asks for each line's unit. */
const priceOf = (amount: number) => ({
  quantity: 10_000 as never,
  unitCode: "C62",
  unitPrice: (amount * 100) as never,
});

const createInvoices = (world: MembershipWorld): Invoices => {
  const {
    clock,
    data,
    services: { documents, invoices },
  } = world;
  const rowsOf = (
    where: string,
    ...params: string[]
  ): Omit<InvoiceableLine, "vat">[] =>
    data.db
      .prepare(
        `SELECT * FROM (SELECT r.id AS accrual, COALESCE(NULLIF(r.description, ''), i.name, 'Borç') AS label, r.date,
           r.due_date AS dueOn, CASE WHEN r.reversed_by IS NULL THEN ${NET_SQL} ELSE 0 END AS amount,
           ${rebateOfSql("r.party_movement_id")} AS rebate, ${VAT_SQL} AS vatPct2,
           ${ofService("exemption_code")} AS exemptionCode
         FROM billingschedule_accrual r LEFT JOIN billingschedule_revenue_item i ON i.id = r.revenue_item_id
         WHERE r.side = 'debit' AND r.reversal_of IS NULL AND ${where} ORDER BY r.due_date, r.created_at, r.id)`
      )
      .all(companyVatRate(world.settings), ...params) as Omit<
      InvoiceableLine,
      "vat"
    >[];
  const isInvoiced = (accrual: string): boolean =>
    invoices.liveInvoices({
      origin: { type: ACCRUAL_SOURCE_TYPE, id: accrual },
    }).length > 0;
  /** The invoice rounds the VAT line by line, so the lines' sum is the invoice's. */
  const vatOf = ({
    amount,
    vatPct2,
  }: Pick<InvoiceableLine, "amount" | "vatPct2">): number =>
    calculateDocument({
      date: clock.today(),
      currency: "TRY",
      rate: null,
      pricesIncludeVat: true,
      vatRounding: "line",
      documentDiscount: null,
      lines: [
        {
          ...priceOf(amount),
          discountRates: [],
          discountAmount: 0 as never,
          vatRate: vatPct2 as never,
          exemptionCode: null,
          specialVatBase: null,
          otv: null,
          withholding: null,
          stopajRate: null,
          otherTaxes: [],
        },
      ],
    }).vatTotal;
  const invoiceable: Invoices["invoiceable"] = (account) =>
    rowsOf("r.account_id = ? AND r.reversed_by IS NULL", account)
      .filter(({ accrual, amount }) => amount > 0 && !isInvoiced(accrual))
      .map((line) => ({ ...line, vat: vatOf(line) }));
  const need: Invoices["need"] = (id) => {
    const document = documents.get(id);
    if (
      document === null ||
      !(SALES_INVOICE_TYPES as readonly string[]).includes(document.type)
    )
      throw membershipError("NOT_FOUND", "Fatura bulunamadı.");
    return document;
  };
  const isStanding = ({
    finalizedAt,
    status,
  }: Pick<CommercialDocument, "finalizedAt" | "status">): boolean =>
    finalizedAt !== null && status !== "cancelled" && status !== "rejected";
  const isIssued: Invoices["isIssued"] = (document) =>
    document.type === SALES_INVOICE && isStanding(document);
  const returnable: Invoices["returnable"] = (id) => {
    const invoice = need(id);
    if (!isIssued(invoice))
      throw membershipError(
        "WRONG_STATUS",
        "İade faturası kesilmiş bir satış faturasından hazırlanır."
      );
    const left = new Map(
      documents
        .remaining(id, SALES_RETURN)
        .map(({ lineId, remaining }) => [lineId, remaining])
    );
    return invoice.lines.flatMap((line) => {
      if (line.origin === null || left.get(line.id) === 0) return [];
      // An accrual is a ledger row: the one a line was made from is always there.
      const [now] = rowsOf("r.id = ?", line.origin.id) as [InvoiceableLine];
      const amount = line.lineTotal - now.amount;
      return amount <= 0
        ? []
        : [{ line: line.id, label: line.description, amount }];
    });
  };

  invoices.ensureSeries();
  // Without a restore: a removed draft is prepared again from charges another invoice may have by then.
  const record = omit(
    documentRecordService(documents, {
      types: [...SALES_INVOICE_TYPES],
      row: (document) => ({
        lacks_e_document:
          isStanding(document) && document.eDocumentNumber === null,
      }),
      filters: {
        // The same rule as `lacks_e_document`, asked of the file: no row is read for it.
        "no-e-document": {
          query: (value) => ({
            lacksEDocument: value === true,
            rejectedNeedsEDocument: false,
          }),
        },
      },
    }),
    "restore"
  ) as unknown as RecordService;
  /** What each of these invoices is for and whom to call, asked once for the whole page. */
  const withAbout = <Item extends { readonly id: string }>(
    rows: readonly Item[]
  ): Item[] => {
    const said = new Map(
      (
        data.db
          .prepare(
            `SELECT d.id, NULLIF(c.phone, '') AS phone,
               (SELECT group_concat(description, ', ') FROM (SELECT DISTINCT l.description FROM commercialdocument_line l
                 WHERE l.document_id = d.id AND l.deleted_at IS NULL ORDER BY l.position)) AS about
             FROM commercialdocument_document d LEFT JOIN party_account a ON a.id = d.account_id
               LEFT JOIN party_contact c ON c.id = a.contact_id
             WHERE d.id IN (SELECT value FROM json_each(?))`
          )
          .all(JSON.stringify(rows.map(({ id }) => id))) as {
          id: string;
          phone: string | null;
          about: string | null;
        }[]
      ).map((row) => [row.id, row])
    );
    return rows.map((row) => ({ ...row, ...said.get(row.id) }));
  };
  return {
    need,
    isIssued,
    isReturn: ({ type }) => type === SALES_RETURN,
    invoiceable,
    returnable,
    record: {
      ...record,
      list: (query) => {
        const page = record.list(query);
        return { ...page, rows: withAbout(page.rows) };
      },
      get: (id) => {
        const row = record.get(id);
        return row === null ? null : (withAbout([row])[0] as typeof row);
      },
    },
    draft: (account, accruals, exemption) => {
      const lines = new Map(
        invoiceable(account).map((line) => [line.accrual, line])
      );
      const { id, version } = documents.createDraft({
        type: SALES_INVOICE,
        date: clock.today(),
        accountId: account,
        pricesIncludeVat: true,
        lines: [...new Set(accruals)].map((accrual) => {
          const line = lines.get(accrual);
          if (line === undefined)
            throw membershipError(
              "CONFLICT",
              "Seçilen satırlardan birinin faturası var ya da borcu kalkmış; listeyi yenileyin."
            );
          return {
            description: line.label,
            ...priceOf(line.amount + line.rebate),
            discountAmount: line.rebate as never,
            vatRate: line.vatPct2 as never,
            exemptionCode:
              line.exemptionCode ?? (line.vatPct2 === 0 ? exemption : null),
            origin: { type: ACCRUAL_SOURCE_TYPE, id: accrual as AccrualId },
          };
        }),
      });
      return { id, version };
    },
    returnDraft: (id) => {
      const back = returnable(id);
      if (back.length === 0)
        throw membershipError(
          "WRONG_STATUS",
          "Bu faturada iade edilecek bir şey yok: borçları olduğu gibi duruyor."
        );
      const amounts = new Map(back.map(({ line, amount }) => [line, amount]));
      const draft = invoices.returnDraft(id, {
        date: clock.today(),
        lines: back.map(({ line }) => ({ line, quantity: 10_000 as never })),
      });
      const written = documents.updateDraft(draft.id, draft.version, {
        lines: draft.lines.map((line) => ({
          id: line.id,
          description: line.description,
          ...priceOf(amounts.get(line.sourceLineId as string) as number),
          vatRate: line.vatRate,
          exemptionCode: line.exemptionCode,
          sourceLineId: line.sourceLineId,
          origin: line.origin,
        })),
      } as never);
      return { id: written.id, version: written.version };
    },
    issue: (id, version, exemption) => {
      need(id);
      const issued = invoices.issue(id, version, { exemption });
      return { id: issued.id, number: issued.number as string };
    },
    cancel: (id) => {
      const invoice = need(id);
      if (invoice.status === "cancelled")
        throw membershipError("CONFLICT", "Bu fatura zaten iptal edilmiş.");
      if (!isStanding(invoice))
        throw membershipError(
          "WRONG_STATUS",
          "Yalnız kesilmiş fatura iptal edilir."
        );
      const { number } = documents.cancel(invoice.id, {
        reason: "Fatura iptal edildi",
        // Never before the invoice: it is dated the day it is issued, and the file's clock only goes forward.
        date: clock.today(),
      });
      return { id, number: number as string };
    },
  };
};

export type { InvoiceableLine, Invoices };
export { createInvoices, SALES_INVOICE, SALES_RETURN };

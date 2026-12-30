import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  INVOICE,
  LEGAL,
  PAY_METHODS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { isExemption } from "@handijitcom/domain-commercial-document";
import type { PayMethod } from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import type { Billing } from "../billing";
import type { DuesRuns } from "../dues-run";
import { accept, day, id, kurus, nothing, reason } from "../input";
import type { Invoices } from "../invoices";
import type { Legal } from "../legal";
import type { MembershipWorld } from "../world";

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Ay seçin.");
const method = z.enum(
  PAY_METHODS.map(({ value }) => value) as [PayMethod, ...PayMethod[]]
);
/** What a debt is, or was; null: it is not there. */
const terms = z.object({ amount: kurus, dueOn: day }).nullable();
const query = { month, services: z.array(id).optional() };
const invoice = z.object({ invoice: id });
/** A draft at the version it was read at. */
const draftOf = invoice.extend({ version: z.number().int().min(1) });
/** Why the lines without VAT that say nothing have none; the screen sends what the user chose. */
const code = z.string().refine(isExemption, "KDV istisna kodunu seçin.");
const exemption = code.nullable().default(null);

/** `billing`: the month's dues, late charges, payments with their receipts, and invoices. */
const billingModule = (
  { bridge, operations, outputs, services }: MembershipWorld,
  {
    billing,
    invoices,
    legal,
    runs,
  }: {
    readonly billing: Billing;
    readonly invoices: Invoices;
    readonly legal: Legal;
    readonly runs: DuesRuns;
  }
): OperationTable => ({
  ...bridge(INVOICE.id, invoices.record),
  ...bridge(LEGAL.id, legal.record),
  ...operationTable(operations, "billing", {
    "billing.run.preview": operation({
      input: z.object(query),
      run: runs.preview,
    }),
    "billing.run.post": operation({
      input: z.object({
        ...query,
        token: id,
        dueOn: day,
        exclude: z.array(id).default([]),
      }),
      write: true,
      run: runs.post,
    }),
    "billing.run.list": operation({ input: nothing, run: runs.list }),
    "billing.run.reverse": operation({
      input: z.object({ month, on: day, reason }),
      write: true,
      run: runs.reverse,
    }),
    "billing.charge": operation({
      input: z.object({
        account: id,
        item: id,
        amount: kurus,
        dueOn: day,
        description: z.string().trim().max(300).default(""),
        contact: id.nullable().default(null),
      }),
      write: true,
      run: billing.charge,
    }),
    "billing.charge.reverse": operation({
      input: z.object({ accrual: id, reason }),
      write: true,
      run: ({ accrual, reason: why }) => billing.takeBack(accrual, why),
    }),
    "billing.charge.get": operation({
      input: z.object({ debt: id }),
      run: ({ debt }) => billing.debt(debt),
    }),
    "billing.charge.undo": operation({
      input: z.object({ debt: id, left: terms, before: terms }),
      write: true,
      run: billing.undo,
    }),
    "billing.charge.change": operation({
      input: z.object({ accrual: id, amount: kurus }),
      write: true,
      run: ({ accrual, amount }) => billing.change(accrual, amount),
    }),
    "billing.late.preview": operation({
      input: z.object({ on: day, accounts: z.array(id).optional() }),
      run: ({ on, accounts }) => billing.late(on, accounts),
    }),
    "billing.late.apply": operation({
      input: z.object({
        on: day,
        bases: z.array(id).min(1, "En az bir satır seçin."),
      }),
      write: true,
      run: ({ on, bases }) => billing.applyLate(on, bases),
    }),
    "billing.setDue": operation({
      input: z.object({ movement: id, dueOn: day }),
      write: true,
      run: ({ movement, dueOn }) => {
        billing.setDue(movement, dueOn);
      },
    }),
    "billing.collect": operation({
      input: z.object({
        account: id,
        contact: id.nullable().default(null),
        amount: kurus,
        method,
        /** Left out: today. */
        on: day.optional(),
      }),
      write: true,
      run: ({ on, ...given }) => {
        const { id: movement, number } = billing.collect({
          ...given,
          ...(on === undefined ? {} : { on }),
        });
        outputs.render({ output: "payment", record: movement });
        return { movement, number };
      },
    }),
    "billing.collect.reverse": operation({
      input: z.object({ movement: id, reason }),
      write: true,
      run: ({ movement, reason: why }) => {
        const back = billing.reversePayment(movement, why);
        // A payment of a closed day goes back with a receipt of its own.
        for (const row of back)
          if (row.number !== null)
            outputs.render({ output: "payment", record: row.id });
        return { movements: back.map((row) => row.id) };
      },
    }),
    "billing.giveBack": operation({
      input: z.object({
        account: id,
        amount: kurus,
        /** Left out: the way it was paid. */
        method: method.nullable().default(null),
        accept,
      }),
      write: true,
      run: (given) => {
        const paid = billing.giveBack(given);
        for (const row of paid)
          if (row.number !== null)
            outputs.render({ output: "payment", record: row.id });
        return { movements: paid.map((row) => row.id) };
      },
    }),
    "billing.payment.detail": operation({
      input: z.object({ movement: id }),
      run: ({ movement }) => billing.payment(movement),
    }),

    "billing.legal.open": operation({
      input: z.object({
        account: id,
        movements: z.array(id).min(1, "En az bir borç seçin."),
        reference: z.string().trim().max(60).default(""),
        note: z.string().trim().max(1000).default(""),
      }),
      undo: "Hukuki takip",
      run: (given) => ({ file: legal.open(given) }),
    }),
    "billing.legal.pursued": operation({
      input: z.object({ account: id }),
      run: ({ account }) => legal.pursued(account),
    }),
    "billing.invoice.lines": operation({
      input: z.object({ account: id }),
      run: ({ account }) => invoices.invoiceable(account),
    }),
    "billing.invoice.draft": operation({
      input: z.object({
        account: id,
        accruals: z.array(id).min(1, "En az bir satır seçin."),
        exemption,
      }),
      write: true,
      run: ({ account, accruals, exemption: chosen }) =>
        invoices.draft(account, accruals, chosen),
    }),
    "billing.invoice.return": operation({
      input: invoice,
      write: true,
      run: ({ invoice: document }) => invoices.returnDraft(document),
    }),
    "billing.invoice.issue": operation({
      input: draftOf.extend({ exemption }),
      write: true,
      run: ({ invoice: document, version, exemption: chosen }) => {
        const issued = invoices.issue(document, version, chosen);
        outputs.render({ output: "invoice", record: issued.id });
        return issued;
      },
    }),
    "billing.invoice.exemption": operation({
      input: draftOf.extend({
        exemption: code,
        lines: z.array(id).optional(),
      }),
      write: true,
      run: ({ invoice: document, version, exemption: chosen, lines }) => {
        invoices.need(document);
        services.invoices.exempt(document, version, chosen, lines);
      },
    }),
    // The invoice alone: the charges it was made of stay, and can be invoiced again.
    "billing.invoice.cancel": operation({
      input: invoice,
      write: true,
      run: ({ invoice: document }) => invoices.cancel(document),
    }),
    "billing.invoice.detail": operation({
      input: invoice,
      run: ({ invoice: documentId }) => {
        const document = invoices.need(documentId);
        return {
          document,
          related: services.invoices.related(documentId),
          canReturn:
            invoices.isIssued(document) &&
            invoices.returnable(documentId).length > 0,
        };
      },
    }),
    "billing.invoice.eInvoice.check": operation({
      input: invoice,
      run: ({ invoice: document }) => services.invoices.check(document),
    }),
    "billing.invoice.eInvoice": operation({
      input: invoice,
      run: ({ invoice: document }) => services.invoices.file(document),
    }),
    "billing.invoice.eArchive.portal": operation({
      input: invoice,
      run: ({ invoice: document }) => services.invoices.portal(document),
    }),
    "billing.invoice.eDocument": operation({
      input: z.object({
        invoice: id,
        number: z.string().trim().max(40),
        uuid: z.string().trim().max(40),
      }),
      write: true,
      run: ({ invoice: document, number, uuid }) => {
        services.invoices.recordEDocument(document, {
          number: number === "" ? null : number,
          uuid: uuid === "" ? null : uuid,
        } as never);
      },
    }),
  }),
});

export { billingModule };

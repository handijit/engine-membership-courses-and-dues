import { useLoad } from "@handijitcom/app-kit/program-react";
import type {
  EArchivePortalSheet,
  SalesInvoiceCheck,
} from "@handijitcom/domain-commercial-document";
import { SalesInvoicePage } from "@handijitcom/domain-commercial-document/react";
import type { SalesInvoiceRow } from "@handijitcom/domain-commercial-document/react";
import { ConfirmDialog } from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { badge, day, long, money, name, phone, text } from "../columns";
import {
  attempt,
  toast,
  useEngine,
  useOption,
  useScreenNavigation,
} from "../kit";
import type { Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { InvoicesTab } from "../routes";

type Invoice = SalesInvoiceRow & {
  readonly version: number;
  readonly account_id?: string;
};

const TONES: Readonly<Record<string, StatusTone>> = {
  draft: "warning",
  issued: "info",
  cancelled: "neutral",
};

/** Faturalar: the invoices made of charges and their returns. */
const InvoicesPage = ({
  tab = "all",
}: {
  readonly tab?: InvoicesTab;
}): ReactElement => {
  const { term } = useEngine();
  const navigation = useScreenNavigation();
  const optionOf = useOption();
  const rows = {
    source: "billing.invoice",
    closed: "final" as const,
    placeholder: "Numara ya da ad",
    onOpen: (row: Row) => navigation.navigate({ view: "invoice", id: row.id }),
    columns: [
      long(name("Kime", "party_name")),
      long(text("about", "Ne için")),
      money("payable", "Tutar"),
      badge("status", "Durum", TONES, (value) =>
        optionOf("invoice", "status", value)
      ),
      day("date", "Tarih"),
      text("number", "Numara"),
      phone(),
      text("e_document_number", "e-Belge no"),
    ],
  };
  return (
    <ListScreen
      title={term("invoice.plural")}
      activeId={tab}
      routeOf={(id) => ({ view: "invoices", tab: id as InvoicesTab })}
      testId="invoices"
      tabs={[
        listTab({
          ...rows,
          id: "all",
          label: "Tümü",
          empty: "Henüz fatura yok.",
          emptyHint:
            "Fatura, kişinin sayfasında borç satırlarından Fatura kes ile kesilir.",
        }),
        listTab({
          ...rows,
          id: "drafts",
          label: "Taslak",
          filters: { status: ["draft"] },
          empty: "Taslak fatura yok.",
        }),
        listTab({
          ...rows,
          id: "missing",
          label: "e-Belgesi girilmemiş",
          filters: { "no-e-document": true },
          empty: "e-Belgesi eksik fatura yok.",
        }),
      ]}
    />
  );
};

/** Fatura: a draft to be issued, an issued one with its e-document and its return. */
const InvoicePage = ({ id }: { readonly id: string }): ReactElement | null => {
  const { call, print, saveFile } = useEngine();
  const navigation = useScreenNavigation();
  // An act of the program's own (issued) draws the page anew.
  const [round, setRound] = useState(0);
  const [cancelling, setCancelling] = useState<Invoice | null>(null);
  const more = useLoad(
    () =>
      call<{ canReturn: boolean }>("billing.invoice.detail", { invoice: id }),
    [id, round]
  );
  return (
    <>
      <SalesInvoicePage<Invoice>
        key={round}
        id={id}
        onBack={() => navigation.navigate({ view: "invoices" })}
        port={{
          get: async (invoice) => {
            const [row, detail] = await Promise.all([
              call<Invoice>("billing.invoice:get", invoice),
              call<Pick<Invoice, "related">>("billing.invoice.detail", {
                invoice,
              }),
            ]);
            return { ...row, related: detail.related ?? [] };
          },
          print: (record) => print({ output: "invoice", record }),
          // The page asks once why the lines without VAT have none, when a card does not say it.
          issue: async ({ version }, exemption) => {
            await call("billing.invoice.issue", {
              invoice: id,
              version,
              exemption,
            });
            more.reload();
          },
          exempt: ({ version }, exemption, lines) =>
            call("billing.invoice.exemption", {
              invoice: id,
              version,
              exemption,
              lines,
            }),
          check: (invoice) =>
            call<SalesInvoiceCheck>("billing.invoice.eInvoice.check", {
              invoice,
            }),
          portal: (invoice) =>
            call<EArchivePortalSheet>("billing.invoice.eArchive.portal", {
              invoice,
            }),
          // Main asks where, writes GİB's file and says its name itself.
          saveFile: async (invoice) => {
            await saveFile({
              channel: "billing.invoice.eInvoice",
              input: { invoice },
            });
            return { fileName: null };
          },
          recordEDocument: (invoice, { number, uuid }) =>
            call("billing.invoice.eDocument", {
              invoice,
              number: number ?? "",
              uuid: uuid ?? "",
            }),
        }}
        onOpenInvoice={(invoice) =>
          navigation.navigate({ view: "invoice", id: invoice })
        }
        actions={(invoice) =>
          invoice.status === "draft"
            ? [
                {
                  id: "remove",
                  label: "Taslağı sil",
                  isDanger: true,
                  onSelect: () =>
                    attempt(async () => {
                      await call("billing.invoice:remove", {
                        id,
                        version: invoice.version,
                      });
                      toast.success("Fatura taslağı silindi.");
                      navigation.replace({ view: "invoices" });
                    }),
                },
              ]
            : [
                ...(more.data?.canReturn === true
                  ? [
                      {
                        id: "return",
                        label: "İade faturası hazırla",
                        isWrite: true,
                        onSelect: () =>
                          attempt(async () => {
                            const draft = await call<{ id: string }>(
                              "billing.invoice.return",
                              { invoice: id }
                            );
                            navigation.navigate({
                              view: "invoice",
                              id: draft.id,
                            });
                          }),
                      },
                    ]
                  : []),
                ...(invoice.status === "cancelled" ||
                invoice.status === "rejected"
                  ? []
                  : [
                      {
                        id: "cancel",
                        label: "Faturayı iptal et",
                        isDanger: true,
                        isWrite: true,
                        onSelect: () => setCancelling(invoice),
                      },
                    ]),
              ]
        }
      />
      {cancelling !== null && (
        <ConfirmDialog
          isOpen
          title="Fatura iptal edilsin mi?"
          description={`${cancelling.number ?? ""} listede "İptal" yazısıyla kalır. Borçlar ve alınan ödemeler değişmez; fatura yeniden kesilebilir.${
            (cancelling.e_document_number ?? "") === ""
              ? ""
              : ` ${cancelling.e_document_number ?? ""} numaralı e-belge burada iptal edilmez, kesildiği yerde ayrıca iptal edin.`
          }`}
          confirmLabel="Faturayı iptal et"
          variant="destructive"
          onClose={() => setCancelling(null)}
          onConfirm={() =>
            attempt(async () => {
              await call("billing.invoice.cancel", { invoice: id });
              setCancelling(null);
              toast.success("Fatura iptal edildi.");
              setRound(round + 1);
            })
          }
        />
      )}
    </>
  );
};

export { InvoicePage, InvoicesPage };

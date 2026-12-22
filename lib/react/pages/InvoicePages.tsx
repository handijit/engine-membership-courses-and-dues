import { useLoad } from "@handijitcom/app-kit/program-react";
import { useNavigation } from "@handijitcom/app-kit/react";
import type {
  EArchivePortalSheet,
  SalesInvoiceCheck,
} from "@handijitcom/domain-commercial-document";
import { SalesInvoicePage } from "@handijitcom/domain-commercial-document/react";
import type { SalesInvoiceRow } from "@handijitcom/domain-commercial-document/react";
import { toast } from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { badge, day, money, name, text } from "../columns";
import { attempt, useEngine, useOption } from "../kit";
import type { Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { InvoicesTab, Route } from "../routes";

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
  const { lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const optionOf = useOption();
  const rows = {
    source: "billing.invoice",
    noun: lower("invoice"),
    placeholder: "Numara ya da ad",
    onOpen: (row: Row) => navigation.navigate({ view: "invoice", id: row.id }),
    columns: [
      name("Numara", "number"),
      day("date", "Tarih"),
      text("party_name", "Kime"),
      badge("status", "Durum", TONES, (value) =>
        optionOf("invoice", "status", value)
      ),
      text("e_document_number", "e-Belge no"),
      money("payable", "Tutar"),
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
        listTab({
          ...rows,
          id: "all",
          label: "Tümü",
          empty: "Henüz fatura yok.",
          emptyHint:
            "Fatura, kişinin Hesap sekmesinden Fatura kes ile borç satırlarından kesilir.",
        }),
      ]}
    />
  );
};

/** Fatura: a draft to be issued, an issued one with its e-document and its return. */
const InvoicePage = ({ id }: { readonly id: string }): ReactElement | null => {
  const { call, print, saveFile } = useEngine();
  const navigation = useNavigation<Route>();
  // An act of the program's own (issued) draws the page anew.
  const [round, setRound] = useState(0);
  const more = useLoad(
    () =>
      call<{ canReturn: boolean }>("billing.invoice.detail", { invoice: id }),
    [id, round]
  );
  return (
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
      nextStep={(invoice) =>
        invoice.status === "draft"
          ? {
              label: "Faturayı kes",
              isWrite: true,
              onClick: () =>
                void attempt(async () => {
                  const { number } = await call<{ number: string }>(
                    "billing.invoice.issue",
                    { invoice: id, version: invoice.version }
                  );
                  toast.success(`${number} numaralı fatura kesildi.`);
                  setRound(round + 1);
                }),
            }
          : null
      }
      actions={(invoice) =>
        invoice.status === "draft"
          ? [
              {
                id: "remove",
                label: "Taslağı sil",
                isDanger: true,
                onSelect: () =>
                  void attempt(async () => {
                    await call("billing.invoice:remove", {
                      id,
                      version: invoice.version,
                    });
                    toast.success("Fatura taslağı silindi.");
                    navigation.navigate({ view: "invoices" });
                  }),
              },
            ]
          : more.data?.canReturn === true
            ? [
                {
                  id: "return",
                  label: "İade faturası hazırla",
                  isWrite: true,
                  onSelect: () =>
                    void attempt(async () => {
                      const draft = await call<{ id: string }>(
                        "billing.invoice.return",
                        { invoice: id }
                      );
                      navigation.navigate({ view: "invoice", id: draft.id });
                    }),
                },
              ]
            : []
      }
    />
  );
};

export { InvoicePage, InvoicesPage };

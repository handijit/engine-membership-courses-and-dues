import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  AccountState,
  ContentCard,
  RecordPage,
  Reference,
  TableCard,
  useAccountStatus,
} from "@handijitcom/app-kit/react";
import { ConfirmDialog, DataTable, formatPhone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AccountPanel, useAccountActions } from "../account";
import {
  attempt,
  numberOf,
  textOf,
  toast,
  today,
  useEngine,
  useOpen,
  useOption,
  useScreenNavigation,
} from "../kit";
import type { Named, Row } from "../kit";
import { LegalCard } from "../legal";

const INVOICE_FIELDS = [
  "tax_number",
  "tax_office",
  "address",
  "district",
  "city",
  "e_invoice",
] as const;

type State = {
  readonly balance: number;
  readonly overdue: number;
  readonly dueDate: string | null;
};

/** Aile ya da daire hesabı: who pays, for whom, and every movement. */
const AccountPage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, term } = useEngine();
  const navigation = useScreenNavigation();
  const open = useOpen();
  const optionOf = useOption();
  const [dialog, setDialog] = useState<"edit" | "invoice" | "remove" | null>(
    null
  );
  const [round, setRound] = useState(0);
  const load = useLoad(
    async () => ({
      row: await call<Row>("party.account:get", id),
      state: await call<State>("party.account.state", { account: id }),
    }),
    [id, round]
  );
  const { row = null, state = null } = load.data ?? {};
  const name = row === null ? term("account") : String(row["name"]);
  const balance = {
    balance: state?.balance ?? 0,
    dueDate: state?.dueDate ?? null,
    overdueAmount: state?.overdue ?? 0,
    today: today(),
  };
  const status = useAccountStatus(balance);
  const changed = (): void => {
    setDialog(null);
    setRound((value) => value + 1);
  };
  const isFlat = row?.["kind"] === "unit";
  /** A firm's account is its contract's: no people in it, its name is on the firm's card. */
  const isFirm = row?.["kind"] === "company";
  const own = useAccountActions(
    row === null ? null : { id, name, isFlat, balance: balance.balance },
    changed
  );
  const members = (row?.["people"] ?? []) as readonly Named[];
  const phone = row === null ? null : textOf(row, "phone");
  return (
    <>
      <RecordPage
        title={name}
        {...(row === null
          ? {}
          : { status, meta: optionOf("account", "kind", row["kind"]) })}
        back={{
          label: term("dues"),
          onClick: () => navigation.navigate({ view: "dues", tab: "families" }),
        }}
        {...(balance.balance > 0
          ? {
              nextStep: {
                label: "Tahsil et",
                isWrite: true,
                onClick: own.collect,
              },
            }
          : balance.balance < 0
            ? {
                nextStep: {
                  label: "Parayı geri ver",
                  isWrite: true,
                  onClick: own.giveBack,
                },
              }
            : {})}
        actions={[
          ...(isFirm
            ? []
            : [
                {
                  id: "edit",
                  label: "Düzenle",
                  isWrite: true,
                  onSelect: () => setDialog("edit"),
                },
              ]),
          {
            id: "invoice",
            label: "Fatura bilgileri",
            isWrite: true,
            onSelect: () => setDialog("invoice"),
          },
          ...own.actions,
          // A flat's account goes with the flat's own history.
          ...(isFlat ||
          isFirm ||
          (row !== null && numberOf(row, "balance") !== 0)
            ? []
            : [
                {
                  id: "remove",
                  label: "Sil",
                  isDanger: true,
                  isWrite: true,
                  onSelect: () => setDialog("remove"),
                },
              ]),
        ]}
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
        testId="account"
        tabs={[
          {
            id: "account",
            label: "Hesap",
            frame: "cards",
            content:
              row === null ? null : (
                <>
                  <ContentCard title="Güncel borç" testId="account-balance">
                    <AccountState balance={balance} />
                  </ContentCard>
                  {isFlat && (
                    <LegalCard key={`legal-${String(round)}`} account={id} />
                  )}
                  {!isFirm && (
                    <TableCard title="Kimler için">
                      <DataTable<Named & { readonly detail: string }>
                        label="Kimler için"
                        rows={[
                          {
                            id: String(row["contact"]),
                            name: String(row["contact_name"]),
                            detail:
                              phone === null
                                ? "Ödeyen"
                                : `Ödeyen · ${formatPhone(phone)}`,
                          },
                          ...members.map((member) => ({
                            ...member,
                            detail: term("person"),
                          })),
                        ]}
                        getRowKey={(each) => each.id}
                        columns={[
                          {
                            key: "name",
                            readOnly: "page",
                            label: "Ad",
                            isAlwaysVisible: true,
                            render: (each) => (
                              <Reference
                                text={each.name}
                                onOpen={open("person", each.id)}
                              />
                            ),
                          },
                          {
                            key: "detail",
                            readOnly: "page",
                            label: "Hesaptaki yeri",
                            render: (each) => each.detail,
                          },
                        ]}
                      />
                    </TableCard>
                  )}
                  <AccountPanel
                    key={round}
                    account={id}
                    onInvoice={own.invoice}
                    onChanged={changed}
                  />
                </>
              ),
          },
        ]}
      />
      {own.dialog}
      {row === null || dialog === null ? null : dialog === "remove" ? (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${name} silinsin mi?`}
          description="Listeden kalkar; kişiler ve hareketler kayıtlarda durur."
          confirmLabel="Sil"
          onClose={() => setDialog(null)}
          onConfirm={() =>
            attempt(async () => {
              await call("party.account:remove", { id, version: row.version });
              navigation.replace({ view: "dues", tab: "families" });
              toast.success(`${name} silindi.`);
            })
          }
        />
      ) : (
        <ProgramRecordDialog
          record="account"
          row={row}
          fields={
            dialog === "invoice"
              ? INVOICE_FIELDS
              : isFlat
                ? ["name", "members"]
                : ["name", "contact", "members"]
          }
          title={dialog === "invoice" ? `Fatura bilgileri · ${name}` : name}
          onClose={() => setDialog(null)}
          onSaved={changed}
        />
      )}
    </>
  );
};

export { AccountPage };

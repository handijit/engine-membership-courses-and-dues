import type { ContractState } from "@handijitcom/engine-membership-courses-and-dues";
import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { ContentCard, RecordPage, TableCard } from "@handijitcom/app-kit/react";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import { DataTable, formatMoney } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton } from "../buttons";
import { contractStatus } from "../contracts";
import {
  AccrueDialog,
  RenewDialog,
  TerminateDialog,
} from "../dialogs/contract";
import { useDebtSaid } from "../debts";
import { ReasonDialog } from "../dialogs/reason";
import { useDocuments } from "../documents";
import { Facts } from "../facts";
import {
  formFields,
  LIST_LIMIT,
  numberOf,
  textOf,
  useEngine,
  useSaid,
  useScreenNavigation,
} from "../kit";
import type { Page, Row } from "../kit";

type Charge = {
  readonly id: string;
  readonly dueOn: string;
  readonly amount: number;
  readonly open: number;
  readonly description: string;
};
type Term = {
  readonly startsOn: string;
  readonly endsOn: string;
  readonly amount: number | null;
};
/** A contract's page (`contracts.view`). */
type ContractView = {
  readonly account: string;
  readonly isPaidToUs: boolean;
  readonly left: number;
  readonly charges: readonly Charge[];
  readonly past: readonly Term[];
};

type Act =
  | "edit"
  | "partner"
  | "renew"
  | "terminate"
  | "accrue"
  | { readonly takeBack: Charge };

/** The signed paper and what else came with it. */
const Files = ({ contract }: { readonly contract: string }): ReactElement => {
  const { call } = useEngine();
  const api = useDocuments();
  const kinds = useLoad(
    () => call<Page>("attachments.kind:list", { limit: LIST_LIMIT }),
    []
  );
  return (
    <AttachmentPanel
      api={api}
      entity={{ type: "contract.contract", id: contract }}
      categories={(kinds.data?.rows ?? []).map((row) => ({
        value: String(row["code"]),
        label: String(row["label"]),
      }))}
      hasOpenButton
      isAddPrimary={false}
    />
  );
};

/** Sözleşme: what was agreed, what is given for it, what is owed of it, its papers. */
const ContractPage = ({
  id,
  tab = "contract",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, print, recordOf, term } = useEngine();
  const navigation = useScreenNavigation();
  const said = useSaid();
  const debtSaid = useDebtSaid();
  const [act, setAct] = useState<Act | null>(null);
  const close = (): void => setAct(null);
  const load = useLoad(async () => {
    const row = await call<Row>("contracts.contract:get", id);
    return {
      row,
      view: await call<ContractView>("contracts.view", { contract: id }),
      partner: await call<Row>(
        "contracts.partner:get",
        textOf(row, "firm") as string
      ),
    };
  }, [id]);
  const { row = null, view = null, partner = null } = load.data ?? {};
  const state = row?.["state"] as ContractState | undefined;
  const isLive = state !== undefined && state !== "terminated";
  const title =
    row === null ? term("partnerContract") : (textOf(row, "partner") as string);
  const saved = (text: string) => (): void => {
    close();
    load.reload();
    void said(text, load.reload);
  };
  const lines = (row === null ? "" : (textOf(row, "scope") ?? ""))
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const canAsk = view?.isPaidToUs === true && isLive && view.left > 0;
  return (
    <>
      <RecordPage
        title={title}
        {...(row === null || state === undefined
          ? {}
          : {
              meta: textOf(row, "subject") as string,
              status: contractStatus(state, numberOf(row, "days_left") ?? 0),
            })}
        back={{
          label: term("partner.plural"),
          onClick: () => navigation.navigate({ view: "contracts" }),
        }}
        {...(state === "ending" || state === "ended"
          ? {
              nextStep: {
                label: "Yenile",
                isWrite: true,
                onClick: () => setAct("renew"),
              },
            }
          : canAsk
            ? {
                nextStep: {
                  label: "Bedeli borç yaz",
                  isWrite: true,
                  onClick: () => setAct("accrue"),
                },
              }
            : {})}
        actions={[
          ...(view?.isPaidToUs === true
            ? [
                {
                  id: "print",
                  label: "Sözleşmeyi yazdır",
                  onSelect: () =>
                    print({ output: "partner-contract", record: id }),
                },
              ]
            : []),
          ...(isLive
            ? [
                {
                  id: "edit",
                  label: "Düzenle",
                  isWrite: true,
                  onSelect: () => setAct("edit"),
                },
              ]
            : []),
          ...(canAsk && state !== "active"
            ? [
                {
                  id: "accrue",
                  label: "Bedeli borç yaz",
                  isWrite: true,
                  onSelect: () => setAct("accrue"),
                },
              ]
            : []),
          ...(state === "active"
            ? [
                {
                  id: "renew",
                  label: "Yenile",
                  isWrite: true,
                  onSelect: () => setAct("renew"),
                },
              ]
            : []),
          ...(view?.isPaidToUs === true
            ? [
                {
                  id: "account",
                  label: "Hesabını aç",
                  onSelect: () =>
                    navigation.navigate({ view: "account", id: view.account }),
                },
              ]
            : []),
          {
            id: "partner",
            label: "Firma bilgilerini düzenle",
            isWrite: true,
            onSelect: () => setAct("partner"),
          },
          ...(isLive && state !== "ended"
            ? [
                {
                  id: "terminate",
                  label: "Sonlandır",
                  isDanger: true,
                  isWrite: true,
                  onSelect: () => setAct("terminate"),
                },
              ]
            : []),
        ]}
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId="contract"
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "contract", id, tab: next })
        }
        tabs={[
          {
            id: "contract",
            label: "Sözleşme",
            frame: "cards",
            content:
              row === null || view === null || partner === null ? null : (
                <>
                  <Facts
                    title="Bilgiler"
                    record="partner_contract"
                    row={row}
                    fields={[
                      "subject",
                      "amount",
                      "starts_on",
                      "ends_on",
                      "warn_days",
                      "note",
                    ]}
                  />
                  <Facts
                    title="Firma"
                    record="partner"
                    row={partner}
                    fields={["phone", "email", "tax_office", "tax_number"]}
                  />
                  {view.past.length > 0 && (
                    <TableCard title="Önceki süreler">
                      <DataTable<Term>
                        label="Önceki süreler"
                        rows={view.past}
                        getRowKey={({ startsOn }) => startsOn}
                        columns={[
                          {
                            key: "startsOn",
                            readOnly: "final",
                            label: "Başlangıç",
                            isAlwaysVisible: true,
                            render: ({ startsOn }) => formatDay(startsOn),
                          },
                          {
                            key: "endsOn",
                            readOnly: "final",
                            label: "Bitiş",
                            render: ({ endsOn }) => formatDay(endsOn),
                          },
                          {
                            key: "amount",
                            readOnly: "final",
                            label: "Bedeli",
                            isMoney: true,
                            render: ({ amount }) =>
                              amount === null ? "–" : formatMoney(amount),
                          },
                        ]}
                      />
                    </TableCard>
                  )}
                </>
              ),
          },
          {
            id: "scope",
            label: view?.isPaidToUs === false ? "Kapsam" : "Haklar",
            count: lines.length,
            frame: "cards",
            content: (
              <ContentCard title={term("partnerScope")}>
                {lines.length === 0 ? (
                  <p>Yazılmamış. Düzenle ile her satıra bir madde yazın.</p>
                ) : (
                  <ol>
                    {lines.map((line, index) => (
                      <li key={`${String(index)} ${line}`}>{line}</li>
                    ))}
                  </ol>
                )}
              </ContentCard>
            ),
          },
          ...(view?.isPaidToUs === true
            ? [
                {
                  id: "payments",
                  label: "Ödemeler",
                  count: view.charges.length,
                  frame: "cards" as const,
                  content: (
                    <TableCard title="Yazılan borçlar">
                      <DataTable<Charge>
                        label="Yazılan borçlar"
                        rows={view.charges}
                        getRowKey={(each) => each.id}
                        emptyMessage="Henüz borç yazılmadı."
                        columns={[
                          {
                            key: "dueOn",
                            readOnly: "final",
                            label: "Son ödeme",
                            isAlwaysVisible: true,
                            render: ({ dueOn }) => formatDay(dueOn),
                          },
                          {
                            key: "description",
                            readOnly: "final",
                            label: "Açıklama",
                            render: ({ description }) => description,
                          },
                          {
                            key: "amount",
                            readOnly: "final",
                            label: "Tutar",
                            isMoney: true,
                            render: ({ amount }) => formatMoney(amount),
                          },
                          {
                            key: "open",
                            readOnly: "final",
                            label: "Ödenmeyen",
                            isMoney: true,
                            render: ({ open }) => formatMoney(open),
                          },
                          {
                            key: "act",
                            srLabel: "İşlemler",
                            align: "end",
                            render: (each) => (
                              <RowButton
                                label="Geri al"
                                onClick={() => setAct({ takeBack: each })}
                              />
                            ),
                          },
                        ]}
                      />
                    </TableCard>
                  ),
                },
              ]
            : []),
          {
            id: "files",
            label: "Dosyalar",
            content: <Files contract={id} />,
          },
        ]}
      />
      {row === null ||
      view === null ||
      partner === null ||
      act === null ? null : act === "edit" ? (
        <ProgramRecordDialog
          record="partner_contract"
          row={row}
          fields={formFields(recordOf("partner_contract")).filter(
            // The firm's name is put right on the firm's own card.
            (field) => field !== "partner"
          )}
          title="Sözleşmeyi düzenle"
          onClose={close}
          onSaved={() => {
            close();
            load.reload();
          }}
        />
      ) : act === "partner" ? (
        <ProgramRecordDialog
          record="partner"
          row={partner}
          fields={formFields(recordOf("partner"))}
          title="Firma bilgileri"
          onClose={close}
          onSaved={() => {
            close();
            load.reload();
          }}
        />
      ) : act === "renew" ? (
        <RenewDialog
          contract={id}
          endsOn={textOf(row, "ends_on") as string}
          amount={row["amount"] as number | null}
          onClose={close}
          onSaved={saved("Sözleşme yenilendi.")}
        />
      ) : act === "terminate" ? (
        <TerminateDialog
          contract={id}
          onClose={close}
          onSaved={saved("Sözleşme sonlandırıldı.")}
        />
      ) : act === "accrue" ? (
        <AccrueDialog
          contract={id}
          left={view.left}
          onClose={close}
          onSaved={load.reload}
        />
      ) : (
        <ReasonDialog
          title="Borcu geri al"
          description={`${act.takeBack.description}, ${formatMoney(act.takeBack.amount)}. Ödenmişse parası hesapta alacak olarak kalır.`}
          submitLabel="Geri al"
          onClose={close}
          onSubmit={async (reason) => {
            await call("billing.charge.reverse", {
              accrual: act.takeBack.id,
              reason,
            });
            load.reload();
            await debtSaid(
              "Borç geri alındı.",
              {
                debt: act.takeBack.id,
                before: {
                  amount: act.takeBack.amount,
                  dueOn: act.takeBack.dueOn,
                },
                left: null,
              },
              load.reload
            );
          }}
        />
      )}
    </>
  );
};

export { ContractPage };

import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { RecordPage, TableCard } from "@handijitcom/app-kit/react";
import { ConfirmDialog, DataTable, formatMoney } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ReasonDialog } from "../dialogs/reason";
import { Facts } from "../facts";
import {
  attempt,
  formFields,
  textOf,
  toast,
  useEngine,
  useScreenNavigation,
} from "../kit";
import type { Row } from "../kit";
import { postedColumns } from "../shares";
import type { PostedShare } from "../shares";

type Spent = {
  readonly id: string;
  readonly date: string;
  readonly description: string;
  readonly amount: number;
};
/** A fund's page (`fund.view`). */
type FundView = {
  readonly collected: number;
  readonly spent: number;
  readonly levies: readonly PostedShare[];
  readonly expenses: readonly Spent[];
};

/** Fon: what was asked of the flats, what they paid, and what it went to. */
const FundPage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, print, recordOf, term } = useEngine();
  const navigation = useScreenNavigation();
  const [act, setAct] = useState<"edit" | "remove" | PostedShare | null>(null);
  const close = (): void => setAct(null);
  const load = useLoad(
    async () => ({
      row: await call<Row>("fund.fund:get", id),
      view: await call<FundView>("fund.view", { fund: id }),
    }),
    [id]
  );
  const { row = null, view = null } = load.data ?? {};
  const back = (): void => navigation.navigate({ view: "cash", tab: "funds" });
  const title = row === null ? term("fund") : (textOf(row, "name") ?? "");
  return (
    <>
      <RecordPage
        title={title}
        {...(view === null
          ? {}
          : {
              meta: `Kalan ${formatMoney(view.collected - view.spent)}`,
              ...(row?.["active"] === false
                ? {
                    status: {
                      label: "Kullanımda değil",
                      tone: "neutral" as const,
                    },
                  }
                : {}),
            })}
        back={{ label: term("fund.plural"), onClick: back }}
        nextStep={{
          label: "Para iste",
          isWrite: true,
          onClick: () => navigation.navigate({ view: "levy", fund: id }),
        }}
        actions={[
          {
            id: "print",
            label: "Fon raporunu yazdır",
            onSelect: () => print({ output: "fund-report", record: id }),
          },
          {
            id: "edit",
            label: "Düzenle",
            isWrite: true,
            onSelect: () => setAct("edit"),
          },
          {
            id: "remove",
            label: "Fonu sil",
            isDanger: true,
            isWrite: true,
            onSelect: () => setAct("remove"),
          },
        ]}
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId="fund"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              row === null || view === null ? null : (
                <>
                  <Facts
                    title="Bilgiler"
                    record="fund"
                    row={row}
                    fields={["target", "asked", "collected", "spent", "left"]}
                  />
                  <TableCard title="İstenen paralar">
                    <DataTable<PostedShare>
                      label="İstenen paralar"
                      rows={view.levies}
                      getRowKey={(each) => each.id}
                      emptyMessage="Henüz para istenmedi."
                      columns={[
                        ...postedColumns({
                          onPrint: (each) =>
                            print({
                              output: "allocation-basis",
                              record: each.id,
                            }),
                          onTakeBack: setAct,
                        }),
                      ]}
                    />
                  </TableCard>
                  <TableCard title="Fondan ödenenler">
                    <DataTable<Spent>
                      label="Fondan ödenenler"
                      rows={view.expenses}
                      getRowKey={(each) => each.id}
                      emptyMessage="Henüz ödeme yok. Bu fonun gider kalemine yazılan gider burada görünür."
                      columns={[
                        {
                          key: "date",
                          readOnly: "final",
                          label: "Tarih",
                          render: ({ date }) => formatDay(date),
                        },
                        {
                          key: "description",
                          readOnly: "final",
                          label: "Açıklama",
                          isAlwaysVisible: true,
                          render: ({ description }) => description,
                        },
                        {
                          key: "amount",
                          readOnly: "final",
                          label: "Tutar",
                          isMoney: true,
                          render: ({ amount }) => formatMoney(amount),
                        },
                      ]}
                    />
                  </TableCard>
                </>
              ),
          },
        ]}
      />
      {row === null || act === null ? null : act === "edit" ? (
        <ProgramRecordDialog
          record="fund"
          row={row}
          fields={formFields(recordOf("fund"))}
          title={title}
          onClose={close}
          onSaved={() => {
            close();
            load.reload();
          }}
        />
      ) : act === "remove" ? (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title="Fon silinsin mi?"
          description="Yalnız para istenmemiş fon silinir."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={() =>
            attempt(async () => {
              await call("fund.fund:remove", { id, version: row.version });
              navigation.replace({ view: "cash", tab: "funds" });
              toast.success("Fon silindi.");
            })
          }
        />
      ) : (
        <TakeBackShareDialog share={act} onClose={close} onDone={load.reload} />
      )}
    </>
  );
};

/** Takes a whole sharing back: every flat's debt of it goes, what was paid stays theirs. */
const TakeBackShareDialog = ({
  share,
  onClose,
  onDone,
}: {
  readonly share: PostedShare;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  return (
    <ReasonDialog
      title={`Dağıtımı geri al · ${share.label}`}
      description="Bütün dairelerin bu borcu silinir. Ödeyenlerin parası hesaplarında alacak olarak kalır."
      submitLabel="Geri al"
      onClose={onClose}
      onSubmit={async (reason) => {
        await call("allocation.run.reverse", { runs: [share.id], reason });
        toast.success("Dağıtım geri alındı.");
        onDone();
      }}
    />
  );
};

export { FundPage, TakeBackShareDialog };

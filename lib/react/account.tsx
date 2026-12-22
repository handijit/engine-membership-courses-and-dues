import { formatDay } from "@handijitcom/app-kit";
import type { ProgramOutputItem } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { StatementTable, TableCard } from "@handijitcom/app-kit/react";
import type {
  RecordAction,
  StatementRange,
  StatementRow,
} from "@handijitcom/app-kit/react";
import type { LetterKind } from "@handijitcom/engine-membership-courses-and-dues";
import { DataTable, formatMoney, StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { NoticeDialog, OpeningDebtDialog } from "./dialogs/account";
import { attempt, today, useEngine } from "./kit";
import type { Named } from "./kit";

type Debt = {
  readonly movement: string;
  readonly label: string;
  readonly date: string;
  readonly dueOn: string;
  readonly open: number;
  readonly isDue: boolean;
  readonly isOverdue: boolean;
};
type StatementLine = Omit<StatementRow, "document"> & {
  readonly label: string;
};

/** The statement's first range: from the first day of last month up to today. */
const firstRange = (): StatementRange => {
  const to = today();
  const [year, month] = to.split("-").map(Number) as [number, number];
  return {
    from: new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10),
    to,
  };
};

/** Hesap: the open debts with their days and every movement of the account. */
const AccountPanel = ({
  account,
}: {
  readonly account: string;
}): ReactElement => {
  const { call, print, excel } = useEngine();
  const [range, setRange] = useState<StatementRange>(firstRange);
  const state = useLoad(
    () => call<{ debts: readonly Debt[] }>("party.account.state", { account }),
    [account]
  );
  const statement = useLoad(
    () =>
      call<{ rows: readonly StatementLine[] }>("party.account.statement", {
        account,
        ...range,
      }),
    [account, range.from, range.to]
  );
  const item = {
    output: "account-statement",
    record: account,
    params: { from: range.from, to: range.to },
  };
  const debts = state.data?.debts ?? [];
  return (
    <>
      {debts.length > 0 && (
        <TableCard title="Açık borçlar">
          <DataTable<Debt>
            label="Açık borçlar"
            rows={debts}
            getRowKey={(row) => row.movement}
            columns={[
              {
                key: "label",
                label: "Borç",
                isAlwaysVisible: true,
                render: (row) => row.label,
              },
              {
                key: "date",
                label: "Tarih",
                render: (row) => formatDay(row.date),
              },
              {
                key: "due",
                label: "Son ödeme",
                render: (row) => (
                  <StatusBadge
                    tone={
                      row.isOverdue ? "danger" : row.isDue ? "warning" : "info"
                    }
                  >
                    {formatDay(row.dueOn)}
                  </StatusBadge>
                ),
              },
              {
                key: "open",
                label: "Kalan",
                isMoney: true,
                render: (row) => formatMoney(row.open),
              },
            ]}
          />
        </TableCard>
      )}
      <StatementTable
        rows={(statement.data?.rows ?? []).map(({ label, ...line }) => ({
          ...line,
          document: { label },
        }))}
        range={range}
        onRangeChange={setRange}
        onPrint={() => void print(item)}
        onExport={() => void excel(item)}
        isLoading={statement.isLoading && statement.data === null}
        error={statement.error}
        onRetry={statement.reload}
        emptyText="Bu tarihler arasında hareket yok."
      />
    </>
  );
};

/**
 * What is done with an account, for the "Diğer işlemler" of the page it stands on: the debt from
 * before the program and the letters its records allow. A letter they do not allow says why.
 */
const useAccountActions = (
  account: (Named & { readonly isFlat: boolean }) | null,
  onChanged: () => void
): {
  readonly actions: readonly RecordAction[];
  readonly dialog: ReactElement | null;
} => {
  const { call, print } = useEngine();
  const [open, setOpen] = useState<"debt" | "notice" | null>(null);
  if (account === null) return { actions: [], dialog: null };
  const letter = (kind: LetterKind) => () =>
    void attempt(async () => {
      await print(
        await call<ProgramOutputItem>("attachments.letter", {
          kind,
          record: account.id,
        })
      );
    });
  const close = (): void => setOpen(null);
  return {
    actions: [
      {
        id: "opening",
        label: "Önceki borcunu yaz",
        isWrite: true,
        onSelect: () => setOpen("debt"),
      },
      {
        id: "reminder",
        label: "Ödeme hatırlatması",
        onSelect: letter("payment-reminder"),
      },
      ...(account.isFlat
        ? [
            {
              id: "notice",
              label: "Aidat ihtarı",
              onSelect: () => setOpen("notice"),
            },
          ]
        : []),
      {
        id: "no-debt",
        label: "Borcu yoktur yazısı",
        onSelect: letter("no-debt"),
      },
    ],
    dialog:
      open === "debt" ? (
        <OpeningDebtDialog
          account={account}
          onClose={close}
          onSaved={() => {
            close();
            onChanged();
          }}
        />
      ) : open === "notice" ? (
        <NoticeDialog account={account} onClose={close} />
      ) : null,
  };
};

export { AccountPanel, useAccountActions };

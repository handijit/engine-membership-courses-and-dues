import { formatDay } from "@handijitcom/app-kit";
import type { ProgramOutputItem } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  StatementTable,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type {
  RecordAction,
  StatementRange,
  StatementRow,
} from "@handijitcom/app-kit/react";
import type { LetterKind } from "@handijitcom/engine-membership-courses-and-dues";
import {
  DataTable,
  formatMoney,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { dateCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import { NoticeDialog, OpeningDebtDialog } from "./dialogs/account";
import { ChargeDialog, CollectFor, DepositDialog } from "./dialogs/collect";
import { DebtDialog, InvoiceDialog, PaymentDialog } from "./dialogs/ledger";
import {
  attempt,
  saveCell,
  today,
  useEngine,
  useScreenNavigation,
} from "./kit";
import type { Named } from "./kit";
import { LegalDialog } from "./legal";

type Debt = {
  readonly movement: string;
  /** The charge that wrote it; null for the debt from before the program. */
  readonly accrual: string | null;
  readonly label: string;
  readonly date: string;
  readonly dueOn: string;
  readonly open: number;
  readonly isOpenWhole: boolean;
  readonly isDue: boolean;
  readonly isOverdue: boolean;
};
type StatementLine = Omit<StatementRow, "document"> & {
  readonly label: string;
  /** The payment the row is of; null for a charge. */
  readonly payment: string | null;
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
  onInvoice,
  onChanged,
}: {
  readonly account: string;
  /** Opens Fatura kes. */
  readonly onInvoice: () => void;
  /** A payment or a charge went back: the page around reads its figures again. */
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, print, excel } = useEngine();
  const [range, setRange] = useState<StatementRange>(firstRange);
  const state = useLoad(
    () => call<{ debts: readonly Debt[] }>("party.account.state", { account }),
    [account]
  );
  const statement = useLoad(
    () =>
      call<{ opening: number; rows: readonly StatementLine[] }>(
        "party.account.statement",
        { account, ...range }
      ),
    [account, range.from, range.to]
  );
  const [debt, setDebt] = useState<Debt | null>(null);
  const [payment, setPayment] = useState<string | null>(null);
  const changed = (): void => {
    state.reload();
    statement.reload();
    onChanged();
  };
  const item = {
    output: "account-statement",
    record: account,
    params: { from: range.from, to: range.to },
  };
  const debts = state.data?.debts ?? [];
  return (
    <>
      {debts.length > 0 && (
        <TableCard
          title="Açık borçlar"
          toolbar={
            <WriteButton
              isNew
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.SMALL}
              onClick={onInvoice}
            >
              Fatura kes
            </WriteButton>
          }
        >
          <DataTable<Debt>
            label="Açık borçlar"
            rows={debts}
            getRowKey={(row) => row.movement}
            columns={[
              {
                key: "label",
                readOnly: "computed",
                label: "Borç",
                isAlwaysVisible: true,
                render: (row) => row.label,
              },
              {
                key: "date",
                readOnly: "computed",
                label: "Tarih",
                render: (row) => formatDay(row.date),
              },
              {
                key: "due",
                label: "Son ödeme",
                edit: dateCell<Debt>({
                  value: ({ dueOn }) => dueOn,
                  onSave: ({ movement }, dueOn) =>
                    dueOn === null
                      ? "Son ödeme gününü seçin."
                      : saveCell(async () => {
                          await call("billing.setDue", { movement, dueOn });
                          changed();
                        }),
                }),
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
                readOnly: "computed",
                label: "Kalan",
                isMoney: true,
                render: (row) => formatMoney(row.open),
              },
              {
                key: "act",
                srLabel: "İşlemler",
                align: "end",
                render: (row) => (
                  <WriteButton
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.SMALL}
                    onClick={() => setDebt(row)}
                  >
                    Değiştir
                  </WriteButton>
                ),
              },
            ]}
          />
        </TableCard>
      )}
      <StatementTable
        rows={(statement.data?.rows ?? []).map(
          ({ label, payment: paid, ...line }) => ({
            ...line,
            document: {
              label,
              ...(paid === null ? {} : { onOpen: () => setPayment(paid) }),
            },
          })
        )}
        // What was owed before the range: the first line of the printed one as well.
        opening={statement.data?.opening ?? 0}
        range={range}
        onRangeChange={setRange}
        onPrint={() => print(item)}
        onExport={() => excel(item)}
        isLoading={statement.isLoading && statement.data === null}
        error={statement.error}
        onRetry={statement.reload}
        emptyText="Bu tarihler arasında hareket yok."
      />
      {debt !== null && (
        <DebtDialog
          debt={debt}
          onClose={() => setDebt(null)}
          onChanged={changed}
        />
      )}
      {payment !== null && (
        <PaymentDialog
          movement={payment}
          onClose={() => setPayment(null)}
          onChanged={changed}
        />
      )}
    </>
  );
};

/**
 * What is done with an account, for the "Diğer işlemler" of the page it stands on: the debt from
 * before the program and the letters its records allow. A letter they do not allow says why.
 */
const useAccountActions = (
  account:
    | (Named & {
        readonly isFlat: boolean;
        /** One of a family, on whose page it is done: what is written and paid is theirs. */
        readonly contact?: string;
      })
    | null,
  onChanged: () => void
): {
  readonly actions: readonly RecordAction[];
  /** Opens Tahsil et: the account's next step. */
  readonly collect: () => void;
  readonly invoice: () => void;
  readonly dialog: ReactElement | null;
} => {
  const { call, print } = useEngine();
  const navigation = useScreenNavigation();
  const [open, setOpen] = useState<
    | "collect"
    | "charge"
    | "deposit"
    | "invoice"
    | "debt"
    | "notice"
    | "legal"
    | null
  >(null);
  if (account === null)
    return {
      actions: [],
      collect: () => undefined,
      invoice: () => undefined,
      dialog: null,
    };
  const letter = (kind: LetterKind) => () =>
    attempt(async () => {
      await print(
        await call<ProgramOutputItem>("attachments.letter", {
          kind,
          record: account.id,
        })
      );
    });
  const close = (): void => setOpen(null);
  const changed = (): void => {
    close();
    onChanged();
  };
  const whose =
    account.contact === undefined ? {} : { contact: account.contact };
  const dialogs = {
    collect: (
      <CollectFor
        account={account}
        {...whose}
        onClose={close}
        onCollected={changed}
      />
    ),
    charge: (
      <ChargeDialog
        account={account}
        {...whose}
        onClose={close}
        onSaved={changed}
      />
    ),
    deposit: (
      <DepositDialog account={account} onClose={close} onSaved={changed} />
    ),
    invoice: (
      <InvoiceDialog
        account={account}
        onClose={close}
        onMade={(id) => navigation.navigate({ view: "invoice", id })}
      />
    ),
    debt: (
      <OpeningDebtDialog account={account} onClose={close} onSaved={changed} />
    ),
    notice: <NoticeDialog account={account} onClose={close} />,
    legal: <LegalDialog account={account} onClose={close} onSaved={changed} />,
  };
  return {
    collect: () => setOpen("collect"),
    invoice: () => setOpen("invoice"),
    actions: [
      {
        id: "charge",
        label: "Borç yaz",
        isWrite: true,
        onSelect: () => setOpen("charge"),
      },
      {
        id: "make-invoice",
        label: "Fatura kes",
        isWrite: true,
        onSelect: () => setOpen("invoice"),
      },
      {
        id: "deposit",
        label: "Teminat al",
        isWrite: true,
        onSelect: () => setOpen("deposit"),
      },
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
            {
              id: "legal",
              label: "Hukuki takibe al",
              isWrite: true,
              onSelect: () => setOpen("legal"),
            },
          ]
        : []),
      {
        id: "no-debt",
        label: "Borcu yoktur yazısı",
        onSelect: letter("no-debt"),
      },
    ],
    dialog: open === null ? null : dialogs[open],
  };
};

export { AccountPanel, useAccountActions };

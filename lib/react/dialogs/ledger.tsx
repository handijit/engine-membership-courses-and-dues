import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { PAY_METHODS } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Button,
  Checkbox,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  ReadOnlyValue,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { attempt, DayField, useEngine, useSave } from "../kit";
import type { Named, Row } from "../kit";
import { PickTable } from "../pick";
import { ReasonDialog } from "./reason";

/** `billing.payment.detail`. */
type Payment = {
  readonly number: string | null;
  readonly method: string | null;
  readonly amount: number;
  readonly date: string;
  readonly accountName: string;
  readonly isTakenBack: boolean;
};

/** A payment as it was taken: its receipt again, or the whole of it back. */
const PaymentDialog = ({
  movement,
  onClose,
  onChanged,
}: {
  readonly movement: string;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}): ReactElement | null => {
  const { call, print } = useEngine();
  const [isReversing, setReversing] = useState(false);
  const { data } = useLoad(
    () => call<Payment>("billing.payment.detail", { movement }),
    [movement]
  );
  if (data === null) return null;
  if (isReversing)
    return (
      <ReasonDialog
        title={`${formatMoney(data.amount)} tahsilatı geri al`}
        description="Kapattığı borçlar yeniden açılır. Kasası kapanmış günün tahsilatı bugün iade olarak yazılır."
        submitLabel="Geri al"
        onClose={onClose}
        onSubmit={async (reason) => {
          await call("billing.collect.reverse", { movement, reason });
          toast.success("Tahsilat geri alındı.");
          onChanged();
        }}
      />
    );
  const facts: readonly (readonly [string, string])[] = [
    ["Tutar", formatMoney(data.amount)],
    ["Tarih", formatDay(data.date)],
    [
      "Ödeme türü",
      PAY_METHODS.find(({ value }) => value === data.method)?.label ?? "–",
    ],
    ["Girdiği hesap", data.accountName],
    ["Makbuz no", data.number ?? "–"],
    ["Durum", data.isTakenBack ? "Geri alındı" : "Geçerli"],
  ];
  return (
    <WriteFormDialog
      isWrite={false}
      isOpen
      onClose={onClose}
      title="Tahsilat"
      cancelLabel="Kapat"
      submitLabel="Makbuzu yazdır"
      onSubmit={() => void print({ output: "payment", record: movement })}
      {...(data.isTakenBack
        ? {}
        : {
            footerNote: (
              <Button
                type="button"
                variant={UIVariant.GHOST}
                onClick={() => setReversing(true)}
              >
                Tahsilatı geri al
              </Button>
            ),
          })}
      size="compact"
      testId="payment-dialog"
    >
      <FormGrid>
        {facts.map(([label, value]) => (
          <FormGridItem key={label} span={6}>
            <ReadOnlyValue label={label} value={value} />
          </FormGridItem>
        ))}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** An open debt: its day put off, or a wrong one taken back. */
const DebtDialog = ({
  debt,
  onClose,
  onChanged,
}: {
  readonly debt: {
    readonly movement: string;
    readonly accrual: string | null;
    readonly label: string;
    readonly dueOn: string;
    readonly open: number;
  };
  readonly onClose: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [dueOn, setDueOn] = useState(debt.dueOn);
  const [isBack, setBack] = useState(false);
  const [isAsking, setAsking] = useState(false);
  const save = useSave(["dueOn"]);
  if (isAsking)
    return (
      <ReasonDialog
        title={`Borcu geri al · ${debt.label}`}
        description="Borç ters kayıtla kapanır; yapılmış ödemesi hesabın başka borcuna geçer."
        submitLabel="Geri al"
        onClose={onClose}
        onSubmit={async (reason) => {
          await call("billing.charge.reverse", {
            accrual: debt.accrual,
            reason,
          });
          toast.success("Borç geri alındı.");
          onChanged();
        }}
      />
    );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={debt.label}
      description={`Kalan ${formatMoney(debt.open)}.`}
      submitLabel={isBack ? "Devam" : "Kaydet"}
      isSubmitting={save.isSaving}
      isDirty={dueOn !== debt.dueOn}
      error={save.error}
      onSubmit={async () => {
        if (isBack) {
          setAsking(true);
          return;
        }
        const isDone = await save.run(() =>
          call("billing.setDue", { movement: debt.movement, dueOn })
        );
        if (!isDone) return;
        toast.success(`Son ödeme günü ${formatDay(dueOn)} oldu.`);
        onClose();
        onChanged();
      }}
      size="compact"
      testId="debt-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <DayField
            label="Son ödeme günü"
            value={dueOn}
            onChange={setDueOn}
            error={save.fieldError("dueOn")}
          />
        </FormGridItem>
        {debt.accrual !== null && (
          <FormGridItem span={12}>
            <Checkbox
              label="Yanlış yazılmış, borcu geri al"
              checked={isBack}
              onChange={(event) => setBack(event.target.checked)}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

type Invoiceable = {
  readonly accrual: string;
  readonly label: string;
  readonly date: string;
  readonly amount: number;
  readonly vatPct2: number;
};

/** Fatura kes: which charges the invoice is of; the draft opens to be checked and issued. */
const InvoiceDialog = ({
  account,
  onClose,
  onMade,
}: {
  readonly account: Named;
  readonly onClose: () => void;
  readonly onMade: (invoice: string) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const save = useSave(["lines"]);
  const { data } = useLoad(
    () =>
      call<readonly Invoiceable[]>("billing.invoice.lines", {
        account: account.id,
      }),
    [account.id]
  );
  const lines = data ?? [];
  const taken = lines.filter(({ accrual }) => !left.has(accrual));
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Fatura kes · ${account.name}`}
      description="Faturası kesilmemiş borç satırları."
      submitLabel="Faturayı kes"
      isSubmitting={save.isSaving}
      isSubmitDisabled={taken.length === 0}
      submitDisabledReason={
        lines.length === 0
          ? "Faturası kesilmemiş satır yok."
          : "En az bir satır seçin."
      }
      footerNote={`Toplam ${formatMoney(taken.reduce((sum, { amount }) => sum + amount, 0))}`}
      error={save.error}
      onSubmit={async () => {
        let invoice = "";
        const isDone = await save.run(async () => {
          ({ id: invoice } = await call<{ id: string }>(
            "billing.invoice.draft",
            { account: account.id, accruals: taken.map((line) => line.accrual) }
          ));
        });
        if (!isDone) return;
        // What the invoice still lacks (the buyer's address) is said over its draft, where it is put right.
        await attempt(async () => {
          const { version } = await call<Row>("billing.invoice:get", invoice);
          const { number } = await call<{ number: string }>(
            "billing.invoice.issue",
            { invoice, version }
          );
          toast.success(`${number} numaralı fatura kesildi.`);
        });
        onMade(invoice);
      }}
      // A table of four columns needs the wider dialog.
      size="standard"
      testId="invoice-dialog"
    >
      <Field label="Satırlar" error={save.fieldError("lines")}>
        {() => (
          <PickTable<Invoiceable>
            label="Faturalanacak satırlar"
            rows={lines}
            keyOf={(row) => row.accrual}
            nameOf={(row) => row.label}
            left={left}
            onChange={setLeft}
            emptyMessage="Faturası kesilmemiş satır yok."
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
                key: "vat",
                label: "KDV",
                isNumeric: true,
                render: (row) => `%${String(row.vatPct2 / 100)}`,
              },
              {
                key: "amount",
                label: "Tutar",
                isMoney: true,
                render: (row) => formatMoney(row.amount),
              },
            ]}
          />
        )}
      </Field>
    </WriteFormDialog>
  );
};

export { DebtDialog, InvoiceDialog, PaymentDialog };

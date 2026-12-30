import { formatDay, formatPct } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { untaxedLines } from "@handijitcom/domain-commercial-document";
import { ExemptionField } from "@handijitcom/domain-commercial-document/react";
import { PAY_METHODS } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Button,
  Checkbox,
  Field,
  formatMoney,
  FormGrid,
  FormGridItem,
  ReadOnlyValue,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  attempt,
  DayField,
  emptyText,
  toast,
  useEngine,
  useSave,
} from "../kit";
import type { Named, Row } from "../kit";
import { PickTable } from "../pick";
import { MoneyField } from "./collect";
import { useDebtSaid } from "../debts";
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
  const printing = useSave();
  const load = useLoad(
    () => call<Payment>("billing.payment.detail", { movement }),
    [movement]
  );
  const { data } = load;
  if (data === null && load.error === null) return null;
  if (isReversing && data !== null)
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
  const facts: readonly (readonly [string, string])[] =
    data === null
      ? []
      : [
          ["Tutar", formatMoney(data.amount)],
          ["Tarih", formatDay(data.date)],
          [
            "Ödeme türü",
            PAY_METHODS.find(({ value }) => value === data.method)?.label ??
              "–",
          ],
          ["Girdiği yer", data.accountName],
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
      isSubmitting={printing.isSaving}
      reads={[load]}
      error={printing.error}
      onSubmit={async () => {
        await printing.run(() =>
          print({ output: "payment", record: movement })
        );
      }}
      {...(data === null || data.isTakenBack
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

/** A debt: its day put off, its amount put right, or a wrong one taken back. A paid one is only taken back. */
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
    readonly amount: number;
    readonly open: number;
    /** Its amount can be put right: nothing of it was paid and it stands alone. */
    readonly isOpenWhole?: boolean;
  };
  readonly onClose: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const said = useDebtSaid();
  const isPaid = debt.open === 0;
  const before = { amount: debt.amount, dueOn: debt.dueOn };
  const [dueOn, setDueOn] = useState(debt.dueOn);
  const [amount, setAmount] = useState<number | null>(debt.open);
  const [isBack, setBack] = useState(false);
  const [isAsking, setAsking] = useState(false);
  const save = useSave(["dueOn", "amount"]);
  const isOther = debt.isOpenWhole === true && amount !== debt.open;
  if (isAsking)
    return (
      <ReasonDialog
        title={`Borcu geri al · ${debt.label}`}
        description="Borç ters kayıtla kapanır; yapılmış ödemesi başka borca geçer."
        submitLabel="Geri al"
        onClose={onClose}
        onSubmit={async (reason) => {
          const { isFinal } = await call<{ isFinal: boolean }>(
            "billing.charge.reverse",
            { accrual: debt.accrual, reason }
          );
          onChanged();
          if (isFinal) toast.success("Borç geri alındı.");
          else
            await said(
              "Borç geri alındı.",
              { debt: debt.movement, before, left: null },
              onChanged
            );
        }}
      />
    );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={debt.label}
      description={
        isPaid
          ? `${formatMoney(debt.amount)}, ödendi. Yanlış yazıldıysa geri alın.`
          : `Kalan ${formatMoney(debt.open)}.`
      }
      submitLabel={isPaid ? "Borcu geri al" : isBack ? "Devam" : "Kaydet"}
      isSubmitting={save.isSaving}
      isDirty={dueOn !== debt.dueOn || isOther}
      error={save.error}
      onSubmit={async () => {
        if (isBack || isPaid) {
          setAsking(true);
          return;
        }
        const isDone = await save.run(
          async () => {
            if (dueOn !== debt.dueOn)
              await call("billing.setDue", { movement: debt.movement, dueOn });
            if (isOther)
              await call("billing.charge.change", {
                accrual: debt.accrual,
                amount,
              });
          },
          { amount: isOther && (amount ?? 0) <= 0 && "Tutarı yazın." }
        );
        if (!isDone) return;
        onClose();
        onChanged();
        await said(
          isOther
            ? `Borç ${formatMoney(amount ?? 0)} oldu.`
            : `Son ödeme günü ${formatDay(dueOn)} oldu.`,
          {
            debt: debt.movement,
            before,
            left: { amount: isOther ? (amount as number) : debt.amount, dueOn },
          },
          onChanged
        );
      }}
      size="compact"
      testId="debt-dialog"
    >
      <FormGrid>
        {!isPaid && (
          <FormGridItem span={12}>
            <DayField
              label="Son ödeme günü"
              value={dueOn}
              onChange={setDueOn}
              error={save.fieldError("dueOn")}
            />
          </FormGridItem>
        )}
        {debt.isOpenWhole === true && !isBack && (
          <FormGridItem span={12}>
            <MoneyField
              label="Tutar"
              value={amount}
              onChange={setAmount}
              error={save.fieldError("amount")}
            />
          </FormGridItem>
        )}
        {debt.accrual !== null && !isPaid && (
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
  /** The VAT inside the amount, as the invoice works it out, and its rate. */
  readonly vat: number;
  readonly vatPct2: number;
  readonly exemptionCode: string | null;
};

/** What the chosen lines come to: the VAT is said here and on no line, by its rate when there are several. */
const totalText = (lines: readonly Invoiceable[]): string => {
  const sumOf = (field: "amount" | "vat"): number =>
    lines.reduce((sum, line) => sum + line[field], 0);
  const [total, vat] = [sumOf("amount"), sumOf("vat")];
  const rates = new Map<number, number>();
  for (const line of lines)
    if (line.vat !== 0)
      rates.set(line.vatPct2, (rates.get(line.vatPct2) ?? 0) + line.vat);
  return [
    `Toplam ${formatMoney(total)}`,
    ...(vat === 0 ? [] : [`KDV hariç ${formatMoney(total - vat)}`]),
    ...(rates.size === 1
      ? [`KDV ${formatMoney(vat)}`]
      : [...rates]
          .toSorted(([a], [b]) => a - b)
          .map(
            ([rate, sum]) =>
              `KDV ${formatPct(rate as never)} ${formatMoney(sum)}`
          )),
  ].join(" · ");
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
  const [exemption, setExemption] = useState<string | null>(null);
  const save = useSave(["lines", "exemption"]);
  const load = useLoad(
    () =>
      call<readonly Invoiceable[]>("billing.invoice.lines", {
        account: account.id,
      }),
    [account.id]
  );
  const lines = load.data ?? [];
  const taken = lines.filter(({ accrual }) => !left.has(accrual));
  // Asked in this window: the invoice is cut as the draft is made, so no second one opens.
  const untaxed = untaxedLines(
    taken.map(({ exemptionCode, vatPct2 }) => ({
      exemptionCode,
      vatRate: vatPct2 as never,
    }))
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Fatura kes · ${account.name}`}
      description="Faturası kesilmemiş borç satırları."
      submitLabel="Faturayı kes"
      isSubmitting={save.isSaving}
      reads={[load]}
      isSubmitDisabled={taken.length === 0}
      submitDisabledReason={
        lines.length === 0
          ? "Faturası kesilmemiş satır yok."
          : "En az bir satır seçin."
      }
      footerNote={totalText(taken)}
      error={save.error}
      onSubmit={async () => {
        let invoice = "";
        const isDone = await save.run(
          async () => {
            ({ id: invoice } = await call<{ id: string }>(
              "billing.invoice.draft",
              {
                account: account.id,
                accruals: taken.map((line) => line.accrual),
                exemption: untaxed.unsaid > 0 ? exemption : null,
              }
            ));
          },
          {
            exemption:
              untaxed.unsaid > 0 &&
              exemption === null &&
              "KDV istisna kodunu seçin.",
          }
        );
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
      // A table of three columns needs the wider dialog.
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
            emptyMessage={emptyText(load, "Faturası kesilmemiş satır yok.")}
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
                key: "amount",
                readOnly: "computed",
                label: "Tutar",
                isMoney: true,
                render: (row) => formatMoney(row.amount),
              },
            ]}
          />
        )}
      </Field>
      <ExemptionField
        untaxed={untaxed}
        value={exemption}
        onChange={setExemption}
        error={save.fieldError("exemption")}
      />
    </WriteFormDialog>
  );
};

export { DebtDialog, InvoiceDialog, PaymentDialog };

import { formatDay } from "@handijitcom/app-kit";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { addDays, addMonths } from "@handijitcom/date";
import { FormGrid, FormGridItem } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  DayField,
  NumberField,
  toast,
  today,
  useEngine,
  useSave,
} from "../kit";
import { MoneyField } from "./collect";
import { ReasonDialog } from "./reason";

/** The most months a price is spread over. */
const MOST_MONTHS = 24;

/** Yenile: a new term from the day after this one's end, a year unless it is written otherwise. */
const RenewDialog = ({
  contract,
  endsOn: before,
  amount: price,
  onClose,
  onSaved,
}: {
  readonly contract: string;
  readonly endsOn: string;
  readonly amount: number | null;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const year = addMonths(before, 12);
  const [endsOn, setEndsOn] = useState(year);
  const [amount, setAmount] = useState(price);
  const save = useSave(["endsOn", "amount"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Sözleşmeyi yenile"
      description={`Yeni süre ${formatDay(addDays(before, 1))} günü başlar.`}
      submitLabel="Yenile"
      isSubmitting={save.isSaving}
      isDirty={endsOn !== year || amount !== price}
      error={save.error}
      onSubmit={async () => {
        if (
          await save.run(() =>
            call("contracts.renew", { contract, endsOn, amount })
          )
        ) {
          onClose();
          onSaved();
        }
      }}
      size="compact"
      testId="renew-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <DayField
            label="Yeni bitiş"
            value={endsOn}
            onChange={setEndsOn}
            min={addDays(before, 1)}
            error={save.fieldError("endsOn")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <MoneyField
            label="Yeni bedeli"
            value={amount}
            onChange={setAmount}
            isRequired={false}
            hint="KDV dahil"
            error={save.fieldError("amount")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Sonlandır: the contract ends before its day, and why. */
const TerminateDialog = ({
  contract,
  onClose,
  onSaved,
}: {
  readonly contract: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [on, setOn] = useState(today);
  return (
    <ReasonDialog
      title="Sözleşmeyi sonlandır"
      description="Yazılmış borçlar durur; istemediğiniz borcu Ödemeler sekmesinden geri alın."
      submitLabel="Sonlandır"
      onClose={onClose}
      onSubmit={async (reason) => {
        await call("contracts.terminate", { contract, on, reason });
        onSaved();
      }}
    >
      <FormGridItem span={12}>
        <DayField label="Son gün" value={on} onChange={setOn} />
      </FormGridItem>
    </ReasonDialog>
  );
};

/** Borç yaz: the price as a debt of the sponsor, at once or month by month. */
const AccrueDialog = ({
  contract,
  left,
  onClose,
  onSaved,
}: {
  readonly contract: string;
  /** What of the price no debt is written for yet. */
  readonly left: number;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [amount, setAmount] = useState<number | null>(left);
  const [months, setMonths] = useState("1");
  const [first] = useState(() => addDays(today(), 7));
  const [dueOn, setDueOn] = useState(first);
  const save = useSave(["amount", "months", "dueOn"]);
  const count = Number(months);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Bedeli borç yaz"
      submitLabel="Borcu yaz"
      isSubmitting={save.isSaving}
      isDirty={amount !== left || months !== "1" || dueOn !== first}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("contracts.accrue", {
              contract,
              amount,
              dueOn,
              months: count,
            }),
          {
            amount: (amount ?? 0) <= 0 && "Tutarı yazın.",
            months:
              (count < 1 || count > MOST_MONTHS) &&
              `1 ile ${String(MOST_MONTHS)} arasında yazın.`,
          }
        );
        if (!isDone) return;
        onClose();
        onSaved();
        toast.success(
          count === 1 ? "Borç yazıldı." : `${months} aylık borç yazıldı.`
        );
      }}
      size="compact"
      testId="accrue-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <NumberField
            label="Kaç ayda ödensin"
            value={months}
            onChange={setMonths}
            error={save.fieldError("months")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label={count > 1 ? "İlk ödeme günü" : "Son ödeme günü"}
            value={dueOn}
            onChange={setDueOn}
            error={save.fieldError("dueOn")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { AccrueDialog, RenewDialog, TerminateDialog };

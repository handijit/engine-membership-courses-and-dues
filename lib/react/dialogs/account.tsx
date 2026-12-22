import { WriteFormDialog } from "@handijitcom/app-kit/react";
import type { ProgramOutputItem } from "@handijitcom/app-kit";
import { addDays } from "@handijitcom/date";
import {
  Field,
  FormGrid,
  FormGridItem,
  Input,
  MoneyInput,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { attempt, DayField, today, useEngine, useSaid, useSave } from "../kit";
import type { Named } from "../kit";

/** Önceki borç: what the account owed before the program; written again, it takes its place. */
const OpeningDebtDialog = ({
  account,
  onClose,
  onSaved,
}: {
  readonly account: Named;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [amount, setAmount] = useState<number | null>(null);
  const [on, setOn] = useState(today);
  const said = useSaid();
  const save = useSave(["amount", "on"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Önceki borç · ${account.name}`}
      description="Programa geçmeden önceki borcu. Yeniden yazılırsa eskisinin yerine geçer."
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={amount !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () => call("party.openingDebt", { account: account.id, amount, on }),
          { amount: amount === null && "Tutarı yazın." }
        );
        if (!isDone) return;
        onSaved();
        await said("Önceki borç kaydedildi.", onSaved);
      }}
      size="compact"
      testId="opening-debt-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Tutar" isRequired error={save.fieldError("amount")}>
            {(props) => (
              <MoneyInput
                {...props}
                minorDigits={2}
                currency="TL"
                value={amount}
                onChange={setAmount}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <DayField
            label="Hangi günün borcu"
            value={on}
            onChange={setOn}
            max={today()}
            error={save.fieldError("on")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Days a notice gives to pay in, unless another day is written. */
const NOTICE_DAYS = 7;

/** Aidat ihtarı: the day to pay by and who signs; then the letter is shown as it prints. */
const NoticeDialog = ({
  account,
  onClose,
}: {
  readonly account: Named;
  readonly onClose: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const [dueBy, setDueBy] = useState(() => addDays(today(), NOTICE_DAYS));
  const [signer, setSigner] = useState("");
  const save = useSave(["dueBy", "signer"]);
  // A letter only reads the records: a read-only program prints it too.
  return (
    <WriteFormDialog
      isWrite={false}
      isOpen
      onClose={onClose}
      title={`Aidat ihtarı · ${account.name}`}
      submitLabel="İhtarı hazırla"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        let letter: ProgramOutputItem | undefined;
        const isDone = await save.run(async () => {
          letter = await call<ProgramOutputItem>("attachments.letter", {
            kind: "dues-notice",
            record: account.id,
            dueBy,
            ...(signer.trim() === "" ? {} : { signer }),
          });
        });
        if (!isDone || letter === undefined) return;
        onClose();
        await print(letter);
      }}
      size="compact"
      testId="notice-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <DayField
            label="Son ödeme günü"
            value={dueBy}
            onChange={setDueBy}
            min={today()}
            error={save.fieldError("dueBy")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Yöneticinin adı" error={save.fieldError("signer")}>
            {(props) => (
              <Input
                {...props}
                maxLength={200}
                value={signer}
                onChange={(event) => setSigner(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Prints one letter for each account as one document: a flat's notice, another's reminder. */
const useNotices = (): ((
  accounts: readonly { readonly id: string; readonly isFlat: boolean }[]
) => Promise<void>) => {
  const { call, printMerged } = useEngine();
  return (accounts) =>
    attempt(async () => {
      const dueBy = addDays(today(), NOTICE_DAYS);
      const letters: ProgramOutputItem[] = [];
      for (const [id, isFlat] of new Map(
        accounts.map((account) => [account.id, account.isFlat])
      ))
        letters.push(
          await call<ProgramOutputItem>("attachments.letter", {
            record: id,
            ...(isFlat
              ? { kind: "dues-notice", dueBy }
              : { kind: "payment-reminder" }),
          })
        );
      await printMerged(letters);
    });
};

export { NoticeDialog, OpeningDebtDialog, useNotices };

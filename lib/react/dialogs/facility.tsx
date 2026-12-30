import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  Modal,
  StatusBadge,
  Textarea,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton } from "../buttons";
import {
  DayField,
  emptyText,
  RecordChoice,
  today,
  useEngine,
  useSave,
} from "../kit";
import type { Named } from "../kit";
import { ReasonDialog } from "./reason";

/** A maintenance done (`facility.plan.history`). */
type Completion = {
  readonly id: string;
  readonly on: string;
  readonly note: string;
  readonly isVoided: boolean;
};

/** Ata: one of the staff, or the firm called in. */
const AssignDialog = ({
  fault,
  staff: first,
  vendor: firm,
  onClose,
  onSaved,
}: {
  readonly fault: string;
  readonly staff: Named | null;
  readonly vendor: string;
  readonly onClose: () => void;
  readonly onSaved: (name: string) => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const [staff, setStaff] = useState(first);
  const [vendor, setVendor] = useState(firm);
  const save = useSave(["staff", "vendor"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Arızaya kim bakacak?"
      description={`Bir ${term("staff").toLocaleLowerCase("tr-TR")} seçin ya da çağırdığınız firmayı yazın.`}
      submitLabel="Ata"
      isSubmitting={save.isSaving}
      isDirty={staff?.id !== first?.id || vendor !== firm}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("facility.assign", {
            fault,
            staff: staff?.id ?? null,
            vendor: vendor.trim() || null,
          })
        );
        if (!isDone) return;
        onClose();
        onSaved(staff?.name ?? vendor.trim());
      }}
      size="compact"
      testId="assign-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="staff.employee"
            filters={{ active: true }}
            label={term("staff")}
            value={staff}
            onChange={(row) => {
              setStaff(row);
              if (row !== null) setVendor("");
            }}
            error={save.fieldError("staff")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="Firma"
            hint="Dışarıdan çağrıldıysa; örneğin asansör bakım firması."
            error={save.fieldError("vendor")}
          >
            {(props) => (
              <Input
                {...props}
                maxLength={120}
                value={vendor}
                onChange={(event) => {
                  setVendor(event.target.value);
                  if (event.target.value !== "") setStaff(null);
                }}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Kapat: what was done about the fault. */
const CloseFaultDialog = ({
  fault,
  onClose,
  onSaved,
}: {
  readonly fault: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [workDone, setWorkDone] = useState("");
  const save = useSave(["workDone"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Arıza kapansın"
      submitLabel="Kapat"
      isSubmitting={save.isSaving}
      isDirty={workDone !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () => call("facility.close", { fault, workDone: workDone.trim() }),
          { workDone: workDone.trim() === "" && "Yapılan işi yazın." }
        );
        if (!isDone) return;
        onClose();
        onSaved();
      }}
      size="compact"
      testId="close-fault-dialog"
    >
      <Field
        label="Yapılan iş"
        isRequired
        hint="Örneğin 3. kat gider borusu değişti."
        error={save.fieldError("workDone")}
      >
        {(props) => (
          <Textarea
            {...props}
            rows={3}
            maxLength={1000}
            value={workDone}
            onChange={(event) => setWorkDone(event.target.value)}
          />
        )}
      </Field>
    </WriteFormDialog>
  );
};

/** Yapıldı: the day a maintenance was done, from which the next one counts. */
const PlanDoneDialog = ({
  plan,
  onClose,
  onSaved,
}: {
  readonly plan: Named;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [on, setOn] = useState(today());
  const [note, setNote] = useState("");
  const save = useSave(["on", "note"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${plan.name}: yapıldı`}
      description="Sıradaki bakım bu günden sayılır."
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={note !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("facility.plan.done", {
              plan: plan.id,
              on,
              note: note.trim(),
            }),
          { on: on === "" && "Günü seçin." }
        );
        if (!isDone) return;
        onClose();
        onSaved();
      }}
      size="compact"
      testId="plan-done-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <DayField
            label="Yapıldığı gün"
            value={on}
            onChange={setOn}
            max={today()}
            error={save.fieldError("on")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="Not"
            hint="Firma ve değişen parça gibi."
            error={save.fieldError("note")}
          >
            {(props) => (
              <Input
                {...props}
                maxLength={500}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Yapılan bakımlar: when it was done; a wrong one is taken back with its reason. */
const PlanHistoryDialog = ({
  plan,
  onClose,
  onChanged,
}: {
  readonly plan: Named;
  readonly onClose: () => void;
  readonly onChanged: (text: string) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [voided, setVoided] = useState<Completion | null>(null);
  const load = useLoad(
    () =>
      call<readonly Completion[]>("facility.plan.history", { plan: plan.id }),
    [plan.id]
  );
  return voided !== null ? (
    <ReasonDialog
      title={`${formatDay(voided.on)} bakımı geri alınsın mı?`}
      description="Sıradaki bakımın günü bir öncekinden sayılır."
      submitLabel="Geri al"
      onClose={() => setVoided(null)}
      onSubmit={async (reason) => {
        await call("facility.plan.undone", { completion: voided.id, reason });
        load.reload();
        onChanged("Bakım kaydı geri alındı.");
      }}
    />
  ) : (
    <Modal isOpen onClose={onClose} title={`${plan.name}: geçmiş`}>
      <DataTable<Completion>
        label="Yapılan bakımlar"
        rows={load.data ?? []}
        getRowKey={({ id }) => id}
        emptyMessage={
          load.error ?? emptyText(load, "Henüz yapılmış bakım yok.")
        }
        columns={[
          {
            key: "on",
            readOnly: "log",
            label: "Gün",
            isAlwaysVisible: true,
            render: ({ on }) => formatDay(on),
          },
          {
            key: "note",
            readOnly: "log",
            label: "Not",
            render: ({ note }) => note || "–",
          },
          {
            key: "act",
            srLabel: "İşlemler",
            align: "end",
            render: (row) =>
              row.isVoided ? (
                <StatusBadge tone="neutral">Geri alındı</StatusBadge>
              ) : (
                <RowButton label="Geri al" onClick={() => setVoided(row)} />
              ),
          },
        ]}
      />
    </Modal>
  );
};

export { AssignDialog, CloseFaultDialog, PlanDoneDialog, PlanHistoryDialog };

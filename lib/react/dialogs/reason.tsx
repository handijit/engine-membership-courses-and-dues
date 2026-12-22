import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { Field, FormGrid, FormGridItem, Textarea } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

import { useSave } from "../kit";

/** Asks why something is taken back, cancelled or ended; the reason stays with the record. */
const ReasonDialog = ({
  title,
  description,
  submitLabel,
  onSubmit,
  onClose,
  children,
}: {
  readonly title: string;
  readonly description?: ReactNode;
  readonly submitLabel: string;
  /** Does it and says so; a refusal stays in the dialog. */
  readonly onSubmit: (reason: string) => Promise<void>;
  readonly onClose: () => void;
  /** Fields above the reason. */
  readonly children?: ReactNode;
}): ReactElement => {
  const [reason, setReason] = useState("");
  const save = useSave(["reason"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={title}
      {...(description === undefined ? {} : { description })}
      submitLabel={submitLabel}
      isSubmitting={save.isSaving}
      isDirty={reason !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() => onSubmit(reason.trim()), {
          reason: reason.trim() === "" && "Nedenini yazın.",
        });
        if (isDone) onClose();
      }}
      size="compact"
      testId="reason-dialog"
    >
      <FormGrid>
        {children}
        <FormGridItem span={12}>
          <Field label="Neden" isRequired error={save.fieldError("reason")}>
            {(props) => (
              <Textarea
                {...props}
                rows={2}
                maxLength={300}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { ReasonDialog };

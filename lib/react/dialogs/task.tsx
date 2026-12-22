import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { Field, FormGrid, FormGridItem, Input, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { DayField, today, useEngine, useSave } from "../kit";
import type { Named } from "../kit";

/** Hatırlatma ekle: something to do about a person; it waits on Bugün from its day on. */
const TaskDialog = ({
  person,
  title: given = "",
  onClose,
  onSaved,
}: {
  readonly person: Named;
  /** What is most likely to be done, ready to be changed. */
  readonly title?: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [title, setTitle] = useState(given);
  const [dueDate, setDueDate] = useState(today);
  const save = useSave(["title", "dueDate"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Hatırlatma ekle · ${person.name}`}
      submitLabel="Ekle"
      isSubmitting={save.isSaving}
      isDirty={title !== given}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("messaging.task.add", { title, dueDate, contact: person.id })
        );
        if (!isDone) return;
        toast.success("Hatırlatma eklendi; günü gelince Bugün'de görünür.");
        onSaved();
      }}
      size="compact"
      testId="task-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field
            label="Yapılacak iş"
            isRequired
            error={save.fieldError("title")}
          >
            {(props) => (
              <Input
                {...props}
                maxLength={200}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <DayField
            label="Günü"
            value={dueDate}
            onChange={setDueDate}
            error={save.fieldError("dueDate")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { TaskDialog };

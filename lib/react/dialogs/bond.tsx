import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { BOND_KINDS } from "@handijitcom/engine-membership-courses-and-dues";
import type { BondKind } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Checkbox,
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RecordChoice, useEngine, useSaid, useSave } from "../kit";
import type { Named } from "../kit";

/** Yakın ekle: a guardian, a brother or sister, who may take the child home, whom to call. */
const BondDialog = ({
  person,
  onClose,
  onSaved,
}: {
  readonly person: Named;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, lower } = useEngine();
  const [kind, setKind] = useState<BondKind>("guardian");
  const [related, setRelated] = useState<Named | null>(null);
  const [isPrimary, setPrimary] = useState(true);
  const said = useSaid();
  const save = useSave(["related"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Yakın ekle · ${person.name}`}
      submitLabel="Ekle"
      isSubmitting={save.isSaving}
      isDirty={related !== null}
      isSubmitDisabled={related === null}
      submitDisabledReason="Kişiyi seçin."
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("party.link", {
            contact: person.id,
            related: related?.id,
            kind,
            isPrimary: kind === "guardian" && isPrimary,
          })
        );
        if (!isDone) return;
        onSaved();
        await said("Yakınlık eklendi.", onSaved);
      }}
      size="compact"
      testId="bond-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Yakınlığı">
            {({ id }) => (
              <ChipGroup<BondKind>
                id={id}
                label="Yakınlığı"
                options={BOND_KINDS.map(({ value, label }) => ({
                  value,
                  label,
                }))}
                value={kind}
                onChange={(next) => {
                  if (next !== null) setKind(next);
                }}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <RecordChoice
            channel="party.contact"
            label="Kişi"
            value={related}
            onChange={setRelated}
            exclude={person.id}
            error={save.fieldError("related")}
            hint={`Listede yoksa önce Yeni ${lower("person")} ile ekleyin.`}
            isRequired
          />
        </FormGridItem>
        {kind === "guardian" && (
          <FormGridItem span={12}>
            <Checkbox
              label="Önce bu veliye yazılsın"
              checked={isPrimary}
              onChange={(event) => setPrimary(event.target.checked)}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export { BondDialog };

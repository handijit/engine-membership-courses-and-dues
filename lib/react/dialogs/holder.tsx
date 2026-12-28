import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  Checkbox,
  Field,
  FormGrid,
  FormGridItem,
  Select,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  DayField,
  RecordChoice,
  today,
  useEngine,
  useSaid,
  useSave,
} from "../kit";
import type { Named } from "../kit";
import { AddHere } from "../service";

type HolderRole = "owner" | "tenant";

/** Malik ya da kiracı değiştir: from a day on; what was owed stays with the one who owes it. */
const HolderDialog = ({
  unit,
  role,
  current,
  onClose,
  onSaved,
}: {
  readonly unit: Named;
  readonly role: HolderRole;
  /** The one there now. */
  readonly current: Named | null;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const [person, setPerson] = useState<Named | null>(null);
  const [isEmpty, setEmpty] = useState(false);
  const [on, setOn] = useState(today);
  const said = useSaid();
  const save = useSave(["contact", "on"]);
  const word = lower(`role.${role}`);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${current === null ? `${term(`role.${role}`)} ekle` : `${term(`role.${role}`)} değiştir`} · ${unit.name}`}
      description={
        current === null
          ? `Bundan sonraki borçlar yeni ${word} adına yazılır.`
          : `${current.name} adına yazılmış borç onda kalır; bundan sonrakiler yeni ${word} adına yazılır.`
      }
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={person !== null || isEmpty}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("units.owner.change", {
              unit: unit.id,
              role,
              contact: isEmpty ? null : person?.id,
              on,
            }),
          { contact: person === null && !isEmpty && `Yeni ${word} seçin.` }
        );
        if (!isDone) return;
        onSaved();
        await said(
          isEmpty
            ? `${term(`role.${role}`)} çıktı.`
            : `${term(`role.${role}`)} ${current === null ? "eklendi" : "değişti"}.`,
          onSaved
        );
      }}
      size="compact"
      testId="holder-dialog"
    >
      <FormGrid>
        {role === "tenant" && current !== null && (
          <FormGridItem span={12}>
            <Checkbox
              label={`${current.name} çıktı, yerine gelen yok`}
              checked={isEmpty}
              onChange={(event) => setEmpty(event.target.checked)}
            />
          </FormGridItem>
        )}
        {!isEmpty && (
          <FormGridItem span={12}>
            <RecordChoice
              channel="party.contact"
              label={`Yeni ${word}`}
              value={person}
              onChange={setPerson}
              error={save.fieldError("contact")}
              isRequired
            />
            <AddHere
              record="contact"
              label={`Yeni ${lower("person")}`}
              fields={["name", "phone"]}
              initial={{ [`role_${role}`]: true }}
              onAdded={setPerson}
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <DayField
            label={isEmpty ? "Çıktığı gün" : "Başlangıç"}
            value={on}
            onChange={setOn}
            error={save.fieldError("on")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Başka daireye taşı: the person leaves this flat and takes the same place in another. */
const UnitMoveDialog = ({
  unit,
  people,
  onClose,
  onSaved,
}: {
  readonly unit: Named;
  /** Those who hold the flat today. */
  readonly people: readonly Named[];
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, lower } = useEngine();
  const [person, setPerson] = useState(people[0]?.id ?? "");
  const [to, setTo] = useState<Named | null>(null);
  const [on, setOn] = useState(today);
  const said = useSaid();
  const save = useSave(["contact", "to", "on"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Başka ${lower("apartment")} · ${unit.name}`}
      submitLabel="Taşı"
      isSubmitting={save.isSaving}
      isDirty={to !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("units.move", {
              contact: person,
              from: unit.id,
              to: to?.id,
              on,
            }),
          { to: to === null && `Yeni ${lower("apartment")} seçin.` }
        );
        if (!isDone) return;
        onSaved();
        await said("Taşındı.", onSaved);
      }}
      size="compact"
      testId="unit-move-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Kim" isRequired error={save.fieldError("contact")}>
            {(props) => (
              <Select
                {...props}
                label="Kim"
                options={people.map(({ id, name }) => ({
                  value: id,
                  label: name,
                }))}
                value={person}
                onChange={setPerson}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <RecordChoice
            channel="units.unit"
            label={`Yeni ${lower("apartment")}`}
            value={to}
            onChange={setTo}
            filters={{ kind: ["apartment"] }}
            nameOf={(row) => String(row["path"])}
            placeholder="Ad"
            exclude={unit.id}
            error={save.fieldError("to")}
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <DayField
            label="Taşındığı gün"
            value={on}
            onChange={setOn}
            error={save.fieldError("on")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { HolderRole };
export { HolderDialog, UnitMoveDialog };

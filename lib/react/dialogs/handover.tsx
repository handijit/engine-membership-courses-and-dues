import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  Input,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RecordChoice, useEngine, useSave } from "../kit";
import type { Named } from "../kit";
import { TimeField } from "./lesson";

/** One a person may be handed to (`handover.takers`). */
type Taker = Named & {
  readonly phone: string | null;
  readonly kind: "guardian" | "pickup";
};

/** The value of "someone not on the list". */
const OTHER = "other";
const nowTime = (): string =>
  new Date().toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  });

/** Teslim et: who takes them home; one who is not on the list only with the guardian's word. */
const PickupDialog = ({
  person,
  onClose,
  onSaved,
}: {
  readonly person: Named;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const takers = useLoad(
    () => call<readonly Taker[]>("handover.takers", { contact: person.id }),
    [person.id]
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [approval, setApproval] = useState("");
  const [at, setAt] = useState(nowTime);
  const save = useSave(["by", "name", "approval", "at"]);
  // Nobody is on the list: the form asks who came at once.
  const by = chosen ?? (takers.data?.length === 0 ? OTHER : null);
  const isOther = by === OTHER;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Teslim et · ${person.name}`}
      submitLabel="Teslim et"
      isSubmitting={save.isSaving}
      isDirty={name !== "" || approval !== ""}
      error={save.error ?? takers.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("handover.pickup", {
              contact: person.id,
              at,
              ...(isOther
                ? { name: name.trim(), approval: approval.trim() }
                : { by }),
            }),
          {
            by: by === null && "Teslim alanı seçin.",
            name: isOther && name.trim() === "" && "Teslim alanın adını yazın.",
            approval:
              isOther && approval.trim() === "" && "Velinin onayını yazın.",
          }
        );
        if (!isDone) return;
        onClose();
        onSaved();
      }}
      size="compact"
      testId="pickup-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Teslim alan" isRequired error={save.fieldError("by")}>
            {(props) => (
              <ChipGroup<string>
                {...props}
                label="Teslim alan"
                options={[
                  ...(takers.data ?? []).map((taker) => ({
                    value: taker.id,
                    label:
                      taker.kind === "guardian"
                        ? `${taker.name} (veli)`
                        : taker.name,
                  })),
                  { value: OTHER, label: "Listede olmayan biri" },
                ]}
                value={by}
                onChange={setChosen}
              />
            )}
          </Field>
        </FormGridItem>
        {isOther && (
          <>
            <FormGridItem span={12}>
              <Field
                label="Adı soyadı"
                isRequired
                error={save.fieldError("name")}
              >
                {(props) => (
                  <Input
                    {...props}
                    maxLength={200}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={12}>
              <Field
                label="Velinin onayı"
                isRequired
                error={save.fieldError("approval")}
                hint="Kim, nasıl onayladı: “Annesi telefonla onayladı.”"
              >
                {(props) => (
                  <Input
                    {...props}
                    maxLength={200}
                    value={approval}
                    onChange={(event) => setApproval(event.target.value)}
                  />
                )}
              </Field>
            </FormGridItem>
          </>
        )}
        <FormGridItem span={6}>
          <TimeField
            label="Saat"
            value={at}
            onChange={setAt}
            error={save.fieldError("at")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Varış al: one who is not on today's list, or who came at another hour than now. */
const ArrivalDialog = ({
  person: given,
  at: written,
  onClose,
  onSaved,
}: {
  /** The one whose hour is corrected; none: they are chosen. */
  readonly person?: Named;
  /** The hour written before. */
  readonly at?: string;
  readonly onClose: () => void;
  readonly onSaved: (person: Named) => void;
}): ReactElement => {
  const { call, profile, term } = useEngine();
  const [person, setPerson] = useState<Named | null>(given ?? null);
  const [at, setAt] = useState(() => written ?? nowTime());
  const save = useSave(["contact", "at"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={given === undefined ? "Varış al" : `Varış saati · ${given.name}`}
      submitLabel={given === undefined ? "Geldi" : "Kaydet"}
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () => call("handover.arrive", { contact: person?.id, at }),
          { contact: person === null && `${term("person")} seçin.` }
        );
        if (!isDone) return;
        onClose();
        onSaved(person as Named);
      }}
      size="compact"
      testId="arrival-dialog"
    >
      <FormGrid>
        {given === undefined && (
          <FormGridItem span={12}>
            <RecordChoice
              channel="party.contact"
              label={term("person")}
              isRequired
              value={person}
              onChange={setPerson}
              filters={{
                status: "active",
                [`role_${profile.roles[0] as string}`]: true,
              }}
              error={save.fieldError("contact")}
            />
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <TimeField
            label="Saat"
            value={at}
            onChange={setAt}
            error={save.fieldError("at")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { ArrivalDialog, nowTime, PickupDialog };

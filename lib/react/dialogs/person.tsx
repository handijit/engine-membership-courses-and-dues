import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { DuplicateNotice, WriteFormDialog } from "@handijitcom/app-kit/react";
import { formatPhone, FormGrid, FormGridItem } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  RecordChoice,
  toast,
  useEngine,
  useSave,
  useScreenNavigation,
} from "../kit";
import type { Named } from "../kit";

/** A card that may be the same person (`party.duplicates.find`). */
type Twin = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly phone: string | null;
  readonly birth_date: string | null;
};

/** Yeni öğrenci: saved, and a card that looks the same is offered to be made one with it. */
const NewPersonDialog = ({
  onClose,
}: {
  readonly onClose: () => void;
}): ReactElement => {
  const { call, lower, profile } = useEngine();
  const navigation = useScreenNavigation();
  return (
    <ProgramRecordDialog
      record="contact"
      fields={[
        "name",
        "phone",
        "birth_date",
        ...(profile.roles.length > 1
          ? profile.roles.map((role) => `role_${role}`)
          : []),
      ]}
      initial={{ [`role_${profile.mainRole}`]: true }}
      title={`Yeni ${lower("person")}`}
      onClose={onClose}
      onSaved={(row) => {
        const id = String(row.id);
        // The screen under the window stays in its tab: come back to, it has no window over it.
        onClose();
        navigation.navigate({ view: "person", id });
        const phone = row["phone"];
        void call<readonly Twin[]>("party.duplicates.find", {
          name: String(row["name"]),
          ...(typeof phone === "string" ? { phone } : {}),
          exclude: id,
        }).then(
          ([first]) => {
            if (first !== undefined)
              toast.warning(`Benzer bir kayıt var: ${first.name}`, {
                description: "Aynı kişiyse iki kaydı birleştirin.",
                action: {
                  label: "Kaydı aç",
                  onClick: () =>
                    navigation.open({ view: "person", id: first.id }),
                },
              });
          },
          // The card is saved; only the hint is missing.
          () => undefined
        );
      }}
    />
  );
};

/**
 * Aynı kişiyi birleştir: what the other card has (its account, groups, documents, bonds) comes
 * to this one and it goes away; it cannot be taken apart again.
 */
const MergeDialog = ({
  keep,
  phone,
  onClose,
  onMerged,
}: {
  readonly keep: Named;
  readonly phone: string | null;
  readonly onClose: () => void;
  readonly onMerged: () => void;
}): ReactElement => {
  const { call, lower } = useEngine();
  const navigation = useScreenNavigation();
  const [picked, setPicked] = useState<Named | null | undefined>(undefined);
  const save = useSave(["merge"]);
  const twins = (query: object): Promise<readonly Twin[]> =>
    call<readonly Twin[]>("party.duplicates.find", {
      ...query,
      exclude: keep.id,
    });
  const found = useLoad(
    () => twins({ name: keep.name, ...(phone === null ? {} : { phone }) }),
    [keep.id]
  );
  // The only likely one comes chosen; the user still says "Birleştir".
  const likely = found.data?.length === 1 ? found.data[0] : undefined;
  const other =
    picked ??
    (picked === undefined && likely !== undefined
      ? { id: likely.id, name: likely.name }
      : null);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${keep.name} ile birleştir`}
      description={`Seçilen kaydın borcu, belgeleri, yakınları ve bütün geçmişi bu ${lower("person")} kaydına geçer; o kayıt kalkar. Yanlış kaydı seçtiyseniz, bu kayda yeni bir işlem yazılana kadar Birleştirmeyi geri al ile dönersiniz.`}
      submitLabel="Birleştir"
      isSubmitting={save.isSaving}
      reads={[found]}
      isSubmitDisabled={other === null}
      submitDisabledReason="Birleştirilecek kaydı seçin."
      error={save.error}
      onSubmit={async () => {
        if (other === null) return;
        const isDone = await save.run(async () => {
          // The version the merge checks is the card's own, as the finder gives it.
          const version =
            found.data?.find((each) => each.id === other.id)?.version ??
            (await twins({ name: other.name })).find(
              (each) => each.id === other.id
            )?.version;
          await call("party.duplicates.merge", {
            keep: keep.id,
            merge: other.id,
            version: version ?? 0,
          });
        });
        if (!isDone) return;
        toast.success("İki kayıt birleştirildi.");
        onMerged();
      }}
      // Two choices beside each other need the wider dialog.
      size="standard"
      testId="merge-dialog"
    >
      <FormGrid>
        {(found.data ?? []).length > 0 && (
          <FormGridItem span={12}>
            <DuplicateNotice
              title="Aynı kişi olabilecek kayıtlar"
              candidates={(found.data ?? []).map((row) => ({
                id: row.id,
                label: row.name,
                ...(row.phone === null
                  ? {}
                  : { detail: formatPhone(row.phone) }),
              }))}
              onOpen={(id) => {
                onClose();
                navigation.navigate({ view: "person", id });
              }}
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <RecordChoice
            channel="party.contact"
            label="Birleştirilecek kayıt"
            value={other}
            onChange={setPicked}
            exclude={keep.id}
            error={save.fieldError("merge")}
            isRequired
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { MergeDialog, NewPersonDialog };

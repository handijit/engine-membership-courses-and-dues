import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  Checkbox,
  Combobox,
  Field,
  FormGrid,
  FormGridItem,
  Input,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  capital,
  DayField,
  RecordChoice,
  today,
  useEngine,
  useFresh,
  useSaid,
  useSave,
} from "../kit";
import type { Named } from "../kit";

/** An open group as it suits a person (`program.group.suggest`). */
type Suggestion = {
  readonly id: string;
  readonly name: string;
  readonly members: number;
  readonly capacity: number | null;
  readonly misfits: readonly string[];
};

/** Why a group does not suit a person, the level called by the program's word. */
const misfitText = (code: string, lower: (key: string) => string): string =>
  code === "level"
    ? `${lower("level")} farklı`
    : code === "full"
      ? "dolu"
      : "yaşı uymuyor";

const suggestionText = (
  { name, members, capacity, misfits }: Suggestion,
  lower: (key: string) => string
): string =>
  [
    name,
    capacity === null
      ? `${String(members)} kişi`
      : `${String(members)} / ${String(capacity)}`,
    ...misfits.map((each) => misfitText(each, lower)),
  ].join(" · ");

/** The open groups for a person, those that suit first. */
const GroupChoice = ({
  person,
  value,
  onChange,
  exclude,
  error,
}: {
  readonly person: string;
  readonly value: string | null;
  readonly onChange: (group: string | null) => void;
  readonly exclude: string | null;
  readonly error: string | undefined;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const groups = useFresh(
    () =>
      call<readonly Suggestion[]>("program.group.suggest", { contact: person }),
    [person]
  );
  return (
    <Field
      label={term("group")}
      isRequired
      error={error ?? groups.error ?? undefined}
    >
      {({ id, ...aria }) => (
        <Combobox<string>
          {...aria}
          id={id}
          label={term("group")}
          options={(groups.data ?? [])
            .filter((each) => each.id !== exclude)
            .map((each) => ({
              value: each.id,
              label: suggestionText(each, lower),
            }))}
          value={value}
          onChange={onChange}
          isLoading={groups.isLoading}
          labels={{
            placeholder: "Seçin",
            searchPlaceholder: "Ad",
            emptyMessage: `Uygun açık ${lower("group")} yok.`,
            clearLabel: "Seçimi kaldır",
          }}
        />
      )}
    </Field>
  );
};

type MemberDialogProps = {
  /** The person; null: chosen in the dialog (from a group's page). */
  readonly person: Named | null;
  /** The group left; null: the person joins from none. */
  readonly from: Named | null;
  /** The group joined, when the page is its own; null: chosen, or left for none (`isLeaving`). */
  readonly to: Named | null;
  readonly isLeaving?: boolean;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** Gruba ekle, grubunu değiştir, gruptan çıkar: from a day on; the days before stay as they were. */
const MemberDialog = ({
  person: given,
  from,
  to,
  isLeaving = false,
  onClose,
  onSaved,
}: MemberDialogProps): ReactElement => {
  const { call, term, lower } = useEngine();
  const [person, setPerson] = useState(given);
  const [group, setGroup] = useState<string | null>(to?.id ?? null);
  const [on, setOn] = useState(today);
  const [reason, setReason] = useState("");
  const [isSure, setSure] = useState(false);
  const said = useSaid();
  const save = useSave(["contact", "to", "on", "reason"]);
  const verb = isLeaving
    ? `${capital(term("group.abl"))} çıkar`
    : from === null
      ? `${capital(term("group.dat"))} ekle`
      : `${capital(term("group.acc"))} değiştir`;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={[verb, to?.name ?? given?.name].filter(Boolean).join(" · ")}
      submitLabel={isLeaving ? "Çıkar" : from === null ? "Ekle" : "Değiştir"}
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        let isEnrolled = false;
        const isDone = await save.run(
          async () => {
            const stays = await call<readonly { isEnrolled: boolean }[]>(
              "program.member.move",
              {
                contact: person?.id,
                from: from?.id ?? null,
                to: isLeaving ? null : group,
                on,
                reason,
                isSure,
              }
            );
            isEnrolled = stays.some((stay) => stay.isEnrolled);
          },
          {
            contact: person === null && "Kişiyi seçin.",
            to: !isLeaving && group === null && `${term("group")} seçin.`,
          }
        );
        if (!isDone) return;
        onSaved();
        await said(
          isLeaving
            ? `${capital(term("group.abl"))} çıkarıldı.`
            : from === null
              ? `${capital(term("group.dat"))} eklendi.${isEnrolled ? "" : ` Ücret kaydı yok; ${lower("person.gen")} sayfasından açın.`}`
              : `${term("group")} değişti.`,
          onSaved
        );
      }}
      size="compact"
      testId="member-dialog"
    >
      <FormGrid>
        {given === null && (
          <FormGridItem span={12}>
            <RecordChoice
              channel="party.contact"
              label={term("person")}
              value={person}
              onChange={(next) => {
                setPerson(next);
                // It was said yes to for the one before.
                setSure(false);
              }}
              filters={{ status: ["active"] }}
              error={save.fieldError("contact") ?? save.fieldError("to")}
              isRequired
            />
          </FormGridItem>
        )}
        {!isLeaving && to === null && person !== null && (
          <FormGridItem span={12}>
            <GroupChoice
              person={person.id}
              value={group}
              onChange={(next) => {
                setGroup(next);
                setSure(false);
              }}
              exclude={from?.id ?? null}
              error={save.fieldError("to")}
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <DayField
            label={
              isLeaving
                ? "Gelmediği ilk gün"
                : `Yeni ${lower("group")} başlangıcı`
            }
            value={on}
            onChange={setOn}
            error={save.fieldError("on")}
          />
        </FormGridItem>
        {from !== null && (
          <FormGridItem span={12}>
            <Field label="Neden" error={save.fieldError("reason")}>
              {(props) => (
                <Input
                  {...props}
                  maxLength={300}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        {(isSure || save.code === "BLOCKED") && (
          <FormGridItem span={12}>
            <Checkbox
              label="Yine de ekle"
              checked={isSure}
              onChange={(event) => setSure(event.target.checked)}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export { MemberDialog, misfitText };

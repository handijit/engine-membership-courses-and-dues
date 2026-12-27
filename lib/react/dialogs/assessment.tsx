import { formatDay, formatPct } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  Alert,
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  Select,
  StatusBadge,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  emptyText,
  LIST_LIMIT,
  RecordChoice,
  textOf,
  useEngine,
  useFresh,
  useSave,
} from "../kit";
import type { Named, Page } from "../kit";
import { PickTable } from "../pick";

/** One of a group and whether they are ready for the next level (`assessment.levels.propose`). */
type Mover = {
  readonly contact: string;
  readonly name: string;
  readonly score: number | null;
  readonly attendancePct2: number | null;
  readonly why: string | null;
  readonly moved: string | null;
};
type Proposal = {
  readonly level: string;
  readonly next: string | null;
  readonly people: readonly Mover[];
};

/** Sertifika ver: of which enrolment and which paper; it is printed as soon as it is given. */
const CertificateDialog = ({
  person: given,
  onClose,
  onSaved,
}: {
  /** Null: asked in the dialog. */
  readonly person: Named | null;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, lower, print, profile, term } = useEngine();
  const [person, setPerson] = useState(given);
  const [chosen, setChosen] = useState<string | null>(null);
  const [kind, setKind] = useState(profile.certificateKinds[0]?.value ?? "");
  const save = useSave(["contact", "enrollment", "kind"]);
  const load = useFresh(
    async () =>
      person === null
        ? []
        : (
            await call<Page>("enrollment.enrollment:list", {
              filters: { contact: [person.id] },
              limit: LIST_LIMIT,
            })
          ).rows,
    [person?.id]
  );
  const enrollments = load.data ?? [];
  const enrollment =
    enrollments.find(({ id }) => id === chosen) ?? enrollments[0];
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={
        given === null
          ? `${term("certificate")} ver`
          : `${term("certificate")} ver · ${given.name}`
      }
      submitLabel="Ver ve yazdır"
      isSubmitting={save.isSaving}
      reads={[load]}
      error={save.error}
      onSubmit={async () => {
        let id = "";
        const isDone = await save.run(
          async () => {
            ({ id } = await call<{ id: string }>(
              "assessment.certificate.issue",
              { enrollment: enrollment?.id, kind }
            ));
          },
          {
            contact: person === null && `${term("person")} seçin.`,
            enrollment:
              person !== null &&
              enrollment === undefined &&
              `Bu kişinin ${lower("enrollment.acc")} yok; belge bir kayda verilir.`,
          }
        );
        if (!isDone) return;
        onSaved();
        await print({
          output: "certificate",
          record: id,
          layout: "A4-landscape",
        });
      }}
      size="compact"
      testId="certificate-dialog"
    >
      <FormGrid>
        {given === null && (
          <FormGridItem span={12}>
            <RecordChoice
              channel="party.contact"
              label={term("person")}
              isRequired
              value={person}
              onChange={(next) => {
                setPerson(next);
                setChosen(null);
              }}
              error={save.fieldError("contact")}
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <Field
            label={term("enrollment")}
            isRequired
            error={save.fieldError("enrollment")}
          >
            {(props) => (
              <Select<string>
                {...props}
                label={term("enrollment")}
                isDisabled={enrollments.length === 0}
                options={enrollments.map((row) => ({
                  value: row.id,
                  label: `${textOf(row, "service_name") ?? ""} · ${formatDay(textOf(row, "starts_on"))}`,
                }))}
                value={enrollment?.id ?? ""}
                onChange={setChosen}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Belge" isRequired error={save.fieldError("kind")}>
            {({ id, ...aria }) => (
              <ChipGroup<string>
                {...aria}
                id={id}
                label="Belge"
                options={profile.certificateKinds.map(({ label, value }) => ({
                  value,
                  label,
                }))}
                value={kind}
                onChange={(next: string | null) => setKind(next ?? kind)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Seviye geçişi: those ready are ticked, the others say why they are not. */
const LevelsDialog = ({
  group,
  period,
  onClose,
  onMoved,
}: {
  readonly group: string;
  readonly period: string;
  readonly onClose: () => void;
  readonly onMoved: (moves: readonly string[], level: string) => void;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const [left, setLeft] = useState<ReadonlySet<string> | null>(null);
  const save = useSave();
  const load = useLoad(
    () => call<Proposal>("assessment.levels.propose", { group, period }),
    [group, period]
  );
  const { level = "", next = null, people = [] } = load.data ?? {};
  const open = people.filter(({ moved }) => moved === null);
  const out =
    left ??
    new Set(
      open.filter(({ why }) => why !== null).map(({ contact }) => contact)
    );
  const chosen = open.filter(({ contact }) => !out.has(contact));
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${term("level")} geçişi${next === null ? "" : ` · ${level} → ${next}`}`}
      submitLabel={`${String(chosen.length)} kişiyi geçir`}
      isSubmitting={save.isSaving}
      reads={[load]}
      isSubmitDisabled={chosen.length === 0 || next === null}
      error={save.error}
      onSubmit={async () => {
        let moves: readonly string[] = [];
        const isDone = await save.run(async () => {
          moves = await call("assessment.levels.move", {
            group,
            period,
            contacts: chosen.map(({ contact }) => contact),
          });
        });
        if (isDone) onMoved(moves, next ?? "");
      }}
      size="standard"
      testId="levels-dialog"
    >
      {load.data !== null && next === null ? (
        <Alert tone="info" title={`${level} son ${lower("level")}`}>
          Geçirmek için sonrakini {term("group.plural")} ›{" "}
          {term("level.plural")} sekmesinden ekleyin.
        </Alert>
      ) : (
        <PickTable<Mover>
          label="Geçecekler"
          rows={open}
          keyOf={({ contact }) => contact}
          nameOf={({ name }) => name}
          left={out}
          onChange={setLeft}
          emptyMessage={
            people.length > 0
              ? `Bu ${lower("period")} için herkes geçirildi.`
              : emptyText(load, `Bu ${lower("group")} boş.`)
          }
          columns={[
            {
              key: "name",
              readOnly: "computed",
              label: term("person"),
              isAlwaysVisible: true,
              render: ({ name }) => name,
            },
            {
              key: "score",
              readOnly: "computed",
              label: "Not",
              isNumeric: true,
              render: ({ score }) => score ?? "–",
            },
            {
              key: "attendance",
              readOnly: "computed",
              label: "Devam",
              isNumeric: true,
              render: ({ attendancePct2 }) =>
                attendancePct2 === null
                  ? "–"
                  : formatPct(attendancePct2 as never),
            },
            {
              key: "why",
              readOnly: "computed",
              label: "Durum",
              render: ({ why }) => (
                <StatusBadge tone={why === null ? "success" : "warning"}>
                  {why ?? "Geçebilir"}
                </StatusBadge>
              ),
            },
          ]}
        />
      )}
    </WriteFormDialog>
  );
};

export { CertificateDialog, LevelsDialog };

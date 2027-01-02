import { useLoad } from "@handijitcom/app-kit/program-react";
import { useDayRange, WriteFormDialog } from "@handijitcom/app-kit/react";
import { Alert, Field, FormGrid, FormGridItem, Input } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { ONE_LINE } from "../columns";
import { useState } from "react";

import {
  DayField,
  emptyText,
  RecordChoice,
  today,
  useEngine,
  useSave,
} from "../kit";
import type { Named } from "../kit";
import { lessonTime } from "../lesson";
import type { BoardLesson } from "../lesson";
import { PickTable } from "../pick";
import { ReasonField, TimeField, whyOf } from "./lesson";

/** Someone's days away as `schedule.absence.list` lists them. */
type Absence = {
  readonly id: string;
  readonly staff: string;
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly start: string | null;
  readonly end: string | null;
  readonly note: string | null;
  /** The lessons of these days nobody else has been given yet. */
  readonly lessons: number;
};

/** What an absence is saved with; `over`: what changes of it. */
const absenceInput = (
  { id, staff, from, to, start, end, note }: Absence,
  over: Partial<Absence> = {}
): Partial<Absence> => ({ id, staff, from, to, start, end, note, ...over });

/** İzin yaz: the days, or the hours of the days, someone is away. */
const AbsenceDialog = ({
  absence,
  onClose,
  onSaved,
}: {
  /** Null: a new one. */
  readonly absence: Absence | null;
  readonly onClose: () => void;
  readonly onSaved: (absence: Absence) => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const [staff, setStaff] = useState<Named | null>(
    absence === null ? null : { id: absence.staff, name: absence.name }
  );
  const [from, setFrom] = useState(absence?.from ?? today());
  const [to, setTo] = useState(absence?.to ?? today());
  const [start, setStart] = useState(absence?.start ?? "");
  const [end, setEnd] = useState(absence?.end ?? "");
  const [note, setNote] = useState(absence?.note ?? "");
  const days = useDayRange({ start: from, end: to }, (range) => {
    setFrom(range.start);
    setTo(range.end);
  });
  const save = useSave(["staff", "from", "to", "start", "end", "note"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={absence === null ? "İzin yaz" : `İzin · ${absence.name}`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        let saved: Absence | null = null;
        const isDone = await save.run(
          async () => {
            saved = await call<Absence>("schedule.absence.save", {
              id: absence?.id ?? null,
              staff: staff?.id,
              from,
              to,
              start: start || null,
              end: end || null,
              note: note.trim() || null,
            });
          },
          { staff: staff === null && `${term("staff")} seçin.` }
        );
        if (!isDone || saved === null) return;
        onClose();
        onSaved(saved);
      }}
      size="standard"
      testId="absence-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="staff.employee"
            filters={{ active: true }}
            label={term("staff")}
            value={staff}
            onChange={setStaff}
            placeholder="Ad"
            error={save.fieldError("staff")}
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="İlk gün"
            value={from}
            onChange={days.setStart}
            error={save.fieldError("from")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="Son gün"
            value={to}
            onChange={days.setEnd}
            min={from}
            error={save.fieldError("to")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <TimeField
            label="Başlangıç saati"
            hint="Boşsa bütün gün izinli."
            isRequired={false}
            value={start}
            onChange={setStart}
            error={save.fieldError("start")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <TimeField
            label="Bitiş saati"
            isRequired={false}
            value={end}
            onChange={setEnd}
            error={save.fieldError("end")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Not" error={save.fieldError("note")}>
            {(props) => (
              <Input
                {...props}
                maxLength={200}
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

/** Yerine ver: the lessons someone away leaves, those picked given to someone else. */
const CoverDialog = ({
  absence,
  onClose,
  onSaved,
}: {
  readonly absence: Absence;
  readonly onClose: () => void;
  readonly onSaved: (count: number, name: string) => void;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const load = useLoad(
    () =>
      call<readonly BoardLesson[]>("schedule.absence.lessons", {
        id: absence.id,
      }),
    [absence.id]
  );
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [instructor, setInstructor] = useState<Named | null>(null);
  const [reason, setReason] = useState("");
  const save = useSave(["instructor", "lessons", "reason"]);
  const lessons = load.data ?? [];
  const chosen = lessons.filter(({ id }) => !left.has(id));
  const unpicked = save.fieldError("lessons");
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Yerine ver · ${absence.name}`}
      submitLabel="Yerine ver"
      isSubmitting={save.isSaving}
      reads={[load]}
      isDirty={instructor !== null || left.size > 0}
      error={save.error}
      footerNote={`${String(chosen.length)} ${lower("lesson")}`}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("schedule.absence.cover", {
              id: absence.id,
              lessons: chosen.map(({ id }) => id),
              instructor: instructor?.id,
              reason: whyOf(reason),
            }),
          {
            instructor: instructor === null && `${term("staff")} seçin.`,
            lessons:
              chosen.length === 0 && `En az bir ${lower("lesson")} seçin.`,
          }
        );
        if (!isDone) return;
        onClose();
        onSaved(chosen.length, (instructor as Named).name);
      }}
      size="standard"
      testId="cover-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="staff.employee"
            filters={{ active: true }}
            exclude={absence.staff}
            label={`Yerine gelecek ${lower("staff")}`}
            value={instructor}
            onChange={setInstructor}
            placeholder="Ad"
            error={save.fieldError("instructor")}
            isRequired
          />
        </FormGridItem>
        {unpicked !== undefined && (
          <FormGridItem span={12}>
            <Alert tone="danger">{unpicked}</Alert>
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <PickTable<BoardLesson>
            label={term("lesson.plural")}
            rows={lessons}
            keyOf={({ id }) => id}
            nameOf={({ startsAt, title }) => `${lessonTime(startsAt)} ${title}`}
            left={left}
            onChange={setLeft}
            columns={[
              {
                key: "startsAt",
                label: "Gün ve saat",
                readOnly: "computed",
                className: ONE_LINE,
                render: ({ startsAt }) => lessonTime(startsAt),
              },
              {
                key: "title",
                label: term("group"),
                readOnly: "computed",
                render: ({ title }) => title,
              },
              {
                key: "roomName",
                label: term("unit"),
                readOnly: "computed",
                render: ({ roomName }) => roomName ?? "–",
              },
            ]}
            emptyMessage={emptyText(
              load,
              `Verilecek ${lower("lesson")} kalmadı.`
            )}
            searchLabel={`${term("group")} ya da gün`}
          />
        </FormGridItem>
        {(save.code === "CONFLICT" || reason !== "") && (
          <FormGridItem span={12}>
            <ReasonField
              value={reason}
              onChange={setReason}
              error={save.fieldError("reason")}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { Absence };
export { AbsenceDialog, absenceInput, CoverDialog };

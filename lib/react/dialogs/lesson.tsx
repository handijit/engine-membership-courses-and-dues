import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { WEEKDAYS } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Alert,
  Checkbox,
  ChipGroup,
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
  NumberField,
  RecordChoice,
  today,
  useEngine,
  useSaid,
  useSave,
} from "../kit";
import type { Named } from "../kit";
import { dayAfter, hourOf, lessonTime, ownerOf } from "../lesson";
import type { BoardLesson } from "../lesson";

/** How far ahead a place is looked for in the lessons. */
const AHEAD_DAYS = 21;
const LENGTH = 60;
const OPENS = "18:00";

/** A lesson of the days to come, picked by its day and its group. */
const LessonChoice = ({
  label,
  value,
  onChange,
  error,
  group,
}: {
  readonly label: string;
  readonly value: string | null;
  readonly onChange: (lesson: string | null) => void;
  readonly error: string | undefined;
  /** Only this group's. */
  readonly group?: string | undefined;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const lessons = useLoad(
    () =>
      call<readonly BoardLesson[]>("schedule.board", {
        from: today(),
        to: dayAfter(today(), AHEAD_DAYS),
        ...(group === undefined ? {} : { group }),
      }),
    [group]
  );
  return (
    <Field label={label} isRequired error={error ?? lessons.error ?? undefined}>
      {({ id, ...aria }) => (
        <Combobox<string>
          {...aria}
          id={id}
          label={label}
          options={(lessons.data ?? [])
            .filter(({ status, isClosed }) => status === "planned" && !isClosed)
            .map((lesson) => ({
              value: lesson.id,
              label: [
                lessonTime(lesson.startsAt),
                lesson.title,
                lesson.capacity === null
                  ? `${String(lesson.people)} kişi`
                  : `${String(lesson.people)} / ${String(lesson.capacity)}`,
              ].join(" · "),
            }))}
          value={value}
          onChange={onChange}
          isLoading={lessons.isLoading}
          labels={{
            placeholder: "Seçin",
            searchPlaceholder: `${term("lesson")} ya da gün`,
            emptyMessage: `Önümüzdeki üç haftada ${lower("lesson")} yok.`,
            clearLabel: "Seçimi kaldır",
          }}
        />
      )}
    </Field>
  );
};

/** Picks a lesson for someone: a trial, a makeup, one lesson beside the group's. */
const LessonDialog = ({
  title,
  description,
  submitLabel,
  onSubmit,
  onClose,
}: {
  readonly title: string;
  readonly description?: string;
  readonly submitLabel: string;
  /** Does it and says so; a refusal stays in the dialog. */
  readonly onSubmit: (lesson: string) => Promise<unknown>;
  readonly onClose: () => void;
}): ReactElement => {
  const { lower, term } = useEngine();
  const [lesson, setLesson] = useState<string | null>(null);
  const save = useSave(["session"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={title}
      {...(description === undefined ? {} : { description })}
      submitLabel={submitLabel}
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() => onSubmit(lesson as string), {
          session: lesson === null && `${capital(lower("lesson.acc"))} seçin.`,
        });
        if (isDone) onClose();
      }}
      size="compact"
      testId="lesson-choice-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <LessonChoice
            label={term("lesson")}
            value={lesson}
            onChange={setLesson}
            error={save.fieldError("session")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

const TimeField = ({
  label,
  value,
  onChange,
  error,
  hint,
  isRequired = true,
}: {
  readonly label: string;
  readonly hint?: string;
  readonly isRequired?: boolean;
  readonly value: string;
  readonly onChange: (time: string) => void;
  readonly error: string | undefined;
}): ReactElement => (
  <Field
    label={label}
    isRequired={isRequired}
    error={error}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) => (
      <Input
        {...props}
        type="time"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    )}
  </Field>
);
/** Why a lesson cannot last so long; false when it can. */
const minutesProblem = (minutes: string): string | false =>
  (minutes === "" || Number(minutes) < 5 || Number(minutes) > 1440) &&
  "5 ile 1.440 arasında yazın.";
const MinutesField = ({
  value,
  onChange,
  error,
}: {
  readonly value: string;
  readonly onChange: (minutes: string) => void;
  readonly error: string | undefined;
}): ReactElement => (
  <NumberField
    label="Süre (dakika)"
    value={value}
    onChange={onChange}
    error={error}
  />
);
/** Asked once something clashes: the lesson is written all the same, and the reason stays. */
const ReasonField = ({
  value,
  onChange,
  error,
}: {
  readonly value: string;
  readonly onChange: (reason: string) => void;
  readonly error: string | undefined;
}): ReactElement => (
  <Field
    label="Yine de yazma nedeni"
    error={error}
    hint="Çakışsa da yazmak için nedenini yazıp yeniden kaydedin."
  >
    {(props) => (
      <Input
        {...props}
        maxLength={300}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    )}
  </Field>
);
const whyOf = (reason: string): string | null =>
  reason.trim() === "" ? null : reason.trim();

type Whose = "group" | "person";
type LessonOwner = {
  readonly whose: Whose;
  readonly group: Named | null;
  readonly person: Named | null;
};
/** The owner as the channels ask for it; null while nobody is chosen. */
const chosenOf = (
  owner: LessonOwner
): { readonly [key in Whose]?: string } | null => {
  const chosen = owner[owner.whose];
  return chosen === null ? null : { [owner.whose]: chosen.id };
};
/** Whose the lesson is: a group's, or one person's own, for whom no group is opened. */
const OwnerField = ({
  value,
  onChange,
  error,
}: {
  readonly value: LessonOwner;
  readonly onChange: (owner: LessonOwner) => void;
  readonly error: string | undefined;
}): ReactElement => {
  const { lower, term } = useEngine();
  const { whose } = value;
  return (
    <>
      <FormGridItem span={12}>
        <Field label="Kime">
          {(props) => (
            <ChipGroup<Whose>
              {...props}
              label="Kime"
              options={[
                { value: "group", label: term("group") },
                {
                  value: "person",
                  label: `Bir ${lower("person")} (özel ${lower("lesson")})`,
                },
              ]}
              value={whose}
              onChange={(next) => onChange({ ...value, whose: next ?? whose })}
            />
          )}
        </Field>
      </FormGridItem>
      <FormGridItem span={12}>
        {whose === "group" ? (
          <RecordChoice
            channel="program.group"
            label={term("group")}
            value={value.group}
            onChange={(group) => onChange({ ...value, group })}
            filters={{ status: ["open", "planned"] }}
            placeholder="Ad"
            error={error}
            isRequired
          />
        ) : (
          <RecordChoice
            channel="party.contact"
            label={term("person")}
            value={value.person}
            onChange={(person) => onChange({ ...value, person })}
            filters={{ status: ["active"] }}
            error={error}
            isRequired
          />
        )}
      </FormGridItem>
    </>
  );
};
const NOBODY: LessonOwner = { whose: "group", group: null, person: null };

/** Yeni ders, or a lesson's day, hour, teacher and room changed. */
const SessionDialog = ({
  lesson,
  startsAt,
  person,
  onClose,
  onSaved,
}: {
  /** Null: a new one. */
  readonly lesson: BoardLesson | null;
  /** On whose card a lesson of their own is written. */
  readonly person?: Named | undefined;
  /** Where the calendar was pressed. */
  readonly startsAt?: string | undefined;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const said = useSaid();
  const first = lesson?.startsAt ?? startsAt;
  const named = (id: string | null, name: string | null): Named | null =>
    id === null ? null : { id, name: name ?? "" };
  const [owner, setOwner] = useState<LessonOwner>(
    person === undefined ? NOBODY : { ...NOBODY, whose: "person", person }
  );
  const chosen = lesson === null ? chosenOf(owner) : ownerOf(lesson);
  const [day, setDay] = useState(first?.slice(0, 10) ?? today());
  const [time, setTime] = useState(first === undefined ? OPENS : hourOf(first));
  const [minutes, setMinutes] = useState(String(lesson?.duration ?? LENGTH));
  // A new lesson takes its group's own teacher and room.
  const [instructor, setInstructor] = useState<Named | null>(
    named(lesson?.instructor ?? null, lesson?.instructorName ?? null)
  );
  const [room, setRoom] = useState<Named | null>(
    named(lesson?.room ?? null, lesson?.roomName ?? null)
  );
  const [reason, setReason] = useState("");
  const [isEvery, setEvery] = useState(false);
  const save = useSave(["group", "startsAt", "duration"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={
        lesson === null
          ? `Yeni ${lower("lesson")}`
          : `${capital(lower("lesson.acc"))} değiştir · ${lesson.title}`
      }
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        let count = 1;
        const isDone = await save.run(
          async () => {
            const saved = await call<{ readonly count?: number }>(
              isEvery ? "schedule.following.save" : "schedule.session.save",
              {
                id: lesson?.id ?? null,
                ...(lesson === null ? {} : { version: lesson.version }),
                ...chosen,
                startsAt: `${day}T${time}`,
                duration: Number(minutes),
                ...(lesson === null && instructor === null
                  ? {}
                  : { instructor: instructor?.id ?? null }),
                ...(lesson === null && room === null
                  ? {}
                  : { room: room?.id ?? null }),
                reason: whyOf(reason),
              }
            );
            count = saved.count ?? 1;
          },
          {
            group: chosen === null && `${term(owner.whose)} seçin.`,
            duration: minutesProblem(minutes),
          }
        );
        if (!isDone) return;
        onClose();
        onSaved();
        await said(
          isEvery
            ? `${String(count)} ${lower("lesson")} değişti.`
            : `${term("lesson")} ${lesson === null ? "eklendi" : "değişti"}.`,
          onSaved
        );
      }}
      size="standard"
      testId="session-dialog"
    >
      <FormGrid>
        {lesson === null && (
          <OwnerField
            value={owner}
            onChange={setOwner}
            error={save.fieldError("group")}
          />
        )}
        <FormGridItem span={4}>
          <DayField
            label="Gün"
            value={day}
            onChange={setDay}
            error={save.fieldError("startsAt")}
          />
        </FormGridItem>
        <FormGridItem span={4}>
          <TimeField
            label="Saat"
            value={time}
            onChange={setTime}
            error={undefined}
          />
        </FormGridItem>
        <FormGridItem span={4}>
          <MinutesField
            value={minutes}
            onChange={setMinutes}
            error={save.fieldError("duration")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <RecordChoice
            channel="staff.employee"
            filters={{ active: true }}
            label={term("staff")}
            value={instructor}
            onChange={setInstructor}
            placeholder="Ad"
            {...(lesson === null && owner.whose === "group"
              ? { hint: `Boşsa ${lower("group.gen")} bilgilerindeki yazılır.` }
              : {})}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <RecordChoice
            channel="units.unit"
            label={term("unit")}
            value={room}
            onChange={setRoom}
            placeholder="Ad"
            nameOf={(row) => String(row["path"] ?? row["name"])}
          />
        </FormGridItem>
        {lesson !== null && lesson.series !== null && (
          <FormGridItem span={12}>
            <Checkbox
              label={`Sonraki haftaların aynı günündeki ${lower("lesson.plural")} de değişsin`}
              checked={isEvery}
              onChange={(event) => setEvery(event.target.checked)}
            />
          </FormGridItem>
        )}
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

type Clashes = {
  readonly count: number;
  readonly clashes: readonly {
    readonly startsAt: string;
    readonly text: string;
  }[];
};

/** Seri oluştur: the same days and hour of every week up to a day, holidays left out. */
const SeriesDialog = ({
  onClose,
  onSaved,
}: {
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const said = useSaid();
  const [owner, setOwner] = useState(NOBODY);
  const chosen = chosenOf(owner);
  const [instructor, setInstructor] = useState<Named | null>(null);
  const [days, setDays] = useState<string[]>([]);
  const [time, setTime] = useState(OPENS);
  const [minutes, setMinutes] = useState(String(LENGTH));
  const [from, setFrom] = useState(today);
  const [until, setUntil] = useState(() => dayAfter(today(), 120));
  const [reason, setReason] = useState("");
  const save = useSave(["group", "slots", "from", "until", "duration"]);
  const plan = {
    ...chosen,
    // A group's lessons take its own teacher; one's own has no other to take.
    ...(owner.whose === "person" && instructor !== null
      ? { instructor: instructor.id }
      : {}),
    slots: days.map((weekday) => ({
      weekday: Number(weekday),
      startsAt: time,
      duration: Number(minutes),
    })),
    from,
    until,
  };
  const isReady =
    chosen !== null && days.length > 0 && !minutesProblem(minutes);
  const seen = useLoad(
    () =>
      isReady
        ? call<Clashes>("schedule.series.preview", plan)
        : Promise.resolve(null),
    [JSON.stringify(plan)]
  );
  const clashes = seen.data?.clashes ?? [];
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Seri oluştur"
      submitLabel="Programa yaz"
      isSubmitting={save.isSaving}
      reads={[seen]}
      isDirty={chosen !== null || days.length > 0}
      error={save.error}
      footerNote={
        seen.data === null
          ? undefined
          : `${String(seen.data.count)} ${lower("lesson")}`
      }
      onSubmit={async () => {
        let count = 0;
        const isDone = await save.run(
          async () => {
            count = (
              await call<Clashes>("schedule.series.create", {
                ...plan,
                reason: whyOf(reason),
              })
            ).count;
          },
          {
            group: chosen === null && `${term(owner.whose)} seçin.`,
            slots: days.length === 0 && "En az bir gün seçin.",
            duration: minutesProblem(minutes),
          }
        );
        if (!isDone) return;
        onClose();
        onSaved();
        await said(`${String(count)} ${lower("lesson")} yazıldı.`, onSaved);
      }}
      size="standard"
      testId="series-dialog"
    >
      <FormGrid>
        <OwnerField
          value={owner}
          onChange={setOwner}
          error={save.fieldError("group")}
        />
        {owner.whose === "person" && (
          <FormGridItem span={12}>
            <RecordChoice
              channel="staff.employee"
              filters={{ active: true }}
              label={term("staff")}
              value={instructor}
              onChange={setInstructor}
              placeholder="Ad"
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <Field label="Günler" isRequired error={save.fieldError("slots")}>
            {(props) => (
              <ChipGroup<string>
                {...props}
                label="Günler"
                isMultiple
                options={WEEKDAYS.map(({ value, label }) => ({ value, label }))}
                value={days}
                onChange={setDays}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <TimeField
            label="Saat"
            value={time}
            onChange={setTime}
            error={undefined}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <MinutesField
            value={minutes}
            onChange={setMinutes}
            error={save.fieldError("duration")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="İlk gün"
            value={from}
            onChange={setFrom}
            error={save.fieldError("from")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="Son gün"
            value={until}
            onChange={setUntil}
            error={save.fieldError("until")}
          />
        </FormGridItem>
        {(clashes.length > 0 || save.code === "CONFLICT") && (
          <>
            <FormGridItem span={12}>
              <Alert
                tone="warning"
                title={`${String(clashes.length)} ${lower("lesson")} çakışıyor`}
              >
                {clashes
                  .slice(0, 3)
                  .map(
                    (clash) => `${lessonTime(clash.startsAt)}: ${clash.text}`
                  )
                  .join(" · ")}
              </Alert>
            </FormGridItem>
            <FormGridItem span={12}>
              <ReasonField
                value={reason}
                onChange={setReason}
                error={save.fieldError("reason")}
              />
            </FormGridItem>
          </>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** A group and the days a paper list is of. */
const SheetDialog = ({
  title,
  submitLabel,
  onSubmit,
  onClose,
}: {
  readonly title: string;
  readonly submitLabel: string;
  readonly onSubmit: (sheet: {
    readonly group: string;
    readonly from: string;
    readonly to: string;
  }) => Promise<unknown>;
  readonly onClose: () => void;
}): ReactElement => {
  const { term } = useEngine();
  const [group, setGroup] = useState<Named | null>(null);
  const [from, setFrom] = useState(() => dayAfter(today(), -7));
  const [to, setTo] = useState(() => dayAfter(today(), 7));
  const save = useSave(["group", "from", "to"]);
  return (
    <WriteFormDialog
      isWrite={false}
      isOpen
      onClose={onClose}
      title={title}
      submitLabel={submitLabel}
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () => onSubmit({ group: group?.id as string, from, to }),
          { group: group === null && `${term("group")} seçin.` }
        );
        if (isDone) onClose();
      }}
      size="compact"
      testId="sheet-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="program.group"
            label={term("group")}
            value={group}
            onChange={setGroup}
            placeholder="Ad"
            error={save.fieldError("group")}
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="İlk gün"
            value={from}
            onChange={setFrom}
            error={save.fieldError("from")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="Son gün"
            value={to}
            onChange={setTo}
            error={save.fieldError("to")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export {
  LessonDialog,
  ReasonField,
  SeriesDialog,
  SessionDialog,
  SheetDialog,
  TimeField,
  whyOf,
};

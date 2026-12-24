import type { ProgramSheets } from "@handijitcom/app-kit";
import { Wizard, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  Alert,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  Select,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton } from "../buttons";
import {
  attempt,
  DayField,
  NumberField,
  RecordChoice,
  today,
  useEngine,
  useSave,
} from "../kit";
import type { Named } from "../kit";

type Target = {
  readonly id: string;
  readonly examType: string;
  readonly label: string;
  readonly scoreType: string;
  readonly net: number | null;
};
type Section = {
  readonly code: string;
  readonly label: string;
  readonly questionCount: number;
};
type Mapping = Readonly<Record<string, number | null>>;
type OpenRow = {
  readonly index: number;
  readonly line: number;
  readonly status: "unmatched" | "ambiguous" | "duplicate" | "invalid";
  readonly no: string;
  readonly name: string;
  readonly why: string;
  readonly candidates: readonly Named[];
  readonly isBookletMissing: boolean;
};
type Read = {
  readonly headers: readonly string[];
  readonly fields: readonly {
    readonly key: string;
    readonly label: string;
    readonly isRequired: boolean;
  }[];
  readonly mapping: Mapping;
  readonly isRemembered: boolean;
  readonly count: number;
  readonly absent: number;
  readonly replaced: number;
  readonly short: number;
  readonly open: readonly OpenRow[];
  readonly booklets: readonly string[];
};
type ExamFile = {
  readonly name: string;
  readonly rows: ProgramSheets["sheets"][number]["rows"];
};
type Decision = {
  readonly index: number;
  readonly contact?: string;
  readonly booklet?: string;
};
type Imported = { readonly written: number; readonly left: number };

const TextField = ({
  label,
  value,
  onChange,
  error,
  hint,
  isRequired = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (text: string) => void;
  readonly error?: string | undefined;
  readonly hint?: string;
  readonly isRequired?: boolean;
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
        maxLength={100}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    )}
  </Field>
);

/** Elle sonuç gir: a person's right and wrong answers, section by section. */
const ResultDialog = ({
  exam,
  sections,
  onClose,
  onSaved,
}: {
  readonly exam: string;
  readonly sections: readonly Section[];
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const [person, setPerson] = useState<Named | null>(null);
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
  const save = useSave(["person"]);
  const countOf = (key: string): number => Number(typed[key] ?? "0");
  const input = (code: string, part: string, label: string): ReactElement => (
    <FormGridItem span={6}>
      <NumberField
        label={label}
        value={typed[`${code}.${part}`] ?? ""}
        onChange={(digits) =>
          setTyped((before) => ({ ...before, [`${code}.${part}`]: digits }))
        }
      />
    </FormGridItem>
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Elle sonuç gir"
      description="Sonucu olan kişinin sonucu bununla değişir."
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={person !== null}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("exams.result.enter", {
              exam,
              contact: person?.id,
              counts: Object.fromEntries(
                sections.map(({ code }) => [
                  code,
                  {
                    correct: countOf(`${code}.correct`),
                    wrong: countOf(`${code}.wrong`),
                  },
                ])
              ),
            }),
          { person: person === null && "Kimin sonucu olduğunu seçin." }
        );
        if (isDone) onSaved();
      }}
      size="standard"
      testId="result-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="party.contact"
            label={term("person")}
            value={person}
            onChange={setPerson}
            error={save.fieldError("person")}
            isRequired
          />
        </FormGridItem>
        {sections.map(({ code, label, questionCount }) => [
          input(code, "correct", `${label}: doğru (${String(questionCount)})`),
          input(code, "wrong", `${label}: yanlış`),
        ])}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Mini deneme: a short test of one topic. */
const QuickTestDialog = ({
  person,
  onClose,
  onSaved,
}: {
  readonly person: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [takenOn, setTakenOn] = useState(today);
  const [typed, setTyped] = useState({
    section: "",
    topic: "",
    questions: "",
    correct: "",
    wrong: "",
    wrongPerRight: "4",
  });
  const save = useSave(["section", "questions", "takenOn"]);
  const set = (field: keyof typeof typed) => (text: string) =>
    setTyped((before) => ({ ...before, [field]: text }));
  const number = (
    field: "questions" | "correct" | "wrong" | "wrongPerRight",
    label: string
  ): ReactElement => (
    <FormGridItem span={6}>
      <NumberField
        label={label}
        value={typed[field]}
        onChange={set(field)}
        error={save.fieldError(field)}
      />
    </FormGridItem>
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Mini deneme ekle"
      submitLabel="Ekle"
      isSubmitting={save.isSaving}
      isDirty={typed.section !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("exams.quickTest.save", {
              contact: person,
              takenOn,
              section: typed.section,
              topic: typed.topic,
              questions: Number(typed.questions),
              correct: Number(typed.correct),
              wrong: Number(typed.wrong),
              wrongPerRight: Number(typed.wrongPerRight),
            }),
          {
            section: typed.section.trim() === "" && "Dersi yazın.",
            questions: Number(typed.questions) === 0 && "Soru sayısını yazın.",
          }
        );
        if (isDone) onSaved();
      }}
      size="standard"
      testId="quick-test-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <TextField
            label="Ders"
            value={typed.section}
            onChange={set("section")}
            error={save.fieldError("section")}
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <TextField label="Konu" value={typed.topic} onChange={set("topic")} />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="Tarih"
            value={takenOn}
            onChange={setTakenOn}
            max={today()}
            error={save.fieldError("takenOn")}
          />
        </FormGridItem>
        {number("questions", "Soru sayısı")}
        {number("correct", "Doğru")}
        {number("wrong", "Yanlış")}
        {number("wrongPerRight", "Kaç yanlış bir doğruyu götürür")}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Hedef: what a person works towards in one type of exam. */
const TargetDialog = ({
  person,
  target,
  onClose,
  onSaved,
}: {
  readonly person: string;
  readonly target: Target;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [examType, setExamType] = useState(target.examType);
  const [label, setLabel] = useState(target.label);
  const [scoreType, setScoreType] = useState(target.scoreType);
  const [net, setNet] = useState(
    target.net === null ? "" : String(Math.round(target.net / 100))
  );
  const save = useSave(["examType"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Hedef"
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("exams.target.save", {
              contact: person,
              examType,
              label,
              scoreType,
              net: net === "" ? null : Number(net) * 100,
            }),
          { examType: examType.trim() === "" && "Sınav türünü yazın." }
        );
        if (isDone) onSaved();
      }}
      size="compact"
      testId="target-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <TextField
            label="Sınav türü"
            value={examType}
            onChange={setExamType}
            error={save.fieldError("examType")}
            hint="Denemedeki yazılışıyla: TYT, LGS."
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <TextField
            label="Hedef bölüm ya da okul"
            value={label}
            onChange={setLabel}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <TextField
            label="Puan türü"
            value={scoreType}
            onChange={setScoreType}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <NumberField label="Hedef net" value={net} onChange={setNet} />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Whose an open row of the file is, and the booklet the person did not mark. */
const RowDialog = ({
  row,
  booklets,
  onClose,
  onDecided,
}: {
  readonly row: OpenRow;
  readonly booklets: readonly string[];
  readonly onClose: () => void;
  readonly onDecided: (decision: Decision) => void;
}): ReactElement => {
  const { term } = useEngine();
  const [person, setPerson] = useState<Named | null>(null);
  const [booklet, setBooklet] = useState<string | null>(null);
  const save = useSave(["person", "booklet"]);
  const isPersonAsked = row.status !== "invalid";
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${String(row.line)}. satır`}
      description={[row.no, row.name, row.why].filter(Boolean).join(" · ")}
      submitLabel="Tamam"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() => Promise.resolve(), {
          person: isPersonAsked && person === null && "Kimin satırı, seçin.",
          booklet:
            row.isBookletMissing && booklet === null && "Kitapçığı seçin.",
        });
        if (isDone)
          onDecided({
            index: row.index,
            ...(person === null ? {} : { contact: person.id }),
            ...(booklet === null ? {} : { booklet }),
          });
      }}
      size="compact"
      testId="exam-row-dialog"
    >
      <FormGrid>
        {isPersonAsked && (
          <FormGridItem span={12}>
            {row.candidates.length > 0 ? (
              <Field
                label={term("person")}
                isRequired
                error={save.fieldError("person")}
              >
                {(props) => (
                  <Select<string>
                    {...props}
                    label={term("person")}
                    placeholder="Seçin"
                    options={row.candidates.map(({ id, name }) => ({
                      value: id,
                      label: name,
                    }))}
                    value={person?.id ?? null}
                    onChange={(id) =>
                      setPerson(
                        row.candidates.find((each) => each.id === id) ?? null
                      )
                    }
                  />
                )}
              </Field>
            ) : (
              <RecordChoice
                channel="party.contact"
                label={term("person")}
                value={person}
                onChange={setPerson}
                error={save.fieldError("person")}
                hint="Kartında numarası yoksa dosyadaki numara yazılır."
                isRequired
              />
            )}
          </FormGridItem>
        )}
        {row.isBookletMissing && (
          <FormGridItem span={12}>
            <Field
              label="Kitapçık"
              isRequired
              error={save.fieldError("booklet")}
            >
              {(props) => (
                <Select<string>
                  {...props}
                  label="Kitapçık"
                  placeholder="Seçin"
                  options={booklets.map((code) => ({
                    value: code,
                    label: code,
                  }))}
                  value={booklet}
                  onChange={setBooklet}
                />
              )}
            </Field>
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/**
 * Sonuç dosyası yükle: the file's columns (asked once for a publisher), the rows left open, and
 * the results written together.
 */
const ExamFileWizard = ({
  exam,
  file,
  seen,
  onClose,
  onImported,
}: {
  readonly exam: string;
  readonly file: ExamFile;
  /** The file as it was read when it was picked. */
  readonly seen: Read;
  readonly onClose: () => void;
  readonly onImported: (done: Imported) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [read, setRead] = useState(seen);
  const [decisions, setDecisions] = useState<readonly Decision[]>([]);
  const [step, setStep] = useState(seen.isRemembered && seen.count > 0 ? 1 : 0);
  const [row, setRow] = useState<OpenRow | null>(null);
  const readAs = async (
    mapping: Mapping,
    decided: readonly Decision[]
  ): Promise<void> => {
    setRead(
      await call<Read>("exams.read", {
        exam,
        rows: file.rows,
        mapping,
        decisions: decided,
      })
    );
    setDecisions(decided);
  };
  const isUndecidable = ({ isBookletMissing, status }: OpenRow): boolean =>
    status === "invalid" && !isBookletMissing;
  return (
    <>
      <Wizard
        title="Sonuç dosyası yükle"
        finishLabel="Sonuçları al"
        onCancel={onClose}
        isDirty
        stepIndex={step}
        onStepChange={setStep}
        testId="exam-file"
        steps={[
          {
            id: "columns",
            label: "Sütunlar",
            description: `${file.name}. Bir kez eşleştirilir; aynı yayının sonraki dosyasında hatırlanır.`,
            render: () => (
              <div className="hd-membership-stack">
                <FormGrid>
                  {read.fields.map(({ key, label, isRequired }) => (
                    <FormGridItem key={key} span={4}>
                      <Field label={label} isRequired={isRequired}>
                        {(props) => (
                          <Select<string>
                            {...props}
                            label={label}
                            placeholder="Yok"
                            options={[
                              { value: "", label: "Yok" },
                              ...read.headers.map((header, index) => ({
                                value: String(index),
                                label:
                                  header === ""
                                    ? `Sütun ${String(index + 1)}`
                                    : header,
                              })),
                            ]}
                            value={
                              typeof read.mapping[key] === "number"
                                ? String(read.mapping[key])
                                : ""
                            }
                            onChange={(value) =>
                              void attempt(() =>
                                readAs(
                                  {
                                    ...read.mapping,
                                    [key]: value === "" ? null : Number(value),
                                  },
                                  decisions
                                )
                              )
                            }
                          />
                        )}
                      </Field>
                    </FormGridItem>
                  ))}
                </FormGrid>
                <Alert
                  tone={read.count === 0 || read.short > 0 ? "warning" : "info"}
                >
                  {read.count === 0
                    ? read.open.length > 0
                      ? `Alınacak sonuç yok. ${String(read.open[0]?.line)}. satır: ${read.open[0]?.why ?? ""}`
                      : "Okunan sonuç yok; öğrenci no ile cevaplar ya da doğru sayısı sütunlarını seçin."
                    : [
                        `${String(read.count)} sonuç okundu`,
                        ...(read.absent === 0
                          ? []
                          : [`${String(read.absent)} kişi girmemiş`]),
                        ...(read.replaced === 0
                          ? []
                          : [
                              `${String(read.replaced)} kişinin sonucu değişecek`,
                            ]),
                        ...(read.short === 0
                          ? []
                          : [
                              `${String(read.short)} satırda cevap soru sayısından az; baştaki boşluk dosyada silinmişse cevaplar kayar`,
                            ]),
                      ].join(" · ")}
                </Alert>
              </div>
            ),
            validate: () =>
              read.count === 0 && read.open.every(isUndecidable)
                ? "Alınabilecek satır yok; sütunları ve denemenin cevap anahtarını denetleyin."
                : null,
          },
          {
            id: "rows",
            label: "Eşleşmeyenler",
            description:
              "Kimin olduğunu seçtiğiniz satır alınır; seçmediğiniz dışarıda kalır.",
            render: () => (
              <DataTable<OpenRow>
                label="Eşleşmeyen satırlar"
                rows={[...read.open]}
                getRowKey={({ index }) => String(index)}
                emptyMessage={`Eşleşmeyen satır yok; ${String(read.count)} sonuç alınacak.`}
                columns={[
                  {
                    key: "line",
                    readOnly: "log",
                    label: "Satır",
                    isNumeric: true,
                    render: ({ line }) => line,
                  },
                  {
                    key: "no",
                    readOnly: "log",
                    label: "No",
                    render: ({ no }) => no || "–",
                  },
                  {
                    key: "name",
                    readOnly: "log",
                    label: "Dosyadaki ad",
                    isAlwaysVisible: true,
                    render: ({ name }) => name || "–",
                  },
                  {
                    key: "why",
                    readOnly: "log",
                    label: "Neden",
                    render: ({ why }) => why,
                  },
                  {
                    key: "act",
                    srLabel: "İşlemler",
                    align: "end",
                    render: (each) =>
                      !isUndecidable(each) && (
                        <RowButton
                          label={
                            each.status === "invalid"
                              ? "Kitapçığı seç"
                              : "Kimin olduğunu seç"
                          }
                          onClick={() => setRow(each)}
                        />
                      ),
                  },
                ]}
              />
            ),
            validate: () => (read.count === 0 ? "Alınacak sonuç yok." : null),
          },
        ]}
        onFinish={async () => {
          onImported(
            await call<Imported>("exams.import", {
              exam,
              rows: file.rows,
              mapping: read.mapping,
              decisions,
            })
          );
        }}
      />
      {row !== null && (
        <RowDialog
          row={row}
          booklets={read.booklets}
          onClose={() => setRow(null)}
          onDecided={(decision) =>
            void attempt(async () => {
              await readAs(read.mapping, [
                ...decisions.filter(({ index }) => index !== decision.index),
                {
                  ...decisions.find(({ index }) => index === decision.index),
                  ...decision,
                },
              ]);
              setRow(null);
            })
          }
        />
      )}
    </>
  );
};

export type { ExamFile, Imported, Read, Section, Target };
export { ExamFileWizard, QuickTestDialog, ResultDialog, TargetDialog };

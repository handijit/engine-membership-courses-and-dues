import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  LeaveQuestion,
  Page as Screen,
  PatternState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { WriteGrid } from "../grid";
import { attempt, useEngine, useSaid } from "../kit";

type Question = {
  readonly index: number;
  readonly section: string;
  readonly no: number;
  readonly answer: string | null;
  readonly topic: string | null;
  readonly isCancelled: boolean;
};
/** An exam's questions (`exams.questions`). */
type Questions = {
  readonly name: string;
  readonly version: number;
  readonly rows: readonly Question[];
  readonly topics: Readonly<Record<string, readonly string[]>>;
};
type Draft = {
  readonly topic?: string | null;
  readonly isCancelled?: boolean;
};

const CANCELLED = "cancelled";
const lower = (text: string): string => text.toLocaleLowerCase("tr");

/** Cevaplar ve konular: what each question asks, and those cancelled after the exam. */
const ExamQuestionsPage = ({ id }: { readonly id: string }): ReactElement => {
  const { call } = useEngine();
  const said = useSaid();
  const [drafts, setDrafts] = useState<ReadonlyMap<number, Draft>>(new Map());
  const [isSaving, setSaving] = useState(false);
  const load = useLoad(
    () => call<Questions>("exams.questions", { exam: id }),
    [id]
  );
  const exam = load.data;
  const isTyped = drafts.size > 0;
  const topicOf = ({ index, topic }: Question): string | null => {
    const draft = drafts.get(index)?.topic;
    return draft === undefined ? topic : draft;
  };
  const isOut = ({ index, isCancelled }: Question): boolean =>
    drafts.get(index)?.isCancelled ?? isCancelled;
  /** A topic written before is found by its first letters; another is a new one. */
  const complete = (typed: string, { section }: Question): string => {
    const known = [
      ...(exam?.topics[section] ?? []),
      ...[...drafts.values()].flatMap(({ topic }) => topic ?? []),
    ];
    const exact = known.find((topic) => lower(topic) === lower(typed));
    const starting = [
      ...new Set(
        known.filter((topic) => lower(topic).startsWith(lower(typed)))
      ),
    ];
    return exact ?? (starting.length === 1 ? (starting[0] as string) : typed);
  };
  const save = (): Promise<void> =>
    attempt(async () => {
      setSaving(true);
      try {
        await call("exams.questions.save", {
          exam: id,
          version: exam?.version,
          changes: [...drafts].map(([index, draft]) => ({ index, ...draft })),
        });
        setDrafts(new Map());
        load.reload();
        await said("Konular kaydedildi.", load.reload);
      } finally {
        setSaving(false);
      }
    });
  return (
    <Screen
      title={
        exam === null || exam === undefined
          ? "Cevaplar ve konular"
          : `Cevaplar ve konular · ${exam.name}`
      }
      testId="exam-questions"
      layout="scroll"
      actions={
        <WriteButton
          type="button"
          variant={UIVariant.PRIMARY}
          disabled={!isTyped}
          isLoading={isSaving}
          onClick={() => save()}
        >
          Kaydet
        </WriteButton>
      }
    >
      <LeaveQuestion isDirty={isTyped} />
      <PatternState
        isLoading={load.isLoading && exam === null}
        error={load.error}
        onRetry={load.reload}
        isEmpty={false}
        empty={{ title: "" }}
      >
        <WriteGrid<Question>
          label="Sorular"
          rows={exam?.rows ?? []}
          rowKey={({ index }) => String(index)}
          isRowMuted={isOut}
          columns={[
            {
              key: "question",
              label: "Soru",
              width: "minmax(160px, 1fr)",
              isRowHeader: true,
              render: ({ no, section }) => `${section} ${String(no)}`,
            },
            {
              key: "answer",
              label: "Cevap",
              width: "80px",
              render: ({ answer }) => answer ?? "–",
            },
            {
              key: "topic",
              label: "Konu",
              width: "minmax(240px, 3fr)",
              render: (row) => topicOf(row) ?? "·",
              edit: {
                text: (row) => topicOf(row) ?? "",
                parse: (typed, row) => {
                  const text = typed.trim();
                  return text.length > 200
                    ? { error: "En çok 200 harf yazın." }
                    : { value: text === "" ? null : complete(text, row) };
                },
              },
            },
            {
              key: CANCELLED,
              label: "İptal",
              width: "96px",
              render: (row) => (isOut(row) ? "İptal" : "·"),
              edit: {
                text: (row) => (isOut(row) ? "iptal" : ""),
                parse: (typed) => ({ value: typed.trim() !== "" }),
              },
            },
          ]}
          onChange={(changes) =>
            setDrafts((before) => {
              const next = new Map(before);
              for (const { columnKey, row, value } of changes)
                next.set(row.index, {
                  ...next.get(row.index),
                  ...(columnKey === CANCELLED
                    ? { isCancelled: value as boolean }
                    : { topic: value as string | null }),
                });
              return next;
            })
          }
          testId="questions-grid"
        />
        <p className="hd-membership-note hd-membership-strip">
          Konunun ilk harflerini yazın, Enter alta geçer; daha önce yazdığınız
          konu tamamlanır. Tablodan kopyaladığınız konuları yapıştırabilirsiniz.
          İptal edilen soru kimsenin netine katılmaz.
        </p>
      </PatternState>
    </Screen>
  );
};

export { ExamQuestionsPage };

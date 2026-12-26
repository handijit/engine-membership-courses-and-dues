import { formatDay, formatPct } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  LeaveQuestion,
  Reference,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { DataTable, UISize, UIVariant } from "@handijitcom/ui";
import {
  dateCell,
  numberCell,
  textCell,
  useDraftRows,
} from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton, RowButtons } from "./buttons";
import { TargetDialog } from "./dialogs/exam";
import type { Target } from "./dialogs/exam";
import { attempt, saveCell, today, useEngine, useOpen, useSaid } from "./kit";

type Taken = {
  readonly id: string;
  readonly exam: string;
  readonly name: string;
  readonly type: string;
  readonly heldOn: string;
  readonly net: number;
  readonly rank: number | null;
  readonly of: number | null;
  readonly before: number | null;
};
type QuickTest = {
  readonly id: string;
  readonly version: number;
  readonly takenOn: string;
  readonly section: string;
  readonly topic: string;
  readonly questions: number;
  readonly correct: number;
  readonly wrong: number;
  readonly wrongPerRight: number;
  readonly net: number;
};
type Topic = {
  readonly id: string;
  readonly topic: string;
  readonly questions: number;
  readonly missRate: number;
};
/** A person's exams (`exams.person`). */
type PersonExam = {
  readonly exams: readonly Taken[];
  readonly quickTests: readonly QuickTest[];
  readonly targets: readonly Target[];
  readonly topics: readonly Topic[];
};

/** An empty row of the table; four wrongs take a right away, as in most tests. */
const NEW_TEST: QuickTest = {
  id: "",
  version: 0,
  takenOn: "",
  section: "",
  topic: "",
  questions: 0,
  correct: 0,
  wrong: 0,
  wrongPerRight: 4,
  net: 0,
};

/** A net, kept in hundredths: "13,5". */
const netText = (net: number): string =>
  (net / 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
/** What a net did since the exam before: "+2,5", "−7". */
const changeText = (change: number | null): string =>
  change === null
    ? "–"
    : change === 0
      ? "0"
      : `${change > 0 ? "+" : "−"}${netText(Math.abs(change))}`;
const rankText = (rank: number | null, of: number | null): string =>
  rank === null ? "–" : `${String(rank)} / ${String(of)}`;

/** Denemeler: a person's results, their goal, the small tests and what they should study. */
const PersonExams = ({ person }: { readonly person: string }): ReactElement => {
  const { call, print, term } = useEngine();
  const open = useOpen();
  const said = useSaid();
  const [dialog, setDialog] = useState<Target | null>(null);
  const load = useLoad(
    () => call<PersonExam>("exams.person", { contact: person }),
    [person]
  );
  const seen = load.data;
  const putTarget = (row: Target, values: Partial<Target>) =>
    saveCell(async () => {
      const { examType, label, net, scoreType } = { ...row, ...values };
      await call("exams.target.save", {
        contact: person,
        ...{ examType, label, net, scoreType },
      });
      load.reload();
    });
  const putTest = (row: QuickTest, values: Partial<QuickTest>) =>
    saveCell(async () => {
      // The net is worked out again from the counts.
      const { net, ...test } = { ...row, ...values };
      void net;
      await call("exams.quickTest.save", { contact: person, ...test });
      load.reload();
    });
  const countCell = (
    field: "questions" | "correct" | "wrong" | "wrongPerRight",
    max = 500
  ) =>
    numberCell<QuickTest>({
      min: 0,
      max,
      value: (row) => row[field],
      set: (row, count) => ({ ...row, [field]: count ?? 0 }),
      onSave: (row, count) =>
        count === null ? "Sayıyı yazın." : putTest(row, { [field]: count }),
    });
  const newTests = useDraftRows<QuickTest>({
    blank: () => ({ ...NEW_TEST, takenOn: today() }),
    missing: ({ section, questions }) =>
      section === ""
        ? "Dersi yazın."
        : questions === 0
          ? "Soru sayısını yazın."
          : null,
    onSave: ({ id, version, net, ...test }) =>
      saveCell(async () => {
        void [id, version, net];
        await call("exams.quickTest.save", { contact: person, ...test });
        saved("Mini deneme eklendi.");
      }),
  });
  const button = (label: string, onClick: () => void): ReactElement => (
    <WriteButton
      isNew
      type="button"
      variant={UIVariant.SECONDARY}
      size={UISize.SMALL}
      onClick={onClick}
    >
      {label}
    </WriteButton>
  );
  const saved = (text: string): void => {
    setDialog(null);
    load.reload();
    void said(text, load.reload);
  };
  const goalOf = (type: string): Target | undefined =>
    seen?.targets.find(({ examType }) => examType === type);
  return (
    <>
      <TableCard title={term("exam.plural")}>
        <DataTable<Taken>
          label={term("exam.plural")}
          rows={[...(seen?.exams ?? [])]}
          getRowKey={({ id }) => id}
          emptyMessage={load.error ?? "Henüz deneme sonucu yok."}
          columns={[
            {
              key: "heldOn",
              readOnly: "computed",
              label: "Tarih",
              render: ({ heldOn }) => formatDay(heldOn),
            },
            {
              key: "name",
              readOnly: "computed",
              label: term("exam"),
              isAlwaysVisible: true,
              render: (row) => (
                <Reference text={row.name} onOpen={open("exam", row.exam)} />
              ),
            },
            {
              key: "type",
              readOnly: "computed",
              label: "Sınav türü",
              render: ({ type }) => type,
            },
            {
              key: "net",
              readOnly: "computed",
              label: "Net",
              isNumeric: true,
              render: ({ net }) => netText(net),
            },
            {
              key: "change",
              readOnly: "computed",
              label: "Öncekine göre",
              isNumeric: true,
              render: ({ before, net }) =>
                changeText(before === null ? null : net - before),
            },
            {
              key: "rank",
              readOnly: "computed",
              label: "Sıra",
              isNumeric: true,
              render: ({ of, rank }) => rankText(rank, of),
            },
            {
              key: "act",
              srLabel: "İşlemler",
              align: "end",
              render: ({ id }) => (
                <RowButton
                  label="Yazdır"
                  isWrite={false}
                  onClick={() =>
                    void print({
                      output: "exam-report",
                      record: id,
                      layout: "A4",
                    })
                  }
                />
              ),
            },
          ]}
        />
      </TableCard>
      {(seen?.topics.length ?? 0) > 0 && (
        <TableCard title="Çalışılacak konular">
          <DataTable<Topic>
            label="Çalışılacak konular"
            rows={[...(seen?.topics ?? [])]}
            getRowKey={({ id }) => id}
            emptyMessage=""
            columns={[
              {
                key: "topic",
                readOnly: "computed",
                label: "Konu",
                isAlwaysVisible: true,
                render: ({ topic }) => topic,
              },
              {
                key: "questions",
                readOnly: "computed",
                label: "Soru",
                isNumeric: true,
                render: ({ questions }) => questions,
              },
              {
                key: "missRate",
                readOnly: "computed",
                label: "Yanlış ve boş",
                isNumeric: true,
                render: ({ missRate }) => formatPct(missRate as never),
              },
            ]}
          />
        </TableCard>
      )}
      <TableCard
        title="Hedefler"
        toolbar={button("Hedef yaz", () =>
          setDialog({
            id: "",
            examType: seen?.exams[0]?.type ?? "",
            label: "",
            scoreType: "",
            net: null,
          })
        )}
      >
        <DataTable<Target>
          label="Hedefler"
          rows={[...(seen?.targets ?? [])]}
          getRowKey={({ id }) => id}
          emptyMessage={load.error ?? "Henüz hedef yazılmamış."}
          columns={[
            {
              key: "examType",
              readOnly: "computed",
              label: "Sınav türü",
              isAlwaysVisible: true,
              render: ({ examType }) => examType,
            },
            {
              key: "label",
              label: "Hedef",
              edit: textCell({
                maxLength: 200,
                value: ({ label }) => label,
                onSave: (row, label) => putTarget(row, { label }),
              }),
              render: ({ label }) => label || "–",
            },
            {
              key: "scoreType",
              label: "Puan türü",
              edit: textCell({
                maxLength: 40,
                value: ({ scoreType }) => scoreType,
                onSave: (row, scoreType) => putTarget(row, { scoreType }),
              }),
              render: ({ scoreType }) => scoreType || "–",
            },
            {
              key: "net",
              label: "Hedef net",
              // Typed whole, kept in hundredths, as the form does.
              edit: numberCell({
                min: 0,
                max: 400,
                value: ({ net }) =>
                  net === null ? null : Math.round(net / 100),
                onSave: (row, net) =>
                  putTarget(row, { net: net === null ? null : net * 100 }),
              }),
              isNumeric: true,
              render: ({ net }) => (net === null ? "–" : netText(net)),
            },
            {
              key: "gap",
              readOnly: "computed",
              label: "Son denemeye göre",
              isNumeric: true,
              render: ({ examType }) => {
                const target = goalOf(examType)?.net ?? null;
                const latest = seen?.exams.find(
                  ({ type }) => type === examType
                );
                return target === null || latest === undefined
                  ? "–"
                  : changeText(latest.net - target);
              },
            },
            {
              key: "act",
              srLabel: "İşlemler",
              align: "end",
              render: (row) => (
                <RowButton label="Değiştir" onClick={() => setDialog(row)} />
              ),
            },
          ]}
        />
      </TableCard>
      <TableCard
        title="Mini denemeler"
        toolbar={button("Mini deneme ekle", newTests.add)}
      >
        <LeaveQuestion isDirty={newTests.hasUnsaved} />
        <DataTable<QuickTest>
          label="Mini denemeler"
          rows={[...(seen?.quickTests ?? [])]}
          draftRows={newTests}
          getRowKey={({ id }) => id}
          emptyMessage={load.error ?? "Henüz mini deneme yok."}
          columns={[
            {
              key: "takenOn",
              label: "Tarih",
              edit: dateCell({
                max: today(),
                value: ({ takenOn }) => takenOn,
                set: (row, takenOn) => ({
                  ...row,
                  takenOn: takenOn ?? today(),
                }),
                onSave: (row, takenOn) =>
                  takenOn === null ? "Günü seçin." : putTest(row, { takenOn }),
              }),
              render: ({ takenOn }) => formatDay(takenOn),
            },
            {
              key: "section",
              label: "Ders",
              isAlwaysVisible: true,
              edit: textCell({
                maxLength: 100,
                value: ({ section }) => section,
                set: (row, section) => ({ ...row, section }),
                onSave: (row, section) =>
                  section === "" ? "Dersi yazın." : putTest(row, { section }),
              }),
              render: ({ section }) => section,
            },
            {
              key: "topic",
              label: "Konu",
              edit: textCell({
                maxLength: 200,
                value: ({ topic }) => topic,
                set: (row, topic) => ({ ...row, topic }),
                onSave: (row, topic) => putTest(row, { topic }),
              }),
              render: ({ topic }) => topic || "–",
            },
            {
              key: "questions",
              label: "Soru",
              isNumeric: true,
              edit: countCell("questions"),
              render: ({ questions }) => questions,
            },
            {
              key: "correct",
              label: "Doğru",
              isNumeric: true,
              edit: countCell("correct"),
              render: ({ correct }) => correct,
            },
            {
              key: "wrong",
              label: "Yanlış",
              isNumeric: true,
              edit: countCell("wrong"),
              render: ({ wrong }) => wrong,
            },
            {
              key: "wrongPerRight",
              label: "Kaç yanlış bir doğruyu götürür",
              isNumeric: true,
              edit: countCell("wrongPerRight", 10),
              render: ({ wrongPerRight }) => wrongPerRight,
            },
            {
              key: "net",
              readOnly: "computed",
              label: "Net",
              isNumeric: true,
              render: ({ net }) => netText(net),
            },
            {
              key: "act",
              srLabel: "İşlemler",
              align: "end",
              render: ({ id, version }) => (
                <RowButtons>
                  <RowButton
                    label="Sil"
                    onClick={() =>
                      void attempt(async () => {
                        await call("exams.quickTest.remove", { id, version });
                        saved("Mini deneme silindi.");
                      })
                    }
                  />
                </RowButtons>
              ),
            },
          ]}
        />
      </TableCard>
      {dialog !== null && (
        <TargetDialog
          person={person}
          target={dialog}
          onClose={() => setDialog(null)}
          onSaved={() => saved("Hedef yazıldı.")}
        />
      )}
    </>
  );
};

export { changeText, netText, PersonExams, rankText };

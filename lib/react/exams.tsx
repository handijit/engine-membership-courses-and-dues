import { formatDay, formatPct } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { Reference, TableCard, WriteButton } from "@handijitcom/app-kit/react";
import { DataTable, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton, RowButtons } from "./buttons";
import { QuickTestDialog, TargetDialog } from "./dialogs/exam";
import type { Target } from "./dialogs/exam";
import { attempt, useEngine, useOpen, useSaid } from "./kit";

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
  const [dialog, setDialog] = useState<"quick" | Target | null>(null);
  const load = useLoad(
    () => call<PersonExam>("exams.person", { contact: person }),
    [person]
  );
  const seen = load.data;
  const button = (label: string, onClick: () => void): ReactElement => (
    <WriteButton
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
              label: "Tarih",
              render: ({ heldOn }) => formatDay(heldOn),
            },
            {
              key: "name",
              label: term("exam"),
              isAlwaysVisible: true,
              render: (row) => (
                <Reference text={row.name} onOpen={open("exam", row.exam)} />
              ),
            },
            { key: "type", label: "Sınav türü", render: ({ type }) => type },
            {
              key: "net",
              label: "Net",
              isNumeric: true,
              render: ({ net }) => netText(net),
            },
            {
              key: "change",
              label: "Öncekine göre",
              isNumeric: true,
              render: ({ before, net }) =>
                changeText(before === null ? null : net - before),
            },
            {
              key: "rank",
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
                label: "Konu",
                isAlwaysVisible: true,
                render: ({ topic }) => topic,
              },
              {
                key: "questions",
                label: "Soru",
                isNumeric: true,
                render: ({ questions }) => questions,
              },
              {
                key: "missRate",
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
              label: "Sınav türü",
              isAlwaysVisible: true,
              render: ({ examType }) => examType,
            },
            {
              key: "label",
              label: "Hedef",
              render: ({ label }) => label || "–",
            },
            {
              key: "scoreType",
              label: "Puan türü",
              render: ({ scoreType }) => scoreType || "–",
            },
            {
              key: "net",
              label: "Hedef net",
              isNumeric: true,
              render: ({ net }) => (net === null ? "–" : netText(net)),
            },
            {
              key: "gap",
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
        toolbar={button("Mini deneme ekle", () => setDialog("quick"))}
      >
        <DataTable<QuickTest>
          label="Mini denemeler"
          rows={[...(seen?.quickTests ?? [])]}
          getRowKey={({ id }) => id}
          emptyMessage={load.error ?? "Henüz mini deneme yok."}
          columns={[
            {
              key: "takenOn",
              label: "Tarih",
              render: ({ takenOn }) => formatDay(takenOn),
            },
            {
              key: "section",
              label: "Ders ve konu",
              isAlwaysVisible: true,
              render: ({ section, topic }) =>
                [section, topic].filter(Boolean).join(": "),
            },
            {
              key: "counts",
              label: "Soru · doğru · yanlış",
              render: ({ correct, questions, wrong }) =>
                [questions, correct, wrong].join(" · "),
            },
            {
              key: "net",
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
      {dialog === "quick" ? (
        <QuickTestDialog
          person={person}
          onClose={() => setDialog(null)}
          onSaved={() => saved("Mini deneme eklendi.")}
        />
      ) : (
        dialog !== null && (
          <TargetDialog
            person={person}
            target={dialog}
            onClose={() => setDialog(null)}
            onSaved={() => saved("Hedef yazıldı.")}
          />
        )
      )}
    </>
  );
};

export { changeText, netText, PersonExams, rankText };

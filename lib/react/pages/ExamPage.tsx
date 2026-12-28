import { formatDay, formatPct } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  PatternState,
  RecordPage,
  Reference,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  Alert,
  Button,
  ConfirmDialog,
  DataTable,
  formatPhone,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ONE_LINE } from "../columns";
import { useCardCells } from "../cells";
import { RowButton, RowButtons } from "../buttons";
import { ExamFileWizard, ResultDialog } from "../dialogs/exam";
import type { ExamFile, Imported, Read, Section } from "../dialogs/exam";
import { TaskDialog } from "../dialogs/task";
import { changeText, netText, rankText } from "../exams";
import {
  attempt,
  capital,
  formFields,
  numberOf,
  textOf,
  useEngine,
  useOpen,
  useSaid,
  useScreenNavigation,
} from "../kit";
import type { Named, Row } from "../kit";
import { PickTable } from "../pick";

type Student = {
  readonly id: string;
  readonly contact: string;
  readonly name: string;
  readonly group: string | null;
  readonly correct: number;
  readonly wrong: number;
  readonly blank: number;
  readonly net: number;
  readonly nets: readonly number[];
  readonly rank: number | null;
  readonly groupRank: number | null;
  readonly groupSize: number | null;
  readonly change: number | null;
  readonly before: number | null;
};
type Topic = {
  readonly id: string;
  readonly topic: string;
  readonly questions: number;
  readonly wrong: number;
  readonly blank: number;
  readonly missRate: number;
};
type Analysis = {
  readonly sections: readonly Section[];
  readonly withoutOrder: readonly string[];
  readonly rows: readonly Student[];
  readonly average: number;
  readonly topics: readonly Topic[];
};
type StudyGroup = {
  readonly id: string;
  readonly topic: string;
  readonly people: readonly {
    readonly contact: string;
    readonly name: string;
  }[];
};
type Loaded = {
  readonly row: Row;
  readonly analysis: Analysis;
  readonly study: {
    readonly rate: number;
    readonly groups: readonly StudyGroup[];
  };
  readonly guidance: {
    readonly least: number;
    readonly rows: readonly (Student & {
      readonly phone: string | null;
      readonly phoneOf: string;
    })[];
  };
};
type Dialog =
  | { readonly kind: "edit" | "enter" | "remove" }
  | { readonly kind: "task"; readonly person: Named };

/** Deneme: who made how many nets, the topics missed, the study groups to open and who fell. */
const ExamPage = ({
  id,
  tab = "results",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, client, lower, print, printMerged, recordOf, term } =
    useEngine();
  const navigation = useScreenNavigation();
  const open = useOpen();
  const said = useSaid();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [file, setFile] = useState<(ExamFile & { readonly seen: Read }) | null>(
    null
  );
  /** The topics whose group is opened; none until they are picked. */
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const load = useLoad(async (): Promise<Loaded> => {
    const [row, analysis, study, guidance] = await Promise.all([
      call<Row>("exams.exam:get", id),
      call<Analysis>("exams.analysis", { exam: id }),
      call<Loaded["study"]>("exams.studyGroups.suggest", { exam: id }),
      call<Loaded["guidance"]>("exams.guidance", { exam: id }),
    ]);
    return { row, analysis, study, guidance };
  }, [id]);
  const loaded = load.data ?? null;
  const cardCell = useCardCells("contact", load.reload);
  const close = (): void => setDialog(null);
  const changed = (text: string): void => {
    close();
    load.reload();
    void said(text, load.reload);
  };
  const imported = ({ left, written }: Imported): void => {
    setFile(null);
    changed(
      `${String(written)} sonuç alındı${left === 0 ? "." : `, ${String(left)} satır dışarıda kaldı.`}`
    );
  };
  // A publisher whose columns are known, with no row left open, has nothing else to be asked.
  const upload = (): Promise<void> =>
    attempt(async () => {
      const { fileName, sheets } = await client.transfer.readSheet();
      const [sheet] = sheets;
      if (sheet === undefined) return;
      const { rows } = sheet;
      const seen = await call<Read>("exams.read", { exam: id, rows });
      if (
        seen.isRemembered &&
        seen.count > 0 &&
        seen.short === 0 &&
        seen.open.length === 0
      )
        imported(await call<Imported>("exams.import", { exam: id, rows }));
      else setFile({ name: fileName ?? sheet.name, rows, seen });
    });
  const name = loaded === null ? term("exam") : String(loaded.row["name"]);
  if (file !== null)
    return (
      <ExamFileWizard
        exam={id}
        file={file}
        seen={file.seen}
        onClose={() => setFile(null)}
        onImported={imported}
      />
    );
  const students = loaded?.analysis.rows ?? [];
  const hasResults = students.length > 0;
  const uploading = {
    label: "Sonuç dosyası yükle",
    onClick: () => upload(),
  };
  const personColumn = <Item extends Student>(): DataTableColumn<Item> => ({
    key: "name",
    readOnly: "computed" as const,
    label: term("person"),
    isAlwaysVisible: true,
    render: (row) => (
      <Reference text={row.name} onOpen={open("person", row.contact)} />
    ),
  });
  const groups = loaded?.study.groups ?? [];
  const taken = groups.filter(({ id: topic }) => picked.has(topic));
  const openStudyGroups = (): Promise<void> =>
    attempt(async () => {
      await call("exams.studyGroups.create", {
        exam: id,
        groups: taken.map(({ people, topic }) => ({
          topic,
          contacts: people.map(({ contact }) => contact),
        })),
      });
      setPicked(new Set());
      await said(
        `${String(taken.length)} etüt grubu açıldı; ${term("group.plural")} sayfasında.`,
        load.reload
      );
    });
  const hasTopics = (loaded?.analysis.topics.length ?? 0) > 0;
  /** What stands in a tab's place until there is something to read in it. */
  const emptyTab = (title: string): ReactElement => (
    <ContentCard>
      <PatternState
        isEmpty
        empty={
          hasResults && !hasTopics
            ? {
                title: "Soruların konusu yazılmamış.",
                description:
                  "Konular yazılınca eksikler ve etüt önerisi burada görünür.",
                action: (
                  <Button
                    type="button"
                    variant={UIVariant.SECONDARY}
                    onClick={() =>
                      navigation.navigate({ view: "exam-questions", id })
                    }
                  >
                    Konuları yaz
                  </Button>
                ),
              }
            : { title }
        }
      >
        {null}
      </PatternState>
    </ContentCard>
  );
  return (
    <>
      <RecordPage
        title={name}
        {...(loaded === null
          ? {}
          : {
              meta: [
                textOf(loaded.row, "exam_type"),
                textOf(loaded.row, "publisher"),
                formatDay(String(loaded.row["held_on"])),
                hasResults
                  ? `${String(students.length)} kişi · ortalama ${netText(loaded.analysis.average)} net`
                  : `${String(numberOf(loaded.row, "question_count"))} soru`,
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: term("exam.plural"),
          onClick: () => navigation.navigate({ view: "exams" }),
        }}
        nextStep={{ ...uploading, isWrite: true }}
        actions={[
          {
            id: "questions",
            label: "Cevaplar ve konular",
            onSelect: () => navigation.navigate({ view: "exam-questions", id }),
          },
          {
            id: "print",
            label: "Karneleri yazdır",
            onSelect: async () => {
              if (hasResults)
                await attempt(() =>
                  printMerged(
                    students.map(({ id: record }) => ({
                      output: "exam-report",
                      record,
                      layout: "A4",
                    }))
                  )
                );
              else toast.info("Henüz sonuç yok.");
            },
          },
          {
            id: "enter",
            label: "Elle sonuç gir",
            isWrite: true,
            onSelect: () => setDialog({ kind: "enter" }),
          },
          {
            id: "edit",
            label: "Düzenle",
            isWrite: true,
            onSelect: () => setDialog({ kind: "edit" }),
          },
          {
            id: "remove",
            label: `${capital(lower("exam.acc"))} sil`,
            isDanger: true,
            isWrite: true,
            onSelect: () => setDialog({ kind: "remove" }),
          },
        ]}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "exam", id, tab: next })
        }
        isLoading={load.isLoading && loaded === null}
        error={load.error}
        onRetry={load.reload}
        testId="exam"
        tabs={[
          {
            id: "results",
            label: "Sonuçlar",
            count: students.length,
            frame: "cards",
            content: (
              <TableCard>
                <DataTable<Student>
                  label="Sonuçlar"
                  rows={students}
                  getRowKey={(row) => row.id}
                  emptyMessage="Henüz sonuç yok; sonuç dosyasını yükleyin."
                  columns={[
                    {
                      key: "rank",
                      readOnly: "computed" as const,
                      label: "Sıra",
                      isNumeric: true,
                      render: ({ rank }) => rank ?? "–",
                    },
                    personColumn(),
                    {
                      key: "group",
                      readOnly: "computed" as const,
                      label: term("group"),
                      render: ({ group }) => group ?? "–",
                    },
                    ...(loaded?.analysis.sections ?? []).map(
                      ({ code, label }, at) => ({
                        key: code,
                        readOnly: "computed" as const,
                        label,
                        isNumeric: true,
                        render: ({ nets }: Student) =>
                          netText(nets[at] as number),
                      })
                    ),
                    {
                      key: "net",
                      readOnly: "computed" as const,
                      label: "Net",
                      isNumeric: true,
                      render: ({ net }) => <strong>{netText(net)}</strong>,
                    },
                    {
                      key: "change",
                      readOnly: "computed" as const,
                      label: "Öncekine göre",
                      isNumeric: true,
                      render: ({ change }) => changeText(change),
                    },
                    {
                      key: "groupRank",
                      readOnly: "computed" as const,
                      label: `${term("group")} sırası`,
                      isNumeric: true,
                      render: ({ groupRank, groupSize }) =>
                        rankText(groupRank, groupSize),
                    },
                    {
                      key: "act",
                      srLabel: "İşlemler",
                      align: "end",
                      render: (row) => (
                        <RowButtons>
                          <RowButton
                            label="Yazdır"
                            isWrite={false}
                            onClick={() =>
                              print({
                                output: "exam-report",
                                record: row.id,
                                layout: "A4",
                              })
                            }
                          />
                          <RowButton
                            label="Sil"
                            onClick={() =>
                              attempt(async () => {
                                await call("exams.result.remove", {
                                  id: row.id,
                                });
                                changed(`${row.name}: sonuç silindi.`);
                              })
                            }
                          />
                        </RowButtons>
                      ),
                    },
                  ]}
                />
              </TableCard>
            ),
          },
          {
            id: "topics",
            label: "Konu eksikleri",
            frame: "cards",
            content: !hasTopics ? (
              emptyTab("Henüz sonuç yok.")
            ) : (
              <>
                {(loaded?.analysis.withoutOrder.length ?? 0) > 0 && (
                  <Alert tone="warning">
                    {loaded?.analysis.withoutOrder.join(", ")} kitapçığının soru
                    sırası yazılmadı; konular ilk kitapçığın sırasıyla okunuyor.
                    Düzenle penceresinde yazın.
                  </Alert>
                )}
                <TableCard>
                  <DataTable<Topic>
                    label="Konu eksikleri"
                    rows={[...(loaded?.analysis.topics ?? [])]}
                    getRowKey={(row) => row.id}
                    emptyMessage=""
                    columns={[
                      {
                        key: "topic",
                        readOnly: "computed" as const,
                        label: "Konu",
                        isAlwaysVisible: true,
                        render: ({ topic }) => topic,
                      },
                      {
                        key: "questions",
                        readOnly: "computed" as const,
                        label: "Soru",
                        isNumeric: true,
                        render: ({ questions }) => questions,
                      },
                      {
                        key: "wrong",
                        readOnly: "computed" as const,
                        label: "Yanlış",
                        isNumeric: true,
                        render: ({ wrong }) => wrong,
                      },
                      {
                        key: "blank",
                        readOnly: "computed" as const,
                        label: "Boş",
                        isNumeric: true,
                        render: ({ blank }) => blank,
                      },
                      {
                        key: "missRate",
                        readOnly: "computed" as const,
                        label: "Kaçırılan",
                        isNumeric: true,
                        render: ({ missRate }) => formatPct(missRate as never),
                      },
                    ]}
                  />
                </TableCard>
              </>
            ),
          },
          {
            id: "study",
            label: "Etüt grubu önerisi",
            frame: "cards",
            content:
              groups.length === 0 ? (
                emptyTab(
                  hasTopics ? "Etüt gerektiren konu yok." : "Henüz sonuç yok."
                )
              ) : (
                <TableCard
                  title={`Konunun ${formatPct((loaded?.study.rate ?? 0) as never)} ve fazlasını kaçıranlar`}
                  toolbar={
                    <WriteButton
                      type="button"
                      variant={UIVariant.SECONDARY}
                      size={UISize.SMALL}
                      disabled={taken.length === 0}
                      onClick={() => openStudyGroups()}
                    >
                      Etüt gruplarını aç
                    </WriteButton>
                  }
                >
                  <PickTable<StudyGroup>
                    label="Etüt grubu önerisi"
                    rows={groups}
                    keyOf={(row) => row.id}
                    nameOf={({ topic }) => topic}
                    left={
                      new Set(
                        groups
                          .map((row) => row.id)
                          .filter((topic) => !picked.has(topic))
                      )
                    }
                    onChange={(left) =>
                      setPicked(
                        new Set(
                          groups
                            .map((row) => row.id)
                            .filter((topic) => !left.has(topic))
                        )
                      )
                    }
                    emptyMessage=""
                    columns={[
                      {
                        key: "topic",
                        readOnly: "computed" as const,
                        label: "Konu",
                        isAlwaysVisible: true,
                        render: ({ topic }) => topic,
                      },
                      {
                        key: "count",
                        readOnly: "computed" as const,
                        label: "Kişi",
                        isNumeric: true,
                        render: ({ people }) => people.length,
                      },
                      {
                        key: "people",
                        readOnly: "computed" as const,
                        label: term("person.plural"),
                        render: ({ people }) =>
                          people.length > 4
                            ? `${people
                                .slice(0, 4)
                                .map(({ name: each }) => each)
                                .join(
                                  ", "
                                )} ve ${String(people.length - 4)} kişi daha`
                            : people.map(({ name: each }) => each).join(", "),
                      },
                    ]}
                  />
                </TableCard>
              ),
          },
          {
            id: "guidance",
            label: "Rehberlik",
            count: loaded?.guidance.rows.length ?? 0,
            frame: "cards",
            content: (
              <TableCard>
                <DataTable<Loaded["guidance"]["rows"][number]>
                  label="Rehberlik"
                  rows={[...(loaded?.guidance.rows ?? [])]}
                  getRowKey={(row) => row.id}
                  emptyMessage={`Neti ${netText(loaded?.guidance.least ?? 0)} ya da daha çok düşen yok.`}
                  columns={[
                    personColumn(),
                    {
                      key: "group",
                      readOnly: "computed" as const,
                      label: term("group"),
                      render: ({ group }) => group ?? "–",
                    },
                    {
                      key: "phone",
                      label: "Telefon",
                      ...cardCell<Loaded["guidance"]["rows"][number]>("phone", {
                        of: ({ phoneOf }) => phoneOf,
                        value: ({ phone }) => phone,
                      }),
                      className: ONE_LINE,
                      render: ({ phone }) =>
                        phone === null ? "–" : formatPhone(phone),
                    },
                    {
                      key: "before",
                      readOnly: "computed" as const,
                      label: "Önceki net",
                      isNumeric: true,
                      render: ({ before }) => netText(before as number),
                    },
                    {
                      key: "net",
                      readOnly: "computed" as const,
                      label: "Net",
                      isNumeric: true,
                      render: ({ net }) => netText(net),
                    },
                    {
                      key: "change",
                      readOnly: "computed" as const,
                      label: "Değişim",
                      isNumeric: true,
                      render: ({ change }) => changeText(change),
                    },
                    {
                      key: "act",
                      srLabel: "İşlemler",
                      align: "end",
                      render: ({ contact, name: each }) => (
                        <RowButton
                          label="Hatırlatma ekle"
                          onClick={() =>
                            setDialog({
                              kind: "task",
                              person: { id: contact, name: each },
                            })
                          }
                        />
                      ),
                    },
                  ]}
                />
              </TableCard>
            ),
          },
        ]}
      />
      {loaded === null || dialog === null ? null : dialog.kind === "edit" ? (
        <ProgramRecordDialog
          record="exam"
          row={loaded.row}
          fields={formFields(recordOf("exam"))}
          title={name}
          onClose={close}
          onSaved={() => changed(`${term("exam")} kaydedildi.`)}
        />
      ) : dialog.kind === "enter" ? (
        <ResultDialog
          exam={id}
          sections={loaded.analysis.sections}
          onClose={close}
          onSaved={() => changed("Sonuç kaydedildi.")}
        />
      ) : dialog.kind === "task" ? (
        <TaskDialog
          person={dialog.person}
          title={`${name} sonucunu konuş`}
          onClose={close}
          onSaved={close}
        />
      ) : (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${name} silinsin mi?`}
          description="Yalnız sonucu olmayan deneme silinir."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={() =>
            attempt(async () => {
              await call("exams.exam:remove", {
                id,
                version: loaded.row.version,
              });
              navigation.navigate({ view: "exams" });
              toast.success(`${name} silindi.`);
            })
          }
        />
      )}
    </>
  );
};

export { ExamPage };

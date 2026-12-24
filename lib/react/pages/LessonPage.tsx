import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  RecordPage,
  Reference,
  TableCard,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { ATTENDANCE_MARKS } from "@handijitcom/engine-membership-courses-and-dues";
import type { AttendanceMark } from "@handijitcom/engine-membership-courses-and-dues";
import {
  ChipGroup,
  DataTable,
  FormGrid,
  FormGridItem,
  formatMoney,
  StatusBadge,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { SessionDialog } from "../dialogs/lesson";
import { ReasonDialog } from "../dialogs/reason";
import {
  attempt,
  capital,
  RecordChoice,
  useEngine,
  useOpen,
  useSaid,
  useSave,
  useScreenNavigation,
} from "../kit";
import type { Named } from "../kit";
import { lessonTime, rollOf, STATE_TONES, stateText } from "../lesson";
import type { BoardLesson, LessonPhase } from "../lesson";

type Person = {
  readonly contact: string;
  readonly name: string;
  readonly status: string | null;
  readonly isMakeup: boolean;
  readonly remaining: number | null;
  readonly isFrozen: boolean;
  /** The mark took a right and there was none left. */
  readonly isShort: boolean;
  readonly owed: number;
};
type LessonList = {
  readonly lesson: {
    readonly id: string;
    readonly name: string;
    readonly group: string | null;
    readonly startsAt: string;
    readonly duration: number;
    readonly status: string;
    readonly closedAt: string | null;
    readonly phase: LessonPhase;
  };
  readonly people: readonly Person[];
};

const MARKS = ATTENDANCE_MARKS.map(({ value, label }) => ({ value, label }));
const isMark = (status: string | null): status is AttendanceMark =>
  ATTENDANCE_MARKS.some(({ value }) => value === status);

/** What must be known of a person before the lesson, beside their name. */
const Flags = ({ person }: { readonly person: Person }): ReactElement => (
  <span className="hd-membership-flags">
    {person.isMakeup && <StatusBadge tone="info">Telafi</StatusBadge>}
    {person.isFrozen && <StatusBadge tone="neutral">Dondurulmuş</StatusBadge>}
    {person.isShort && <StatusBadge tone="danger">Hakkı yok</StatusBadge>}
    {person.status !== null && !isMark(person.status) && (
      <StatusBadge tone={STATE_TONES[person.status] ?? "neutral"}>
        {stateText(person.status)}
      </StatusBadge>
    )}
  </span>
);

/** One who comes to this lesson only: a guest, a makeup by hand. */
const AddDialog = ({
  onAdd,
  onClose,
}: {
  readonly onAdd: (person: Named) => Promise<void>;
  readonly onClose: () => void;
}): ReactElement => {
  const { term } = useEngine();
  const [person, setPerson] = useState<Named | null>(null);
  const save = useSave(["contact"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Kişi ekle"
      submitLabel="Ekle"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() => onAdd(person as Named), {
          contact: person === null && "Kişiyi seçin.",
        });
        if (isDone) onClose();
      }}
      size="compact"
      testId="lesson-add-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="party.contact"
            label={term("person")}
            value={person}
            onChange={setPerson}
            filters={{ status: ["active"] }}
            error={save.fieldError("contact")}
            isRequired
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** A lesson: everyone marked on one screen, then closed. */
const LessonPage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, lower, print, term } = useEngine();
  const navigation = useScreenNavigation();
  const open = useOpen();
  const said = useSaid();
  // What a mark answers is the whole list again: nothing is read twice.
  const [shown, setShown] = useState<LessonList | null>(null);
  const [dialog, setDialog] = useState<
    "cancel" | "add" | { readonly lesson: BoardLesson } | null
  >(null);
  const load = useLoad(async () => {
    const list = await call<LessonList>("attendance.list", { session: id });
    setShown(list);
    return list;
  }, [id]);
  const data = shown ?? load.data;
  const lesson = data?.lesson ?? null;
  const people = data?.people ?? [];
  const isClosed = lesson !== null && lesson.closedAt !== null;
  const isCancelled = lesson?.status === "cancelled";
  const roll =
    lesson === null ? null : rollOf({ isClosed, phase: lesson.phase });
  const waiting = people.filter(
    ({ status }) => status === null || status === "enrolled"
  ).length;
  const mark = (contact: string, status: AttendanceMark | null): void => {
    if (status === null) return;
    void attempt(async () => {
      setShown(
        await call<LessonList>("attendance.mark", {
          session: id,
          contact,
          status,
        })
      );
    });
  };
  const date = lesson?.startsAt.slice(0, 10) ?? "";
  return (
    <>
      <RecordPage
        title={lesson?.name ?? term("lesson")}
        {...(lesson === null || roll === null
          ? {}
          : {
              status: isCancelled
                ? { label: "İptal", tone: "neutral" as const }
                : { label: roll.title, tone: roll.tone },
              meta: `${lessonTime(lesson.startsAt)} · ${String(lesson.duration)} dakika · ${String(people.length)} kişi`,
            })}
        back={{
          label: term("attendance"),
          onClick: () => navigation.navigate({ view: "attendance" }),
        }}
        {...(lesson === null || isClosed || isCancelled
          ? {}
          : {
              nextStep: {
                label: "Yoklamayı kapat",
                isWrite: true,
                onClick: () =>
                  void attempt(async () => {
                    setShown(
                      await call<LessonList>("attendance.close", {
                        session: id,
                      })
                    );
                    toast.success("Yoklama kapandı.");
                  }),
              },
              secondaryActions:
                waiting === 0
                  ? []
                  : [
                      {
                        id: "all-came",
                        label: "Kalanlar geldi",
                        isWrite: true,
                        onSelect: () =>
                          void attempt(async () => {
                            setShown(
                              await call<LessonList>("attendance.markAll", {
                                session: id,
                              })
                            );
                          }),
                      },
                    ],
            })}
        actions={
          lesson === null
            ? []
            : [
                ...(isClosed || isCancelled
                  ? []
                  : [
                      {
                        id: "add",
                        label: "Kişi ekle",
                        isWrite: true,
                        onSelect: () => setDialog("add"),
                      },
                      {
                        id: "edit",
                        label: `${capital(lower("lesson.acc"))} değiştir`,
                        isWrite: true,
                        onSelect: () =>
                          void attempt(async () => {
                            const board = await call<readonly BoardLesson[]>(
                              "schedule.board",
                              { from: date, to: date }
                            );
                            const found = board.find((each) => each.id === id);
                            if (found !== undefined)
                              setDialog({ lesson: found });
                          }),
                      },
                    ]),
                ...(lesson.group === null
                  ? []
                  : [
                      {
                        id: "sheet",
                        label: "Föyü yazdır",
                        onSelect: () =>
                          void print({
                            output: "attendance-sheet",
                            record: lesson.group as string,
                            params: { from: date, to: date },
                          }),
                      },
                    ]),
                ...(isClosed || isCancelled
                  ? []
                  : [
                      {
                        id: "cancel",
                        label: `${capital(lower("lesson.acc"))} iptal et`,
                        isDanger: true,
                        isWrite: true,
                        onSelect: () => setDialog("cancel"),
                      },
                    ]),
              ]
        }
        isLoading={load.isLoading && data === null}
        error={load.error}
        onRetry={load.reload}
        testId="lesson"
        tabs={[
          {
            id: "list",
            label: term("attendance"),
            frame: "cards",
            content: (
              <TableCard>
                <DataTable<Person>
                  label={term("attendance")}
                  rows={[...people]}
                  getRowKey={(row) => row.contact}
                  emptyMessage="Listede kimse yok."
                  columns={[
                    {
                      key: "name",
                      readOnly: "page",
                      label: "Ad",
                      isAlwaysVisible: true,
                      render: (row) => (
                        <Reference
                          text={row.name}
                          onOpen={open("person", row.contact)}
                        />
                      ),
                    },
                    {
                      key: "mark",
                      label: "Durum",
                      isAlwaysVisible: true,
                      render: (row) => (
                        <ChipGroup<AttendanceMark>
                          label={`${row.name}: durum`}
                          size="sm"
                          options={MARKS}
                          value={isMark(row.status) ? row.status : null}
                          onChange={(status) => mark(row.contact, status)}
                          isReadOnly={isCancelled}
                        />
                      ),
                    },
                    {
                      key: "remaining",
                      readOnly: "computed",
                      label: "Kalan hak",
                      isNumeric: true,
                      render: (row) => row.remaining ?? "–",
                    },
                    {
                      key: "owed",
                      readOnly: "computed",
                      label: "Borcu",
                      isMoney: true,
                      render: (row) =>
                        row.owed > 0 ? formatMoney(row.owed) : "–",
                    },
                    {
                      key: "flags",
                      readOnly: "computed",
                      label: "Not",
                      render: (row) => <Flags person={row} />,
                    },
                  ]}
                />
              </TableCard>
            ),
          },
        ]}
      />
      {dialog === "cancel" ? (
        <ReasonDialog
          title={`${term("lesson")} iptal edilsin mi?`}
          description="Kimsenin hakkı düşmez. Haber verilecekleri iptalden sonra görürsünüz."
          submitLabel={`${capital(lower("lesson.acc"))} iptal et`}
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            const { people: told } = await call<{
              people: readonly unknown[];
            }>("schedule.session.cancel", { session: id, reason });
            load.reload();
            await said(
              `${term("lesson")} iptal edildi; ${String(told.length)} kişiye haber verin.`,
              load.reload
            );
          }}
        />
      ) : dialog === "add" ? (
        <AddDialog
          onClose={() => setDialog(null)}
          onAdd={async (contact) => {
            const { status } = await call<{ status: string }>("schedule.book", {
              session: id,
              contact: contact.id,
            });
            load.reload();
            await said(
              status === "waiting"
                ? `${term("lesson")} dolu; ${contact.name} sıraya yazıldı.`
                : `${contact.name} listeye yazıldı.`,
              load.reload
            );
          }}
        />
      ) : (
        dialog !== null && (
          <SessionDialog
            lesson={dialog.lesson}
            onClose={() => setDialog(null)}
            onSaved={load.reload}
          />
        )
      )}
    </>
  );
};

export { LessonPage };

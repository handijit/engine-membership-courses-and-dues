import { ProgramRefusalError } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  RecordPage,
  Reference,
  TableCard,
  useReadOnly,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { ATTENDANCE_MARKS } from "@handijitcom/engine-membership-courses-and-dues";
import type { AttendanceMark } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Checkbox,
  ChipGroup,
  ConfirmDialog,
  DataTable,
  formatMoney,
  FormGrid,
  FormGridItem,
  StatusBadge,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton } from "../buttons";
import { SessionDialog } from "../dialogs/lesson";
import { ReasonDialog } from "../dialogs/reason";
import {
  attempt,
  capital,
  RecordChoice,
  toast,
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
    readonly series: string | null;
    readonly startsAt: string;
    readonly duration: number;
    readonly status: string;
    readonly closedAt: string | null;
    readonly phase: LessonPhase;
  };
  readonly people: readonly Person[];
  readonly inLine: readonly {
    readonly contact: string;
    readonly name: string;
  }[];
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
  /** In a full lesson one is asked first (`ask`), then seated all the same or put in line. */
  readonly onAdd: (
    person: Named,
    whenFull: "ask" | "seat" | "line"
  ) => Promise<void>;
  readonly onClose: () => void;
}): ReactElement => {
  const { term } = useEngine();
  const [person, setPerson] = useState<Named | null>(null);
  const [isFull, setFull] = useState(false);
  const [isInLine, setInLine] = useState(false);
  const save = useSave(["contact"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Kişi ekle"
      submitLabel={isFull && !isInLine ? "Yine de ekle" : "Ekle"}
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          async () => {
            try {
              await onAdd(
                person as Named,
                !isFull ? "ask" : isInLine ? "line" : "seat"
              );
            } catch (cause) {
              if (
                cause instanceof ProgramRefusalError &&
                cause.code === "CONFLICT"
              )
                setFull(true);
              throw cause;
            }
          },
          { contact: person === null && "Kişiyi seçin." }
        );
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
            onChange={(next) => {
              setPerson(next);
              setFull(false);
            }}
            filters={{ status: ["active"] }}
            error={save.fieldError("contact")}
            isRequired
          />
        </FormGridItem>
        {isFull && (
          <FormGridItem span={12}>
            <Checkbox
              label="Listeye değil, sıraya yaz"
              checked={isInLine}
              onChange={(event) => setInLine(event.target.checked)}
            />
          </FormGridItem>
        )}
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
    | "cancel"
    | "following"
    | "add"
    | { readonly lesson: BoardLesson }
    | { readonly clash: string }
    | null
  >(null);
  const load = useLoad(async () => {
    const list = await call<LessonList>("attendance.list", { session: id });
    setShown(list);
    return list;
  }, [id]);
  const data = shown ?? load.data;
  const lesson = data?.lesson ?? null;
  const people = data?.people ?? [];
  const inLine = data?.inLine ?? [];
  const isClosed = lesson !== null && lesson.closedAt !== null;
  const isCancelled = lesson?.status === "cancelled";
  // Without a valid license nothing is written: the marks are greyed, as every button that writes is.
  const isLocked = useReadOnly() !== null;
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
  const reopen = async (): Promise<void> => {
    setShown(await call<LessonList>("attendance.reopen", { session: id }));
  };
  const takeBack = async (isSure: boolean): Promise<void> => {
    await call("schedule.session.reopen", { session: id, isSure });
    setDialog(null);
    load.reload();
    await said(`${term("lesson")} yeniden takvimde.`, load.reload);
  };
  const seat = (contact: string, name: string): Promise<void> =>
    attempt(async () => {
      await call("schedule.book", { session: id, contact, whenFull: "seat" });
      load.reload();
      await said(`${name} listeye yazıldı.`, load.reload);
    });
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
        {...(isCancelled
          ? {
              nextStep: {
                label: "İptali geri al",
                isWrite: true,
                onClick: () =>
                  attempt(async () => {
                    try {
                      await takeBack(false);
                    } catch (cause) {
                      if (
                        !(cause instanceof ProgramRefusalError) ||
                        cause.code !== "CONFLICT"
                      )
                        throw cause;
                      setDialog({ clash: cause.message });
                    }
                  }),
              },
            }
          : lesson === null || isClosed || lesson.phase === "ahead"
            ? {}
            : {
                nextStep: {
                  label: "Yoklamayı kapat",
                  isWrite: true,
                  onClick: () =>
                    attempt(async () => {
                      const { came, ...list } = await call<
                        LessonList & { readonly came: number }
                      >("attendance.close", { session: id });
                      setShown(list);
                      await said(
                        came === 0
                          ? "Yoklama kapandı."
                          : `Yoklama kapandı; ${String(came)} kişi geldi yazıldı.`,
                        load.reload,
                        reopen
                      );
                    }),
                },
              })}
        actions={
          lesson === null
            ? []
            : [
                ...(isClosed
                  ? [
                      {
                        id: "reopen",
                        label: "Yoklamayı yeniden aç",
                        isWrite: true,
                        onSelect: () =>
                          attempt(async () => {
                            await reopen();
                            toast.success(
                              "Yoklama açıldı. Kapanırken geldi yazılanlar yeniden boş."
                            );
                          }),
                      },
                    ]
                  : []),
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
                          attempt(async () => {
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
                          print({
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
                      ...(lesson.series === null
                        ? []
                        : [
                            {
                              id: "remove-following",
                              label: "Bunu ve sonraki hepsini kaldır",
                              isDanger: true,
                              isWrite: true,
                              onSelect: () => setDialog("following"),
                            },
                          ]),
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
              <>
                <TableCard
                  {...(isClosed || isCancelled || waiting === 0
                    ? {}
                    : {
                        toolbar: (
                          <p className="hd-membership-note hd-membership-note--above">
                            Yalnız gelmeyenleri işaretleyin; yoklama kapanınca
                            ötekiler geldi yazılır.
                          </p>
                        ),
                      })}
                >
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
                            isDisabled={isLocked}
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
                {inLine.length > 0 && (
                  <TableCard title="Sırada bekleyenler">
                    <DataTable<{
                      readonly contact: string;
                      readonly name: string;
                    }>
                      label="Sırada bekleyenler"
                      rows={[...inLine]}
                      getRowKey={(row) => row.contact}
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
                          key: "act",
                          srLabel: "İşlemler",
                          align: "end",
                          render: (row) =>
                            isClosed || isCancelled ? null : (
                              <RowButton
                                label="Listeye al"
                                onClick={() => seat(row.contact, row.name)}
                              />
                            ),
                        },
                      ]}
                    />
                  </TableCard>
                )}
              </>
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
      ) : dialog !== null && typeof dialog === "object" && "clash" in dialog ? (
        <ConfirmDialog
          isOpen
          title="Bu saat dolu. Yine de geri alınsın mı?"
          description={dialog.clash}
          confirmLabel="Yine de geri al"
          onClose={() => setDialog(null)}
          onConfirm={() => attempt(() => takeBack(true))}
        />
      ) : dialog === "following" ? (
        <ConfirmDialog
          isOpen
          title="Seri buradan sonra kaldırılsın mı?"
          description={`Aynı seriden bu ve sonraki ${lower("lesson.plural")} takvimden kalkar. Yoklaması alınmış ya da yer ayrılmış olanlar kalır.`}
          confirmLabel="Kaldır"
          onClose={() => setDialog(null)}
          onConfirm={() =>
            attempt(async () => {
              const { count, kept } = await call<{
                count: number;
                kept: number;
              }>("schedule.following.remove", { session: id });
              setDialog(null);
              navigation.replace({ view: "schedule" });
              await said(
                `${String(count)} ${lower("lesson")} kaldırıldı${kept === 0 ? "" : `, ${String(kept)} tanesi kaldı`}.`,
                load.reload
              );
            })
          }
        />
      ) : dialog === "add" ? (
        <AddDialog
          onClose={() => setDialog(null)}
          onAdd={async (contact, whenFull) => {
            const { status } = await call<{ status: string }>("schedule.book", {
              session: id,
              contact: contact.id,
              whenFull,
            });
            load.reload();
            await said(
              status === "waiting"
                ? `${contact.name} sıraya yazıldı.`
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

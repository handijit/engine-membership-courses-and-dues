import { formatDay } from "@handijitcom/app-kit";
import { instantToZonedTime } from "@handijitcom/date";
import {
  MessageButton,
  MessageDialog,
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  Reference,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { MESSAGE_TEXTS } from "@handijitcom/engine-membership-courses-and-dues";
import type { Seat } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Alert,
  ConfirmDialog,
  DataTable,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useCardCells } from "../cells";
import { RowButton, RowButtons } from "../buttons";
import {
  BoardMemberDialog,
  followText,
  quorumText,
  ResolutionDialog,
} from "../dialogs/board";
import type { Decision, Quorum } from "../dialogs/board";
import { ReasonDialog } from "../dialogs/reason";
import { Facts } from "../facts";
import {
  attempt,
  textOf,
  toast,
  today,
  useEngine,
  useOpen,
  useOption,
  useSaid,
  useScreenNavigation,
} from "../kit";
import type { Page, Row } from "../kit";

/** A line of the roll (`board.roll`). */
type Attendee = Seat & {
  readonly key: string;
  readonly name: string;
  readonly unitCode: string | null;
  readonly owes: boolean;
  readonly calledAt: string | null;
  readonly recipient: {
    readonly name: string;
    readonly phone: string | null;
  } | null;
};
type Roll = {
  readonly rows: readonly Attendee[];
  readonly quorum: Quorum;
  readonly callBy: string | null;
  readonly second: string | null;
};
type Act =
  | {
      readonly kind:
        "edit" | "member" | "resolution" | "remove" | "cancel" | "called";
    }
  | { readonly kind: "write"; readonly attendee: Attendee }
  | { readonly kind: "withdraw"; readonly decision: Decision };

const TONES = {
  planned: "info",
  held: "success",
  no_quorum: "warning",
  cancelled: "neutral",
} as const;

/** A meeting: what it is over and what it decided, who came, who was called. */
const MeetingPage = ({
  id,
  tab = "resolutions",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, print, profile, term } = useEngine();
  const navigation = useScreenNavigation();
  const back = (): void => navigation.navigate({ view: "meetings" });
  const open = useOpen();
  const optionOf = useOption();
  const said = useSaid();
  const [act, setAct] = useState<Act | null>(null);
  const close = (): void => setAct(null);
  const load = useLoad(
    async () => ({
      row: await call<Row>("board.meeting:get", id),
      roll: await call<Roll>("board.roll", { meeting: id }),
      decisions: (
        await call<Page<Decision>>("board.resolutions", { meeting: id })
      ).rows,
    }),
    [id]
  );
  const unitCell = useCardCells("unit", load.reload);
  const { row = null, roll = null, decisions = [] } = load.data ?? {};
  const rows = roll?.rows ?? [];
  const status = row?.["status"] as keyof typeof TONES | undefined;
  const isPlanned = status === "planned";
  const isBoard = row?.["body"] === "board";
  const isShare = row?.["quorum_basis"] === "share";
  const uncalled = rows.filter(
    ({ calledAt, contact }) => contact !== null && calledAt === null
  );
  const title =
    row === null
      ? ""
      : isBoard
        ? "Yönetim kurulu toplantısı"
        : `${optionOf("meeting", "kind", row["kind"]) as string} genel kurul`;
  const changed = (text: string): void => {
    load.reload();
    void said(text, load.reload);
  };
  const printed = (output: string): Promise<void> =>
    print({ output, record: id, layout: "A4" });
  const called = (contacts: readonly string[], text: string): Promise<void> =>
    attempt(async () => {
      await call("board.called", { meeting: id, contacts });
      changed(text);
    });
  const small = (
    label: string,
    onClick: () => void,
    isNew = false
  ): ReactElement => (
    <WriteButton
      isNew={isNew}
      type="button"
      variant={UIVariant.SECONDARY}
      size={UISize.SMALL}
      onClick={onClick}
    >
      {label}
    </WriteButton>
  );
  const paper = (label: string, output: string): ReactElement => (
    <WriteButton
      isWrite={false}
      type="button"
      variant={UIVariant.SECONDARY}
      size={UISize.SMALL}
      onClick={() => printed(output)}
    >
      {label}
    </WriteButton>
  );
  const seatColumns = [
    ...(isShare
      ? [
          {
            key: "unit",
            readOnly: "computed" as const,
            label: term("apartment"),
            render: ({ unitCode }: Attendee) => unitCode,
          },
        ]
      : []),
    {
      key: "name",
      readOnly: "computed" as const,
      label: isShare ? "Malik" : "Üye",
      isAlwaysVisible: true,
      render: ({ contact, name }: Attendee) =>
        contact === null ? (
          <StatusBadge tone="warning">{name}</StatusBadge>
        ) : (
          <Reference
            text={name}
            onOpen={open("person", contact) as () => void}
          />
        ),
    },
  ];
  const nextStep =
    status === "planned" && (row?.["date"] as string) > today()
      ? { label: "Çağrıyı yazdır", onClick: () => printed("meeting-call") }
      : status === "planned"
        ? {
            label: "Hazirunu al",
            isWrite: true,
            onClick: () => navigation.navigate({ view: "attendance-roll", id }),
          }
        : status === "held"
          ? {
              label: "Karar ekle",
              isNew: true,
              isWrite: true,
              onClick: () => setAct({ kind: "resolution" }),
            }
          : typeof roll?.second === "string"
            ? {
                label: "İkinci toplantıya git",
                onClick: () =>
                  navigation.navigate({
                    view: "meeting",
                    id: roll.second as string,
                  }),
              }
            : undefined;
  return (
    <>
      <RecordPage
        title={title}
        {...(row === null || status === undefined
          ? {}
          : {
              meta: [
                `${formatDay(row["date"] as string)} ${row["time"] as string}`,
                textOf(row, "place"),
                ...(row["round"] === 2 ? ["ikinci toplantı"] : []),
              ].join(" · "),
              status: {
                label: optionOf("meeting", "status", status),
                tone: TONES[status],
              },
            })}
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
        {...(nextStep === undefined ? {} : { nextStep })}
        actions={[
          ...(isPlanned
            ? [
                {
                  id: "edit",
                  label: "Düzenle",
                  isWrite: true,
                  onSelect: () => setAct({ kind: "edit" }),
                },
                {
                  id: "cancel",
                  label: "Toplantıyı iptal et",
                  isWrite: true,
                  onSelect: () => setAct({ kind: "cancel" }),
                },
              ]
            : []),
          ...(status === "held" || status === "no_quorum"
            ? [
                {
                  id: "minutes",
                  label: "Tutanağı yazdır",
                  onSelect: () => printed("minutes"),
                },
                ...(decisions.length > 0
                  ? []
                  : [
                      {
                        id: "reopen",
                        label: "Hazirunu yeniden aç",
                        isWrite: true,
                        onSelect: () =>
                          attempt(async () => {
                            await call("board.reopen", { meeting: id });
                            changed("Hazirun yeniden açıldı.");
                          }),
                      },
                    ]),
              ]
            : [
                {
                  id: "remove",
                  label: "Sil",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => setAct({ kind: "remove" as const }),
                },
              ]),
        ]}
        testId="meeting"
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "meeting", id, tab: next })
        }
        back={{ label: term("meetings"), onClick: back }}
        tabs={[
          {
            id: "resolutions",
            label: "Gündem ve kararlar",
            count: decisions.length,
            frame: "cards",
            content: (
              <>
                <ContentCard title="Gündem">
                  <ol>
                    {(
                      (row?.["agenda"] ?? []) as readonly { item: string }[]
                    ).map(({ item }, index) => (
                      <li key={`${String(index)} ${item}`}>{item}</li>
                    ))}
                  </ol>
                </ContentCard>
                <TableCard title="Kararlar">
                  <DataTable<Decision>
                    label="Kararlar"
                    rows={[...decisions]}
                    getRowKey={(decision) => decision.id}
                    emptyMessage={
                      isPlanned
                        ? "Kararlar, hazirun alınınca yazılır."
                        : "Karar yazılmamış."
                    }
                    columns={[
                      {
                        key: "no",
                        readOnly: "final" as const,
                        label: "No",
                        render: ({ no }) => no,
                      },
                      {
                        key: "text",
                        readOnly: "final" as const,
                        label: "Karar",
                        isAlwaysVisible: true,
                        render: (decision) =>
                          decision.cancelReason === null
                            ? decision.text
                            : `${decision.text} (iptal: ${decision.cancelReason})`,
                      },
                      {
                        key: "votes",
                        readOnly: "final" as const,
                        label: "Kabul, ret, çekimser",
                        render: (decision) =>
                          [
                            decision.votesFor,
                            decision.votesAgainst,
                            decision.votesAbstain,
                          ].join(", "),
                      },
                      {
                        key: "follow",
                        readOnly: "page" as const,
                        label: "Takip",
                        render: (decision) => {
                          const { label, tone } = followText(decision);
                          return tone === null ? (
                            label
                          ) : (
                            <StatusBadge tone={tone}>{label}</StatusBadge>
                          );
                        },
                      },
                      {
                        key: "act",
                        srLabel: "İşlemler",
                        align: "end",
                        render: (decision) =>
                          decision.cancelledAt !== null ? null : (
                            <RowButtons>
                              {decision.followUp !== null && (
                                <RowButton
                                  label={
                                    decision.followUp === "open"
                                      ? "Yapıldı"
                                      : "Yeniden takibe al"
                                  }
                                  onClick={() =>
                                    attempt(async () => {
                                      await call("board.resolution.follow", {
                                        resolution: decision.id,
                                        isDone: decision.followUp === "open",
                                      });
                                      load.reload();
                                    })
                                  }
                                />
                              )}
                              <RowButton
                                label="İptal et"
                                onClick={() =>
                                  setAct({ kind: "withdraw", decision })
                                }
                              />
                            </RowButtons>
                          ),
                      },
                    ]}
                  />
                </TableCard>
              </>
            ),
          },
          {
            id: "roll",
            label: isBoard ? "Kurul üyeleri" : "Hazirun",
            count: rows.length,
            frame: "cards",
            content: (
              <TableCard
                title={
                  roll === null
                    ? ""
                    : isPlanned
                      ? `${String(roll.quorum.votes)} ${isShare ? "oy" : "kişi"}, en az ${String(roll.quorum.needed)} gerekli`
                      : quorumText(roll.quorum, row?.["quorum_basis"] as string)
                }
                toolbar={
                  <>
                    {isPlanned &&
                      isBoard &&
                      small("Üye ekle", () => setAct({ kind: "member" }), true)}
                    {isShare && paper("Vekâletname yazdır", "proxy-form")}
                    {rows.length > 0 &&
                      paper("Hazirun cetveli yazdır", "attendance-roll")}
                  </>
                }
              >
                {isPlanned && (roll?.quorum.shareless ?? 0) > 0 && (
                  <Alert tone="warning">
                    {`${String(roll?.quorum.shareless)} ${term("apartment").toLocaleLowerCase("tr")} için arsa payı yazılmamış; çoğunluk hesaplanamaz.`}
                  </Alert>
                )}
                <DataTable<Attendee>
                  label="Hazirun"
                  rows={[...rows]}
                  getRowKey={({ key }) => key}
                  emptyMessage={
                    isBoard
                      ? "Kurul üyelerini ekleyin; sonraki toplantı bu listeyle açılır."
                      : isShare
                        ? "Kayıtlı daire yok."
                        : "Üye olarak işaretli kişi yok."
                  }
                  columns={[
                    ...seatColumns,
                    ...(isShare
                      ? [
                          {
                            key: "share",
                            label: "Arsa payı",
                            ...unitCell<Attendee>("land_share", {
                              of: ({ unit }) => unit,
                              value: ({ landShare }) => landShare,
                            }),
                            isNumeric: true,
                            render: ({ landShare }: Attendee) =>
                              landShare ?? "Yazılmamış",
                          },
                        ]
                      : []),
                    ...(isPlanned
                      ? []
                      : [
                          {
                            key: "present",
                            readOnly: "computed" as const,
                            label: "Katılım",
                            render: ({ eligible, present, proxy }: Attendee) =>
                              !eligible
                                ? "Katılma hakkı yok"
                                : !present
                                  ? "Gelmedi"
                                  : proxy === null
                                    ? "Geldi"
                                    : `Vekili: ${proxy}`,
                          },
                        ]),
                    ...(isPlanned && isBoard
                      ? [
                          {
                            key: "act",
                            srLabel: "İşlemler",
                            align: "end" as const,
                            render: ({ contact, name }: Attendee) => (
                              <RowButton
                                label="Çıkar"
                                onClick={() =>
                                  attempt(async () => {
                                    await call("board.member.remove", {
                                      meeting: id,
                                      contact,
                                    });
                                    changed(
                                      `${name} kurul listesinden çıkarıldı.`
                                    );
                                  })
                                }
                              />
                            ),
                          },
                        ]
                      : []),
                  ]}
                />
              </TableCard>
            ),
          },
          {
            id: "call",
            label: "Çağrı",
            frame: "cards",
            content: (
              <>
                {row !== null && (
                  <Facts
                    title="Toplantı"
                    record="meeting"
                    row={row}
                    fields={[
                      "body",
                      ...(isBoard ? [] : ["kind"]),
                      "date",
                      "time",
                      "place",
                      ...(row["second_on"] === null ? [] : ["second_on"]),
                      ...(row["qualified"] === true ? ["qualified"] : []),
                    ]}
                  />
                )}
                <TableCard
                  title={
                    uncalled.length === 0
                      ? "Çağrılanlar"
                      : `${String(uncalled.length)} kişi ${isPlanned ? "henüz " : ""}çağrılmadı`
                  }
                  toolbar={
                    <>
                      {isPlanned &&
                        uncalled.length > 0 &&
                        small("Hepsini çağrıldı say", () =>
                          setAct({ kind: "called" })
                        )}
                      {(status !== "planned" ||
                        (row?.["date"] as string) <= today()) &&
                        paper("Çağrıyı yazdır", "meeting-call")}
                    </>
                  }
                >
                  {isPlanned &&
                    typeof roll?.callBy === "string" &&
                    uncalled.length > 0 && (
                      <Alert tone={roll.callBy < today() ? "warning" : "info"}>
                        {roll.callBy < today()
                          ? `Çağrı en az 15 gün önce yapılmalıydı (${formatDay(roll.callBy)}). Toplantı gününü ileri alın.`
                          : `Çağrı en geç ${formatDay(roll.callBy)} günü yapılmalı.`}
                      </Alert>
                    )}
                  <DataTable<Attendee>
                    label="Çağrı"
                    rows={rows.filter(({ contact }) => contact !== null)}
                    getRowKey={({ key }) => key}
                    emptyMessage="Çağrılacak kimse yok."
                    columns={[
                      ...seatColumns,
                      {
                        key: "called",
                        readOnly: "computed" as const,
                        label: "Çağrı",
                        render: ({ calledAt }) =>
                          calledAt === null
                            ? "Çağrılmadı"
                            : formatDay(
                                instantToZonedTime(Date.parse(calledAt)).date
                              ),
                      },
                      {
                        key: "act",
                        srLabel: "İşlemler",
                        align: "end",
                        render: (attendee) =>
                          isPlanned ? (
                            <MessageButton
                              onClick={() =>
                                setAct({ kind: "write", attendee })
                              }
                            />
                          ) : null,
                      },
                    ]}
                  />
                </TableCard>
              </>
            ),
          },
        ]}
      />
      {act?.kind === "edit" && row !== null && (
        <ProgramRecordDialog
          record="meeting"
          row={row}
          fields={[
            ...(isBoard ? [] : ["kind"]),
            "date",
            "time",
            "place",
            ...(isBoard || row["round"] === 2 ? [] : ["second_on"]),
            ...(isBoard || isShare ? [] : ["qualified"]),
            "agenda",
          ]}
          title={title}
          onClose={close}
          onSaved={load.reload}
        />
      )}
      {act?.kind === "member" && (
        <BoardMemberDialog meeting={id} onClose={close} onSaved={changed} />
      )}
      {act?.kind === "resolution" && roll !== null && (
        <ResolutionDialog
          meeting={id}
          present={roll.quorum.present}
          onClose={close}
          onSaved={() => {
            load.reload();
            toast.success("Karar deftere yazıldı.");
          }}
        />
      )}
      {act?.kind === "withdraw" && (
        <ReasonDialog
          title={`${act.decision.no} sayılı kararı iptal et`}
          description="Karar defterde iptal yazısıyla kalır; numarası yeniden verilmez."
          submitLabel="Kararı iptal et"
          onClose={close}
          onSubmit={async (reason) => {
            await call("board.resolution.cancel", {
              resolution: act.decision.id,
              reason,
            });
            toast.success("Karar iptal edildi.");
            load.reload();
          }}
        />
      )}
      {act?.kind === "called" && (
        <ConfirmDialog
          isOpen
          title="Hepsi çağrıldı mı?"
          description={`Çağrıyı imzayla ya da başka yolla ulaştırdığınız ${String(uncalled.length)} kişi bugün çağrıldı olarak işaretlenir.`}
          confirmLabel="Çağrıldı say"
          onClose={close}
          onConfirm={() => {
            close();
            return called(
              uncalled.map(({ contact }) => contact as string),
              `${String(uncalled.length)} kişi çağrıldı olarak işaretlendi.`
            );
          }}
        />
      )}
      {act?.kind === "write" && row !== null && (
        <MessageDialog
          texts={MESSAGE_TEXTS}
          commonMarks={{ recipient: profile.personMark }}
          recipient={act.attendee.recipient as never}
          asks={[
            {
              kind: "invitation",
              values: {
                konu: isBoard ? "yönetim kurulu toplantısı" : "genel kurul",
                tarih: formatDay(row["date"] as string),
                saat: row["time"] as string,
                yer: row["place"] as string,
              },
            },
          ]}
          onOpened={() =>
            void called(
              [act.attendee.contact as string],
              `${act.attendee.name} çağrıldı.`
            )
          }
          onCopied={() =>
            void called(
              [act.attendee.contact as string],
              `${act.attendee.name} çağrıldı.`
            )
          }
          onClose={close}
        />
      )}
      {act?.kind === "cancel" && (
        <ConfirmDialog
          isOpen
          title="Toplantı iptal edilsin mi?"
          description="Toplantı Yapılan sekmesinde İptal olarak kalır."
          confirmLabel="Toplantıyı iptal et"
          cancelLabel="Vazgeç"
          variant="destructive"
          onClose={close}
          onConfirm={() =>
            attempt(async () => {
              await call("board.cancel", { meeting: id });
              close();
              changed("Toplantı iptal edildi.");
            })
          }
        />
      )}
      {act?.kind === "remove" && row !== null && (
        <ConfirmDialog
          isOpen
          title="Toplantı silinsin mi?"
          description="Toplantı, gündemi ve çağrı işaretleriyle silinir."
          confirmLabel="Sil"
          variant="destructive"
          onClose={close}
          onConfirm={() =>
            attempt(async () => {
              await call("board.meeting:remove", { id, version: row.version });
              navigation.replace({ view: "meetings" });
            })
          }
        />
      )}
    </>
  );
};

export type { Attendee, Roll };
export { MeetingPage };

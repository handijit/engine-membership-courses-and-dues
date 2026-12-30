import { formatDay } from "@handijitcom/app-kit";
import {
  MessageButton,
  MessageDialog,
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  RecordPage,
  Reference,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  ANSWERS,
  MESSAGE_TEXTS,
  SQUAD_ROLES,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  Answer,
  SquadRole,
} from "@handijitcom/engine-membership-courses-and-dues";
import {
  ConfirmDialog,
  DataTable,
  formatMoney,
  formatPhone,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { checkCell, selectCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import { ONE_LINE } from "../columns";
import { useCardCells } from "../cells";
import { RowButton, RowButtons } from "../buttons";
import {
  CostDialog,
  Missing,
  PlayerDialog,
  SquadDialog,
} from "../dialogs/match";
import type { Candidate } from "../dialogs/match";
import { ReasonDialog } from "../dialogs/reason";
import { Facts } from "../facts";
import {
  attempt,
  capital,
  formFields,
  numberOf,
  saveCell,
  textOf,
  toast,
  useEngine,
  useOpen,
  useOption,
  useSaid,
  useScreenNavigation,
} from "../kit";
import type { Row } from "../kit";

type Player = Candidate & {
  readonly role: SquadRole;
  readonly travels: boolean;
  readonly invitedAt: string | null;
  readonly answer: Answer | null;
  readonly recipient: {
    readonly contact: string;
    readonly name: string;
    readonly phone: string | null;
  };
};
type Cost = {
  readonly id: string;
  readonly item: string;
  readonly amount: number;
  readonly movement: string;
  readonly date: string;
  readonly account: string;
};
type Act =
  | { readonly kind: "edit" | "squad" | "player" | "cost" | "remove" }
  | { readonly kind: "write"; readonly player: Player }
  | { readonly kind: "back"; readonly cost: Cost };

const NO_ANSWER = "none";
const roleText = ({ role }: Player): string | undefined =>
  SQUAD_ROLES.find(({ value }) => value === role)?.label;
const answersOf = ({ invitedAt }: Player) => [
  {
    value: NO_ANSWER,
    label: invitedAt === null ? "Davet edilmedi" : "Yanıt bekleniyor",
  },
  ...ANSWERS.map((answer) => ({ ...answer })),
];
const FACTS = [
  "opponent",
  "group",
  "date",
  "time",
  "venue",
  "away",
  "budget",
  "result",
] as const;

/** A match: its squad and who said they come, the travelling party, what it cost. */
const MatchPage = ({
  id,
  tab = "squad",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, print, profile, recordOf, term } = useEngine();
  const navigation = useScreenNavigation();
  const back = (): void => navigation.navigate({ view: "matches" });
  const open = useOpen();
  const optionOf = useOption();
  const said = useSaid();
  const [act, setAct] = useState<Act | null>(null);
  const close = (): void => setAct(null);
  const load = useLoad(
    async () => ({
      row: await call<Row>("match.match:get", id),
      squad: await call<readonly Player[]>("match.squad", { match: id }),
      costs: await call<readonly Cost[]>("match.expenses", { match: id }),
    }),
    [id]
  );
  const { row = null, squad = [], costs = [] } = load.data ?? {};
  const name = row === null ? "" : (textOf(row, "opponent") ?? "");
  const lacking = squad.filter(({ missing }) => missing.length > 0).length;
  const spent = costs.reduce((sum, { amount }) => sum + amount, 0);
  const budget = row === null ? null : numberOf(row, "budget");
  const going = squad.filter(({ travels }) => travels).length;
  const changed = (text: string): void => {
    load.reload();
    void said(text, load.reload);
  };
  const cardCell = useCardCells("contact", load.reload);
  const put = (
    player: Player,
    values: Partial<Pick<Player, "role" | "travels">>
  ): Promise<string | null> =>
    saveCell(async () => {
      await call("match.squad.save", {
        match: id,
        players: [{ contact: player.contact, ...values }],
      });
      load.reload();
    });
  const invited = ({ contact }: Player): Promise<void> =>
    attempt(async () => {
      await call("match.invited", { match: id, contacts: [contact] });
      load.reload();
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
  const nameColumn = {
    key: "name",
    readOnly: "page" as const,
    label: term("person"),
    isAlwaysVisible: true,
    render: (player: Player) => (
      <Reference
        text={player.name}
        onOpen={open("person", player.contact) as () => void}
      />
    ),
  };
  return (
    <>
      <RecordPage
        title={name}
        {...(row === null
          ? {}
          : {
              meta: [
                formatDay(row["date"] as string),
                textOf(row, "time"),
                textOf(row, "group_name"),
                textOf(row, "venue"),
              ]
                .filter(Boolean)
                .join(" · "),
              status: {
                label: optionOf("match", "status", row["status"]),
                tone:
                  row["status"] === "planned"
                    ? ("info" as const)
                    : ("neutral" as const),
              },
            })}
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
        nextStep={
          squad.length === 0 && row !== null && textOf(row, "group") !== null
            ? {
                label: "Kadroyu kur",
                isWrite: true,
                onClick: () => setAct({ kind: "squad" }),
              }
            : {
                label: "Kafile listesi yazdır",
                onClick: () =>
                  print({ output: "squad", record: id, layout: "A4" }),
              }
        }
        actions={[
          {
            id: "edit",
            label: "Düzenle",
            isWrite: true,
            onSelect: () => setAct({ kind: "edit" }),
          },
          {
            id: "remove",
            label: "Sil",
            isWrite: true,
            isDanger: true,
            onSelect: () => setAct({ kind: "remove" }),
          },
        ]}
        testId="match"
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "match", id, tab: next })
        }
        back={{ label: term("match.plural"), onClick: back }}
        tabs={[
          {
            id: "squad",
            label: "Kadro ve davet",
            count: squad.length,
            frame: "cards",
            content: (
              <TableCard
                title={
                  lacking === 0
                    ? "Kadro"
                    : `Kadro · ${String(lacking)} kişinin belgesi eksik`
                }
                toolbar={
                  <>
                    {row !== null &&
                      textOf(row, "group") !== null &&
                      squad.length > 0 &&
                      small(`${capital(term("group.abl"))} ekle`, () =>
                        setAct({ kind: "squad" })
                      )}
                    {small(
                      "Başka birini ekle",
                      () => setAct({ kind: "player" }),
                      true
                    )}
                  </>
                }
              >
                <DataTable<Player>
                  label="Kadro"
                  rows={[...squad]}
                  getRowKey={({ contact }) => contact}
                  emptyMessage="Kadroda kimse yok."
                  columns={[
                    nameColumn,
                    {
                      key: "role",
                      label: "Görevi",
                      edit: selectCell<Player, SquadRole>({
                        options: SQUAD_ROLES.map((role) => ({ ...role })),
                        value: ({ role }) => role,
                        onSave: (player, role) =>
                          role === null ? null : put(player, { role }),
                      }),
                      render: roleText,
                    },
                    {
                      key: "missing",
                      readOnly: "computed" as const,
                      label: "Belgeleri",
                      render: ({ missing }) => <Missing missing={missing} />,
                    },
                    {
                      key: "answer",
                      label: "Yanıtı",
                      edit: selectCell<Player, string>({
                        options: answersOf,
                        value: ({ answer }) => answer ?? NO_ANSWER,
                        onSave: ({ contact }, answer) =>
                          saveCell(async () => {
                            await call("match.answer", {
                              match: id,
                              contact,
                              answer: answer === NO_ANSWER ? null : answer,
                            });
                            load.reload();
                          }),
                      }),
                      render: (player) =>
                        answersOf(player).find(
                          ({ value }) => value === (player.answer ?? NO_ANSWER)
                        )?.label,
                    },
                    {
                      key: "act",
                      srLabel: "İşlemler",
                      align: "end",
                      render: (player) => (
                        <RowButtons>
                          <MessageButton
                            onClick={() => setAct({ kind: "write", player })}
                          />
                          <RowButton
                            label="Çıkar"
                            onClick={() =>
                              attempt(async () => {
                                await call("match.squad.remove", {
                                  match: id,
                                  contact: player.contact,
                                });
                                changed(`${player.name} kadrodan çıkarıldı.`);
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
            id: "travel",
            label: "Kafile",
            count: going,
            frame: "cards",
            content: (
              <DataTable<Player>
                label="Kafile"
                rows={[...squad]}
                getRowKey={({ contact }) => contact}
                emptyMessage="Önce kadroyu kurun."
                columns={[
                  {
                    key: "travels",
                    label: "Gidiyor",
                    edit: checkCell<Player>({
                      value: ({ travels }) => travels,
                      onSave: (player, travels) => put(player, { travels }),
                    }),
                    render: ({ travels }) => (travels ? "Evet" : "Hayır"),
                  },
                  nameColumn,
                  {
                    key: "role",
                    label: "Görevi",
                    edit: selectCell<Player, SquadRole>({
                      options: SQUAD_ROLES.map((role) => ({ ...role })),
                      value: ({ role }) => role,
                      onSave: (player, role) =>
                        role === null ? null : put(player, { role }),
                    }),
                    render: roleText,
                  },
                  {
                    key: "phone",
                    label: "Telefon",
                    ...cardCell<Player>("phone", {
                      of: ({ recipient }) => recipient.contact,
                      value: ({ recipient }) => recipient.phone,
                    }),
                    className: ONE_LINE,
                    render: ({ recipient: { phone } }) =>
                      phone === null ? "–" : formatPhone(phone),
                  },
                ]}
              />
            ),
          },
          {
            id: "costs",
            label: "Masraflar ve bütçe",
            frame: "cards",
            content: (
              <>
                <TableCard
                  title={
                    budget === null
                      ? `Harcanan ${formatMoney(spent)}`
                      : `Bütçe ${formatMoney(budget)} · harcanan ${formatMoney(spent)} · ${
                          spent > budget
                            ? `${formatMoney(spent - budget)} aşıldı`
                            : `kalan ${formatMoney(budget - spent)}`
                        }`
                  }
                  toolbar={small(
                    "Masraf ekle",
                    () => setAct({ kind: "cost" }),
                    true
                  )}
                >
                  <DataTable<Cost>
                    label="Masraflar"
                    rows={[...costs]}
                    getRowKey={(cost) => cost.id}
                    emptyMessage="Henüz masraf yazılmamış."
                    columns={[
                      {
                        key: "date",
                        readOnly: "final" as const,
                        label: "Tarih",
                        render: ({ date }) => formatDay(date),
                      },
                      {
                        key: "item",
                        readOnly: "final" as const,
                        label: term("cashCategory"),
                        isAlwaysVisible: true,
                        render: ({ item }) => item,
                      },
                      {
                        key: "account",
                        readOnly: "final" as const,
                        label: term("moneyAccount"),
                        render: ({ account }) => account,
                      },
                      {
                        key: "amount",
                        readOnly: "final" as const,
                        label: "Tutar",
                        isMoney: true,
                        render: ({ amount }) => formatMoney(amount),
                      },
                      {
                        key: "act",
                        srLabel: "İşlemler",
                        align: "end",
                        render: (cost) => (
                          <RowButton
                            label="Geri al"
                            onClick={() => setAct({ kind: "back", cost })}
                          />
                        ),
                      },
                    ]}
                  />
                </TableCard>
                {row !== null && (
                  <Facts
                    title={term("match")}
                    record="match"
                    row={row}
                    fields={FACTS}
                    onEdit={() => setAct({ kind: "edit" })}
                  />
                )}
              </>
            ),
          },
        ]}
      />
      {act?.kind === "edit" && row !== null && (
        <ProgramRecordDialog
          record="match"
          row={row}
          fields={formFields(recordOf("match"))}
          title={name}
          onClose={close}
          onSaved={load.reload}
        />
      )}
      {act?.kind === "squad" && (
        <SquadDialog match={id} onClose={close} onSaved={changed} />
      )}
      {act?.kind === "player" && (
        <PlayerDialog match={id} onClose={close} onSaved={changed} />
      )}
      {act?.kind === "cost" && (
        <CostDialog
          match={id}
          onClose={close}
          onSaved={() => {
            load.reload();
            toast.success("Masraf yazıldı; Kasa ve giderler'de de görünür.");
          }}
        />
      )}
      {act?.kind === "back" && (
        <ReasonDialog
          title={`${formatMoney(act.cost.amount)} masrafı geri al`}
          description="Para, çıktığı kasaya ya da bankaya ters kayıtla döner."
          submitLabel="Geri al"
          onClose={close}
          onSubmit={async (reason) => {
            await call("treasury.expense.reverse", {
              expense: act.cost.movement,
              reason,
            });
            toast.success("Masraf geri alındı.");
            load.reload();
          }}
        />
      )}
      {act?.kind === "write" && row !== null && (
        <MessageDialog
          texts={MESSAGE_TEXTS}
          commonMarks={{ recipient: profile.personMark }}
          recipient={act.player.recipient as never}
          asks={[
            {
              kind: "invitation",
              values: {
                konu: `${name} maçı`,
                tarih: formatDay(row["date"] as string),
                saat: row["time"] as string,
                yer: textOf(row, "venue") ?? "bildirilecek",
              },
            },
          ]}
          onOpened={() => void invited(act.player)}
          onCopied={() => void invited(act.player)}
          onClose={close}
        />
      )}
      {act?.kind === "remove" && row !== null && (
        <ConfirmDialog
          isOpen
          title="Maç silinsin mi?"
          description={`${name} maçı ve kadrosu silinir.`}
          confirmLabel="Sil"
          variant="destructive"
          onClose={close}
          onConfirm={() =>
            attempt(async () => {
              await call("match.match:remove", { id, version: row.version });
              navigation.replace({ view: "matches" });
            })
          }
        />
      )}
    </>
  );
};

export { MatchPage };

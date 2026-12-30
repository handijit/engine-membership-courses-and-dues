import { MessageDialog, readAll } from "@handijitcom/app-kit/program-react";
import { Reference, WriteButton } from "@handijitcom/app-kit/react";
import {
  lasting,
  MESSAGE_TEXTS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { StatusBadge, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton, RowButtons } from "../buttons";
import { choice, count, name, text } from "../columns";
import { ArrivalDialog, nowTime, PickupDialog } from "../dialogs/handover";
import {
  attempt,
  toast,
  today,
  useEngine,
  useOpen,
  useSaid,
  useScreenNavigation,
} from "../kit";
import type { Named, Row } from "../kit";
import { ListScreen, listTab, rulesTab } from "../list";
import type { FlowTab } from "../routes";
import { NumberRules } from "../rules";

/** A person's day (`handover.day`). */
type Flow = Named & {
  readonly groups: string;
  readonly expectedAt: string | null;
  readonly arrivedAt: string | null;
  readonly pickedUpAt: string | null;
  readonly takenBy: string | null;
  /** The only one who may take them home. */
  readonly taker: Named | null;
  readonly state: "expected" | "late" | "arrived" | "picked_up" | "absent";
  readonly lateBy: number | null;
};
type Recipient = { readonly name: string; readonly phone: string | null };
type Dialog =
  | {
      readonly kind: "arrive";
      /** One who came already: the hour is corrected. */
      readonly came?: { readonly person: Named; readonly at: string };
    }
  | { readonly kind: "pickup"; readonly person: Named }
  | { readonly kind: "message"; readonly recipient: Recipient };

/** Günün akışı: who is waited for, who came and when, and whom each was handed to. */
const FlowPage = ({
  tab = "expected",
}: {
  readonly tab?: FlowTab;
}): ReactElement => {
  const { call, has, lower, printMerged, profile, term } = useEngine();
  const navigation = useScreenNavigation();
  const open = useOpen();
  const said = useSaid();
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const again = (): void => setRevision((round) => round + 1);
  const close = (): void => setDialog(null);
  /** The day's log has no item of its own where the day is this screen's (a study centre's homework). */
  const hasLog = has("logbook") && !profile.menu.includes("logbook");
  /** Today's boarding sheet of every route, as one print. */
  const printSheets = (): Promise<void> =>
    attempt(async () => {
      const routes = await readAll<Row>(call, "routes.route:list");
      if (routes.length === 0) {
        toast.info(`Henüz ${lower("route")} yok.`);
        return;
      }
      await printMerged(
        routes.map(({ id }) => ({
          output: "boarding-sheet",
          record: id,
          params: { day: today() },
        }))
      );
    });
  const done = (text: string, person: Named): Promise<void> => {
    again();
    return said(text, again, () =>
      call("handover.takeBack", { contact: person.id })
    );
  };
  const takeBack = (person: Named, text: string): Promise<void> =>
    attempt(async () => {
      // The engine says what stayed, when something did.
      const { undone } =
        (await call<{ undone?: string } | undefined>("handover.takeBack", {
          contact: person.id,
        })) ?? {};
      again();
      toast.success(undone ?? `${person.name}: ${text}.`);
    });
  const actionsOf = (row: Flow): ReactElement | null => {
    const { taker } = row;
    if (row.state === "arrived")
      return (
        <RowButtons>
          {taker !== null && (
            <RowButton
              label={`${taker.name} aldı`}
              onClick={() =>
                attempt(async () => {
                  await call("handover.pickup", {
                    contact: row.id,
                    by: taker.id,
                  });
                  await done(`${row.name} teslim edildi.`, row);
                })
              }
            />
          )}
          <RowButton
            label={taker === null ? "Teslim et" : "Başkası aldı"}
            onClick={() => setDialog({ kind: "pickup", person: row })}
          />
          <RowButton
            label="Saati düzelt"
            onClick={() =>
              setDialog({
                kind: "arrive",
                came: { person: row, at: row.arrivedAt as string },
              })
            }
          />
          <RowButton
            label="Geldi'yi geri al"
            onClick={() => takeBack(row, "varış geri alındı")}
          />
        </RowButtons>
      );
    if (row.state === "picked_up")
      return (
        <RowButton
          label="Teslimi geri al"
          onClick={() => takeBack(row, "teslim geri alındı")}
        />
      );
    const arrive = (
      <RowButton
        label="Geldi"
        onClick={() =>
          attempt(async () => {
            await call("handover.arrive", { contact: row.id });
            await done(`${row.name} geldi.`, row);
          })
        }
      />
    );
    if (row.state === "absent")
      return (
        <RowButtons>
          {arrive}
          <RowButton
            label="Gelmedi'yi geri al"
            onClick={() => takeBack(row, "yeniden bekleniyor")}
          />
        </RowButtons>
      );
    return (
      <RowButtons>
        {arrive}
        <RowButton
          label="Gelmedi"
          onClick={() =>
            attempt(async () => {
              await call("handover.absent", { contact: row.id });
              await done(`${row.name} gelmedi.`, row);
            })
          }
        />
        {row.state === "late" && (
          <RowButton
            label="Mesaj yaz"
            onClick={() =>
              attempt(async () => {
                setDialog({
                  kind: "message",
                  recipient: await call<Recipient>("messaging.recipient", {
                    contact: row.id,
                  }),
                });
              })
            }
          />
        )}
      </RowButtons>
    );
  };
  const flow = (
    id: Exclude<FlowTab, "routes" | "rules">,
    label: string,
    empty: string
  ) =>
    listTab<Flow>({
      closed: "log",
      id,
      label,
      empty,
      placeholder: `Ad ya da ${lower("group")}`,
      source: { channel: "handover.day", input: { view: id } },
      add: {
        label: "Varış al",
        isNew: true,
        onClick: () => setDialog({ kind: "arrive" }),
      },
      columns: [
        {
          key: "name",
          label: term("person"),
          isAlwaysVisible: true,
          render: (row) => (
            <Reference text={row.name} onOpen={open("person", row.id)} />
          ),
        },
        {
          key: "groups",
          label: term("group"),
          render: ({ groups }) => groups || "–",
        },
        {
          key: "expectedAt",
          label: "Beklenen",
          render: ({ expectedAt }) => expectedAt ?? "–",
        },
        ...(id === "arrived" || id === "picked_up"
          ? [
              {
                key: "arrivedAt",
                label: "Geldi",
                render: ({ arrivedAt, lateBy }: Flow) =>
                  lateBy === null
                    ? arrivedAt
                    : `${arrivedAt ?? ""} (${lasting(lateBy)} geç)`,
              },
            ]
          : []),
        ...(id === "picked_up"
          ? [
              {
                key: "pickedUpAt",
                label: "Teslim",
                render: ({ pickedUpAt }: Flow) => pickedUpAt,
              },
              {
                key: "takenBy",
                label: "Teslim alan",
                render: ({ takenBy }: Flow) => takenBy,
              },
            ]
          : []),
        ...(id === "expected" || id === "late"
          ? [
              {
                key: "state",
                label: "Durum",
                render: ({ lateBy }: Flow) =>
                  lateBy === null ? (
                    <StatusBadge tone="info">Bekleniyor</StatusBadge>
                  ) : (
                    <StatusBadge tone="danger">
                      {`${lasting(lateBy)} gecikti`}
                    </StatusBadge>
                  ),
              },
            ]
          : []),
        {
          key: "act",
          srLabel: "İşlemler",
          align: "end",
          render: actionsOf,
        },
      ],
    });
  return (
    <>
      <ListScreen
        title={term("flow")}
        activeId={tab}
        routeOf={(id) => ({ view: "flow", tab: id as FlowTab })}
        revision={revision}
        testId="flow"
        actions={
          <>
            {hasLog && (
              <WriteButton
                isWrite={false}
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() => navigation.navigate({ view: "logbook" })}
              >
                {term("logbook")}
              </WriteButton>
            )}
            {has("routes") && (
              <WriteButton
                isWrite={false}
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={printSheets}
              >
                Servis föyünü yazdır
              </WriteButton>
            )}
          </>
        }
        tabs={[
          flow("expected", "Bekleniyor", "Beklenen kimse yok."),
          flow("late", "Geç kaldı", "Geç kalan yok."),
          flow("arrived", "Geldi", "Şu anda burada olan yok."),
          flow("picked_up", "Teslim edildi", "Henüz teslim edilen yok."),
          flow("absent", "Gelmedi", "Gelmeyen yok."),
          ...(has("routes")
            ? [
                listTab({
                  id: "routes",
                  label: term("route.plural"),
                  source: "routes.route",
                  record: "route",
                  empty: "Henüz güzergâh yok.",
                  onOpen: ({ id }) =>
                    navigation.navigate({ view: "route", id }),
                  add: {
                    label: "Yeni güzergâh",
                    onSaved: (id) => navigation.navigate({ view: "route", id }),
                  },
                  columns: [
                    name(),
                    text("vehicle", "Plaka"),
                    choice("driver", "Şoför"),
                    count("stop_count", "Durak"),
                    count("passengers", "Yolcu"),
                  ],
                }),
              ]
            : []),
          rulesTab(
            <NumberRules
              label="Varış"
              testId="flow-rules"
              rules={[
                {
                  key: "handover.late_min",
                  label: "Kaç dakika sonra geç kaldı sayılsın",
                  hint: "Bu süre geçince Bugün'de adı görünür.",
                  min: 1,
                  max: 1440,
                },
              ]}
            />
          ),
        ]}
      />
      {dialog?.kind === "pickup" && (
        <PickupDialog
          person={dialog.person}
          onClose={close}
          onSaved={() =>
            void done(`${dialog.person.name} teslim edildi.`, dialog.person)
          }
        />
      )}
      {dialog?.kind === "arrive" && (
        <ArrivalDialog
          {...dialog.came}
          onClose={close}
          onSaved={(person) =>
            void done(
              dialog.came === undefined
                ? `${person.name} geldi.`
                : "Varış saati düzeltildi.",
              person
            )
          }
        />
      )}
      {dialog?.kind === "message" && (
        <MessageDialog
          texts={MESSAGE_TEXTS}
          commonMarks={{ recipient: profile.personMark }}
          recipient={dialog.recipient as never}
          asks={[{ kind: "late", values: { saat: nowTime() } }]}
          onClose={close}
        />
      )}
    </>
  );
};

export { FlowPage };

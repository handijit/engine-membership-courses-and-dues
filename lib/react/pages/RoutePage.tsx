import { formatDay } from "@handijitcom/app-kit";
import {
  MessageDialog,
  ProgramRecordDialog,
} from "@handijitcom/app-kit/program-react";
import type { Load } from "@handijitcom/app-kit/program-react";
import {
  RecordPage,
  Reference,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  MESSAGE_TEXTS,
  WEEKDAYS,
} from "@handijitcom/engine-membership-courses-and-dues";
import {
  Alert,
  ConfirmDialog,
  DataTable,
  DateField,
  Field,
  formatPhone,
  UIVariant,
} from "@handijitcom/ui";
import {
  checkCell,
  dateCell,
  selectCell,
  textCell,
} from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import { ONE_LINE } from "../columns";
import { useCardCells } from "../cells";
import { RowButton, RowButtons } from "../buttons";
import { ChangeDialog, PassengerDialog } from "../dialogs/route";
import type { Notice, Passenger, RouteStop } from "../dialogs/route";
import { Facts } from "../facts";
import {
  attempt,
  formFields,
  saveCell,
  textOf,
  toast,
  today,
  useEngine,
  useFieldSave,
  useFresh,
  useOpen,
  useSaid,
  useScreenNavigation,
} from "../kit";
import type { Named, Row } from "../kit";

type Rider = {
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
  /** Whose card the phone is on. */
  readonly phoneOf: string;
  readonly boarded: boolean | null;
};
type RunDay = {
  readonly run: "outbound" | "return";
  readonly label: string;
  readonly isEntered: boolean;
  readonly stops: readonly {
    readonly id: string;
    readonly name: string;
    readonly time: string;
    readonly riders: readonly Rider[];
  }[];
  readonly off: readonly (Rider & {
    readonly change: string;
    readonly why: string;
  })[];
};
type Day = {
  readonly closed: string | null;
  readonly runs: readonly RunDay[];
};
type SheetRow = Rider & {
  readonly stop: string;
  readonly time: string;
  /** The change that takes them off the run, and what it says. */
  readonly change: string | null;
  readonly why: string | null;
};
type Dialog =
  | { readonly kind: "edit" | "remove" }
  | { readonly kind: "passenger"; readonly passenger: Passenger | null }
  | {
      readonly kind: "change";
      readonly person: Named;
      readonly run: RunDay["run"];
    }
  | { readonly kind: "tell"; readonly notice: Notice };

const NO_RIDE = "none";
const FACTS = ["vehicle", "driver", "capacity", "note"] as const;
const daysText = (days: readonly number[]): string =>
  days.join() === "1,2,3,4,5"
    ? "Hafta içi"
    : days.length === 7
      ? "Her gün"
      : WEEKDAYS.filter(({ value }) => days.includes(Number(value)))
          .map(({ label }) => label)
          .join(", ");

/** One run of the day: who waits where, ticked as the sheet comes back. */
const RunCard = ({
  route,
  day,
  sheet,
  load,
  onOff,
  onBack,
}: {
  readonly route: string;
  readonly day: string;
  readonly sheet: RunDay;
  /** What the sheet came with. */
  readonly load: Load<unknown>;
  readonly onOff: (person: Named) => void;
  readonly onBack: (change: string) => Promise<void>;
}): ReactElement => {
  const { call, term } = useEngine();
  const open = useOpen();
  const cardCell = useCardCells("contact", load.reload);
  const { isEntered, label, off, run, stops } = sheet;
  const riders = stops.flatMap(({ riders: all }) => all);
  // Before the sheet is entered everyone who waits is taken to have boarded.
  const [marks, setMarks] = useState<ReadonlyMap<string, boolean>>(new Map());
  const ticked = new Set(
    riders
      .filter(({ boarded, contact }) => marks.get(contact) ?? boarded !== false)
      .map(({ contact }) => contact)
  );
  const rows: readonly SheetRow[] = [
    ...stops.flatMap((stop) =>
      stop.riders.map((rider) => ({
        ...rider,
        stop: stop.name,
        time: stop.time,
        change: null,
        why: null,
      }))
    ),
    ...off.map((rider) => ({ ...rider, stop: "", time: "" })),
  ];
  return (
    <TableCard
      title={
        isEntered
          ? `${label} · ${String(ticked.size)} kişi bindi`
          : `${label} · ${String(riders.length)} kişi bekleniyor`
      }
      toolbar={
        riders.length === 0 || day > today() ? null : (
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            reads={[load]}
            onClick={() =>
              attempt(async () => {
                await call("routes.boarding.enter", {
                  route,
                  day,
                  run,
                  boarded: [...ticked],
                });
                toast.success(`${label} föyü kaydedildi.`);
                load.reload();
              })
            }
          >
            Binenleri kaydet
          </WriteButton>
        )
      }
    >
      <DataTable<SheetRow>
        label={`${label} föyü`}
        rows={[...rows]}
        getRowKey={(row) => row.contact}
        emptyMessage="Bu gün binen yok."
        columns={[
          {
            key: "boarded",
            label: "Bindi",
            edit: checkCell<SheetRow>({
              canEdit: ({ change }) => change === null,
              value: ({ contact }) => ticked.has(contact),
              onSave: ({ contact }, isIn) => {
                setMarks((before) => new Map(before).set(contact, isIn));
              },
            }),
            render: () => "–",
          },
          {
            key: "name",
            readOnly: "page",
            label: term("person"),
            isAlwaysVisible: true,
            render: (row) => (
              <Reference text={row.name} onOpen={open("person", row.contact)} />
            ),
          },
          {
            key: "stop",
            readOnly: "computed",
            label: "Durak",
            render: (row) => row.why ?? `${row.time} ${row.stop}`,
          },
          {
            key: "phone",
            label: "Telefon",
            ...cardCell<SheetRow>("phone", {
              of: ({ phoneOf }) => phoneOf,
              value: ({ phone }) => phone,
            }),
            className: ONE_LINE,
            render: ({ phone }) => (phone === null ? "–" : formatPhone(phone)),
          },
          {
            key: "act",
            srLabel: "İşlemler",
            align: "end",
            render: (row) => {
              const { change } = row;
              return change === null ? (
                <RowButton
                  label="Binmeyecek"
                  onClick={() => onOff({ id: row.contact, name: row.name })}
                />
              ) : (
                <RowButton label="Binecek" onClick={() => onBack(change)} />
              );
            },
          },
        ]}
      />
    </TableCard>
  );
};

/** Servis güzergâhı: the day's boarding sheet, who rides from where, the stops. */
const RoutePage = ({
  id,
  tab = "day",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, print, recordOf, term } = useEngine();
  const navigation = useScreenNavigation();
  const open = useOpen();
  const said = useSaid();
  const [day, setDay] = useState(today);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const load = useFresh(async () => {
    const [row, passengers, sheet, stops] = await Promise.all([
      call<Row>("routes.route:get", id),
      call<readonly Passenger[]>("routes.passengers", { route: id }),
      call<Day>("routes.day", { route: id, day }),
      call<readonly RouteStop[]>("routes.stops", { route: id }),
    ]);
    return { row, passengers, sheet, stops };
  }, [id, day]);
  const { passengers = [], row = null, stops = [] } = load.last ?? {};
  // A sheet is ticked and changed for its own day: the last day's is gone at once.
  const sheet = load.data?.sheet ?? null;
  const name = row === null ? term("route") : String(row["name"]);
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    load.reload();
  };
  const back = (): void => navigation.navigate({ view: "flow", tab: "routes" });
  const saveRoute = useFieldSave("routes.route", load.reload);
  const stopCell = (run: "outbound" | "return") =>
    selectCell<Passenger, string>({
      options: [
        { value: NO_RIDE, label: "Binmiyor" },
        ...stops.flatMap((stop) =>
          stop[run] === null ? [] : [{ value: stop.id, label: stop.name }]
        ),
      ],
      value: (each) => each[run] ?? NO_RIDE,
      onSave: (each, chosen) => {
        const rides = {
          outbound: each.outbound,
          return: each.return,
          [run]: chosen === NO_RIDE ? null : chosen,
        };
        if (rides.outbound === null && rides.return === null)
          return "Gidiş ya da dönüş için durak seçin; servisten çıkarmak için Çıkar'a basın.";
        return saveCell(async () => {
          await call("routes.passenger.set", {
            route: id,
            contact: each.contact,
            days: each.days,
            ...rides,
          });
          load.reload();
        });
      },
    });
  const putStop = (
    stop: RouteStop,
    values: Partial<RouteStop>
  ): Promise<string | null> =>
    saveRoute(row as Row, {
      stops: stops.map((each) => ({
        name: each.name,
        outbound: each.outbound,
        return: each.return,
        ...(each.id === stop.id ? values : {}),
      })),
    });
  const hourCell = (run: "outbound" | "return") =>
    dateCell<RouteStop>({
      type: "time",
      value: (stop) => stop[run],
      onSave: (stop, hour) => putStop(stop, { [run]: hour }),
    });
  return (
    <>
      <RecordPage
        title={name}
        {...(row === null
          ? {}
          : {
              meta: [textOf(row, "vehicle"), textOf(row, "driver_name")]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{ label: term("route.plural"), onClick: back }}
        nextStep={
          row !== null && passengers.length === 0
            ? {
                label: "Yolcu ekle",
                isNew: true,
                isWrite: true,
                onClick: () =>
                  setDialog({ kind: "passenger", passenger: null }),
              }
            : {
                label: "Biniş föyünü yazdır",
                onClick: () =>
                  print({
                    output: "boarding-sheet",
                    record: id,
                    params: { day },
                  }),
              }
        }
        actions={[
          ...(passengers.length === 0
            ? []
            : [
                {
                  id: "add",
                  label: "Yolcu ekle",
                  isWrite: true,
                  onSelect: () =>
                    setDialog({ kind: "passenger", passenger: null }),
                },
              ]),
          {
            id: "edit",
            label: "Düzenle",
            isWrite: true,
            onSelect: () => setDialog({ kind: "edit" }),
          },
          {
            id: "remove",
            label: "Güzergâhı sil",
            isDanger: true,
            isWrite: true,
            onSelect: () => setDialog({ kind: "remove" }),
          },
        ]}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "route", id, tab: next })
        }
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId="route"
        tabs={[
          {
            id: "day",
            label: "Biniş",
            frame: "cards",
            content: (
              <>
                <div className="hd-membership-pickers">
                  <Field label="Gün">
                    {(props) => (
                      <DateField
                        {...props}
                        value={day}
                        onChange={(event) => {
                          if (event.target.value !== "")
                            setDay(event.target.value);
                        }}
                      />
                    )}
                  </Field>
                </div>
                {sheet?.closed != null && (
                  <Alert tone="info">{`${formatDay(day)} ${sheet.closed}: servis yok.`}</Alert>
                )}
                {(sheet?.runs ?? []).map((run) => (
                  <RunCard
                    key={`${run.run} ${day}`}
                    route={id}
                    day={day}
                    sheet={run}
                    load={load}
                    onOff={(person) =>
                      setDialog({ kind: "change", person, run: run.run })
                    }
                    onBack={(change) =>
                      attempt(async () => {
                        const notice = await call<Notice | null>(
                          "routes.change.reverse",
                          { change }
                        );
                        load.reload();
                        if (notice !== null)
                          setDialog({ kind: "tell", notice });
                      })
                    }
                  />
                ))}
              </>
            ),
          },
          {
            id: "passengers",
            label: "Yolcular",
            count: passengers.length,
            frame: "cards",
            content: (
              <DataTable<Passenger & { readonly id: string }>
                label="Yolcular"
                rows={passengers.map((each) => ({ ...each, id: each.contact }))}
                getRowKey={(each) => each.id}
                emptyMessage="Henüz yolcu yok."
                columns={[
                  {
                    key: "name",
                    readOnly: "page",
                    label: term("person"),
                    isAlwaysVisible: true,
                    render: (each) => (
                      <Reference
                        text={each.name}
                        onOpen={open("person", each.contact)}
                      />
                    ),
                  },
                  {
                    key: "outbound",
                    label: "Gidiş",
                    edit: stopCell("outbound"),
                    render: (each) => each.outboundName ?? "–",
                  },
                  {
                    key: "return",
                    label: "Dönüş",
                    edit: stopCell("return"),
                    render: (each) => each.returnName ?? "–",
                  },
                  {
                    key: "days",
                    readOnly: "page",
                    label: "Günler",
                    render: ({ days }) => daysText(days),
                  },
                  {
                    key: "act",
                    srLabel: "İşlemler",
                    align: "end",
                    render: (each) => (
                      <RowButtons>
                        <RowButton
                          label="Durağı değiştir"
                          onClick={() =>
                            setDialog({ kind: "passenger", passenger: each })
                          }
                        />
                        <RowButton
                          label="Çıkar"
                          onClick={() =>
                            attempt(async () => {
                              await call("routes.passenger.set", {
                                route: id,
                                contact: each.contact,
                              });
                              load.reload();
                              await said(
                                `${each.name} servisten çıkarıldı.`,
                                load.reload
                              );
                            })
                          }
                        />
                      </RowButtons>
                    ),
                  },
                ]}
              />
            ),
          },
          {
            id: "stops",
            label: "Duraklar",
            frame: "cards",
            content:
              row === null ? null : (
                <>
                  <Facts
                    title="Güzergâh bilgileri"
                    record="route"
                    row={row}
                    fields={FACTS}
                    onEdit={() => setDialog({ kind: "edit" })}
                  />
                  <TableCard title="Duraklar">
                    <DataTable<RouteStop>
                      label="Duraklar"
                      rows={[...stops]}
                      getRowKey={(stop) => stop.id}
                      columns={[
                        {
                          key: "name",
                          readOnly: "page",
                          label: "Durak",
                          isAlwaysVisible: true,
                          edit: textCell({
                            maxLength: 120,
                            value: ({ name: stop }) => stop,
                            onSave: (stop, text) =>
                              text === ""
                                ? "Durağın adını yazın."
                                : putStop(stop, { name: text }),
                          }),
                          render: (stop) => stop.name,
                        },
                        {
                          key: "outbound",
                          label: "Gidiş",
                          edit: hourCell("outbound"),
                          render: (stop) => stop.outbound ?? "–",
                        },
                        {
                          key: "return",
                          label: "Dönüş",
                          edit: hourCell("return"),
                          render: (stop) => stop.return ?? "–",
                        },
                      ]}
                    />
                  </TableCard>
                </>
              ),
          },
        ]}
      />
      {dialog?.kind === "edit" && row !== null && (
        <ProgramRecordDialog
          record="route"
          row={row}
          fields={formFields(recordOf("route"))}
          title={name}
          onClose={close}
          onSaved={changed}
        />
      )}
      {dialog?.kind === "passenger" && (
        <PassengerDialog
          route={id}
          stops={stops}
          passenger={dialog.passenger}
          onClose={close}
          onSaved={(person) => {
            load.reload();
            void said(`${person} yazıldı.`, load.reload);
          }}
        />
      )}
      {dialog?.kind === "change" && (
        <ChangeDialog
          person={dialog.person}
          day={day}
          run={dialog.run}
          onClose={close}
          onSaved={(notice) => {
            load.reload();
            setDialog({ kind: "tell", notice });
          }}
        />
      )}
      {dialog?.kind === "tell" && (
        <MessageDialog
          title={`Şoföre yaz · ${dialog.notice.driver.name}`}
          texts={MESSAGE_TEXTS}
          commonMarks={{ recipient: "kişi" }}
          recipient={dialog.notice.driver as never}
          asks={[
            {
              kind: "routeChange",
              values: {
                güzergâh: dialog.notice.route,
                tarih: formatDay(day),
                değişiklik: dialog.notice.text,
              },
            },
          ]}
          onClose={close}
        />
      )}
      {dialog?.kind === "remove" && row !== null && (
        <ConfirmDialog
          isOpen
          title="Güzergâh silinsin mi?"
          description={`${name} ve yolcularının durakları silinir; geçmiş föyler kalır.`}
          confirmLabel="Sil"
          variant="destructive"
          onClose={close}
          onConfirm={() =>
            attempt(async () => {
              await call("routes.route:remove", {
                id,
                version: row.version,
              });
              navigation.replace({ view: "flow", tab: "routes" });
            })
          }
        />
      )}
    </>
  );
};

export { RoutePage };

import { formatDay } from "@handijitcom/app-kit";
import {
  MessageDialog,
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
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
  TableCheckbox,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton, RowButtons } from "../buttons";
import { ChangeDialog, PassengerDialog } from "../dialogs/route";
import type { Notice, Passenger, RouteStop } from "../dialogs/route";
import { Facts } from "../facts";
import {
  attempt,
  formFields,
  textOf,
  today,
  useEngine,
  useOpen,
  useSaid,
} from "../kit";
import type { Named, Row } from "../kit";
import type { Route } from "../routes";

type Rider = {
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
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
  onChanged,
  onOff,
  onBack,
}: {
  readonly route: string;
  readonly day: string;
  readonly sheet: RunDay;
  readonly onChanged: () => void;
  readonly onOff: (person: Named) => void;
  readonly onBack: (change: string) => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const open = useOpen();
  const { isEntered, label, off, run, stops } = sheet;
  const riders = stops.flatMap(({ riders: all }) => all);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(
    new Set(
      // Before the sheet is entered everyone who waits is taken to have boarded.
      riders
        .filter(({ boarded }) => boarded !== false)
        .map(({ contact }) => contact)
    )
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
            onClick={() =>
              void attempt(async () => {
                await call("routes.boarding.enter", {
                  route,
                  day,
                  run,
                  boarded: [...ticked],
                });
                toast.success(`${label} föyü kaydedildi.`);
                onChanged();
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
            render: (row) =>
              row.change === null ? (
                <TableCheckbox
                  label={`${row.name} bindi`}
                  checked={ticked.has(row.contact)}
                  onChange={() => {
                    const next = new Set(ticked);
                    if (!next.delete(row.contact)) next.add(row.contact);
                    setTicked(next);
                  }}
                />
              ) : (
                "–"
              ),
          },
          {
            key: "name",
            label: term("person"),
            isAlwaysVisible: true,
            render: (row) => (
              <Reference text={row.name} onOpen={open("person", row.contact)} />
            ),
          },
          {
            key: "stop",
            label: "Durak",
            render: (row) => row.why ?? `${row.time} ${row.stop}`,
          },
          {
            key: "phone",
            label: "Telefon",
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
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const said = useSaid();
  const [day, setDay] = useState(today);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const load = useLoad(async () => {
    const [row, passengers, sheet, stops] = await Promise.all([
      call<Row>("routes.route:get", id),
      call<readonly Passenger[]>("routes.passengers", { route: id }),
      call<Day>("routes.day", { route: id, day }),
      call<readonly RouteStop[]>("routes.stops", { route: id }),
    ]);
    return { row, passengers, sheet, stops, round: Date.now() };
  }, [id, day]);
  const {
    passengers = [],
    row = null,
    sheet = null,
    stops = [],
  } = load.data ?? {};
  const name = row === null ? term("route") : String(row["name"]);
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    load.reload();
  };
  const back = (): void => navigation.navigate({ view: "flow", tab: "routes" });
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
                isWrite: true,
                onClick: () =>
                  setDialog({ kind: "passenger", passenger: null }),
              }
            : {
                label: "Biniş föyünü yazdır",
                onClick: () =>
                  void print({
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
                <div className="hd-membership-day">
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
                    key={`${run.run} ${day} ${String(load.data?.round)}`}
                    route={id}
                    day={day}
                    sheet={run}
                    onChanged={load.reload}
                    onOff={(person) =>
                      setDialog({ kind: "change", person, run: run.run })
                    }
                    onBack={(change) =>
                      void attempt(async () => {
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
                    render: (each) => each.outboundName ?? "–",
                  },
                  {
                    key: "return",
                    label: "Dönüş",
                    render: (each) => each.returnName ?? "–",
                  },
                  {
                    key: "days",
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
                            void attempt(async () => {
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
                    title="Araç"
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
                          label: "Durak",
                          isAlwaysVisible: true,
                          render: (stop) => stop.name,
                        },
                        {
                          key: "outbound",
                          label: "Gidiş",
                          render: (stop) => stop.outbound ?? "–",
                        },
                        {
                          key: "return",
                          label: "Dönüş",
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
              back();
            })
          }
        />
      )}
    </>
  );
};

export { RoutePage };

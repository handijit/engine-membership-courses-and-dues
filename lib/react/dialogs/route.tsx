import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { WEEKDAYS } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Checkbox,
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  Select,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RecordChoice, useEngine, useSave } from "../kit";
import type { Named } from "../kit";
import { TimeField } from "./lesson";

/** One who rides a route (`routes.passengers`). */
type Passenger = {
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
  readonly outbound: string | null;
  readonly outboundName: string | null;
  readonly return: string | null;
  readonly returnName: string | null;
  readonly days: readonly number[];
};
type RouteStop = {
  readonly id: string;
  readonly name: string;
  readonly outbound: string | null;
  readonly return: string | null;
};
/** Whom to tell of a change, and what (`routes.change`). */
type Notice = {
  readonly change: string;
  readonly route: string;
  readonly text: string;
  readonly driver: { readonly name: string; readonly phone: string | null };
};

const NONE = "none";
const SCHOOL_DAYS = [1, 2, 3, 4, 5];
const RUNS = [
  { run: "outbound", label: "Gidişte bindiği durak", none: "Gidişe binmez" },
  { run: "return", label: "Dönüşte indiği durak", none: "Dönüşe binmez" },
] as const;

/** Yolcu ekle, yolcunun durağını değiştir. */
const PassengerDialog = ({
  route,
  stops,
  passenger,
  onClose,
  onSaved,
}: {
  readonly route: string;
  readonly stops: readonly RouteStop[];
  /** Null: a new one. */
  readonly passenger: Passenger | null;
  readonly onClose: () => void;
  readonly onSaved: (name: string) => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const [person, setPerson] = useState<Named | null>(
    passenger === null ? null : { id: passenger.contact, name: passenger.name }
  );
  const [places, setPlaces] = useState({
    outbound: passenger?.outbound ?? NONE,
    return: passenger?.return ?? NONE,
  });
  const [days, setDays] = useState<readonly number[]>(
    passenger?.days ?? SCHOOL_DAYS
  );
  const save = useSave(["contact", "outbound", "return", "days"]);
  const idOf = (place: string): string | null =>
    place === NONE ? null : place;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={
        passenger === null
          ? "Yolcu ekle"
          : `Durağı değiştir · ${passenger.name}`
      }
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("routes.passenger.set", {
              route,
              contact: person?.id,
              outbound: idOf(places.outbound),
              return: idOf(places.return),
              days,
            }),
          {
            contact: person === null && `${term("person")} seçin.`,
            outbound:
              places.outbound === NONE &&
              places.return === NONE &&
              "Gidiş ya da dönüş için durak seçin.",
            days: days.length === 0 && "En az bir gün seçin.",
          }
        );
        if (!isDone) return;
        onClose();
        onSaved((person as Named).name);
      }}
      size="compact"
      testId="passenger-dialog"
    >
      <FormGrid>
        {passenger === null && (
          <FormGridItem span={12}>
            <RecordChoice
              channel="party.contact"
              label={term("person")}
              isRequired
              filters={{ status: ["active"] }}
              value={person}
              onChange={setPerson}
              error={save.fieldError("contact")}
            />
          </FormGridItem>
        )}
        {RUNS.map(({ run, label, none }) => (
          <FormGridItem key={run} span={12}>
            <Field label={label} error={save.fieldError(run)}>
              {(props) => (
                <Select<string>
                  {...props}
                  label={label}
                  options={[
                    { value: NONE, label: none },
                    ...stops.flatMap((stop) =>
                      stop[run] === null
                        ? []
                        : [
                            {
                              value: stop.id,
                              label: `${stop[run]} ${stop.name}`,
                            },
                          ]
                    ),
                  ]}
                  value={places[run]}
                  onChange={(place) => setPlaces({ ...places, [run]: place })}
                />
              )}
            </Field>
          </FormGridItem>
        ))}
        <FormGridItem span={12}>
          <Field label="Bindiği günler" error={save.fieldError("days")}>
            {() => (
              <span className="hd-membership-flags">
                {WEEKDAYS.map(({ label, value }) => {
                  const day = Number(value);
                  return (
                    <Checkbox
                      key={value}
                      label={label}
                      checked={days.includes(day)}
                      onChange={(event) =>
                        setDays(
                          event.target.checked
                            ? [...days, day].sort()
                            : days.filter((each) => each !== day)
                        )
                      }
                    />
                  );
                })}
              </span>
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Binmeyecek: a person stays off a run that day; the driver is told. */
const ChangeDialog = ({
  person,
  day,
  run,
  onClose,
  onSaved,
}: {
  readonly person: Named;
  readonly day: string;
  readonly run: "outbound" | "return";
  readonly onClose: () => void;
  readonly onSaved: (notice: Notice) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [kind, setKind] = useState<string>("parent_pickup");
  const [time, setTime] = useState("");
  const save = useSave(["kind", "time"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Binmeyecek · ${person.name}`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        await save.run(
          async () => {
            const notice = await call<Notice>("routes.change", {
              contact: person.id,
              day,
              run,
              kind,
              time: time === "" ? null : time,
            });
            onSaved(notice);
          },
          {
            time:
              kind === "early_leave" && time === "" && "Çıkacağı saati yazın.",
          }
        );
      }}
      size="compact"
      testId="change-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Neden" isRequired error={save.fieldError("kind")}>
            {(props) => (
              <ChipGroup<string>
                {...props}
                label="Neden"
                options={[
                  { value: "parent_pickup", label: "Veli alacak" },
                  { value: "early_leave", label: "Erken çıkacak" },
                ]}
                value={kind}
                onChange={(next) => {
                  if (next !== null) setKind(next);
                }}
              />
            )}
          </Field>
        </FormGridItem>
        {kind === "early_leave" && (
          <FormGridItem span={6}>
            <TimeField
              label="Çıkış saati"
              value={time}
              onChange={setTime}
              error={save.fieldError("time")}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { Notice, Passenger, RouteStop };
export { ChangeDialog, PassengerDialog };

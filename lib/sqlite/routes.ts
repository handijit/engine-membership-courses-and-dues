import { changeText } from "@handijitcom/domain-route";
import type {
  Change,
  ChangeKind,
  ChangeOutcome,
  RouteId,
  Run,
  Stop,
} from "@handijitcom/domain-route";
import { ROUTE_TABLES } from "@handijitcom/domain-route/sqlite";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import { fieldOf, tableView } from "@handijitcom/engine-kit/sqlite";
import {
  membershipError,
  OUTPUT_NAMES,
  ROUTE_RUNS,
} from "@handijitcom/engine-membership-courses-and-dues";

import { foldTurkish, formatPhone } from "@handijitcom/tr";

import { reachedAt } from "./people";
import type { People } from "./people";
import { dayText, nameOf } from "./rows";
import { CONTACT_TYPE } from "./services";
import { fileName } from "./file-name";
import type { MembershipWorld } from "./world";

const DRIVER_TYPE = "employee.staff";

/** A stop as the record's form writes it. */
type StopRow = {
  readonly name: string;
  readonly outbound: string | null;
  readonly return: string | null;
};
const rowOfStop = ({ name, outboundTime, returnTime }: Stop): StopRow => ({
  name,
  outbound: outboundTime,
  return: returnTime,
});
/** One of a run's riders on a day. */
type Rider = {
  readonly contact: string;
  readonly name: string;
  /** The guardian's phone, or their own, and whose card it is on. */
  readonly phone: string | null;
  readonly phoneOf: string;
  readonly boarded: boolean | null;
};
type RunDay = {
  readonly run: Run;
  readonly label: string;
  readonly isEntered: boolean;
  readonly stops: readonly {
    readonly id: string;
    readonly name: string;
    readonly time: string;
    readonly riders: readonly Rider[];
  }[];
  /** Those who do not ride that day, and why. */
  readonly off: readonly (Rider & {
    readonly change: string;
    readonly why: string;
  })[];
};
type RouteDay = {
  readonly name: string;
  readonly day: string;
  readonly closed: string | null;
  readonly vehicle: string;
  readonly driver: string | null;
  readonly runs: readonly RunDay[];
};
type Passenger = {
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
  /** The stops' ids; null: they do not ride that way. */
  readonly outbound: string | null;
  readonly outboundName: string | null;
  readonly return: string | null;
  readonly returnName: string | null;
  readonly days: readonly number[];
};
/** Whom to tell of a change, and what. */
type Notice = {
  readonly change: string;
  readonly route: string;
  readonly text: string;
  readonly driver: { readonly name: string; readonly phone: string | null };
};

type Routes = {
  readonly record: RecordService;
  readonly stops: (route: string) => readonly (StopRow & {
    readonly id: string;
  })[];
  readonly passengers: (route: string) => readonly Passenger[];
  readonly setPassenger: (given: {
    readonly route: string;
    readonly contact: string;
    readonly outbound: string | null;
    readonly return: string | null;
    readonly days: readonly number[];
  }) => void;
  readonly day: (route: string, day: string) => RouteDay;
  readonly change: (given: {
    readonly contact: string;
    readonly day: string;
    readonly run: Run;
    readonly kind: ChangeKind;
    readonly time: string | null;
  }) => Notice;
  /** Null: they ride no more, nobody is told. */
  readonly takeBack: (change: string) => Notice | null;
  readonly enter: (given: {
    readonly route: string;
    readonly day: string;
    readonly run: Run;
    readonly boarded: readonly string[];
  }) => void;
};

const SHEET: TemplateDefinition = {
  key: "membership.boarding-sheet",
  name: OUTPUT_NAMES["boarding-sheet"] as string,
  kind: "list",
  paper: "A4",
  source: `{{> letterhead}}
{{#if vehicle}}<p>{{vehicle}}</p>{{/if}}
{{#if closed}}<p>{{closed}}: servis yok.</p>{{/if}}
{{#each runs as run}}
<h2>{{run.label}}</h2>
<table class="hd-table">
<thead><tr><th>Saat</th><th>Durak</th><th>Ad</th><th>Telefon</th><th class="hd-center">Bindi</th></tr></thead>
<tbody>
{{#each run.rows as row}}
<tr><td>{{row.time}}</td><td>{{row.stop}}</td><td>{{row.name}}</td><td>{{row.phone}}</td><td class="hd-center">{{row.mark}}</td></tr>
{{/each}}
</tbody>
</table>
{{#if run.off}}<p class="hd-muted">Binmeyecek: {{run.off}}</p>{{/if}}
{{/each}}
{{> footer}}`,
};

const runLabel = (run: Run): string =>
  (ROUTE_RUNS.find(({ value }) => value === run) as { label: string }).label;
const person = (id: string) => ({ type: CONTACT_TYPE, id });

/** `routes`: the service's routes, who rides from where, and what each day changes. */
const createRoutes = (
  { data, hooks, outputs, services: { routes } }: MembershipWorld,
  people: People
): Routes => {
  const riderOf = (contact: string): Omit<Rider, "boarded"> => ({
    contact,
    name: people.need(contact).name,
    ...reachedAt(people.recipient(contact)),
  });
  const driverOf = (
    driver: ChangeOutcome["driver"]
  ): { name: string; phone: string | null } | null =>
    driver === null
      ? null
      : (data.db
          .prepare(
            `SELECT s.name, NULLIF(c.phone_e164, '') AS phone FROM employee_staff s
             LEFT JOIN party_contact c ON c.id = s.contact_id WHERE s.id = ?`
          )
          .get(driver.id) as { name: string; phone: string | null });
  const need = (id: string) => {
    const route = routes.routes.get(id as RouteId);
    if (route === null)
      throw membershipError(
        "NOT_FOUND",
        "Güzergâh bulunamadı; silinmiş olabilir."
      );
    return route;
  };
  const noticeOf = ({ change, driver, routeName }: ChangeOutcome): Notice => ({
    change: change.id,
    route: routeName,
    text: `${people.need(change.contact.id).name}: ${changeText(change)}`,
    driver: driverOf(driver) ?? { name: "Şoför", phone: null },
  });

  const view = tableView(data, {
    table: ROUTE_TABLES.route,
    select: `t.name AS name, NULLIF(t.vehicle, '') AS vehicle, t.driver_id AS driver, ${nameOf("employee_staff", "t.driver_id")} AS driver_name,
      t.capacity AS capacity, NULLIF(t.note, '') AS note,
      (SELECT COUNT(*) FROM route_stop s WHERE s.route_id = t.id AND s.deleted_at IS NULL) AS stop_count,
      (SELECT COUNT(DISTINCT p.contact_id) FROM route_passenger p WHERE p.route_id = t.id AND p.deleted_at IS NULL) AS passengers`,
    read: (row) => ({
      stops: need(row.id).stops.map(rowOfStop),
    }),
  });
  /** The stops as they were kept: one of the same name is the same stop, else the one in its place. */
  const kept = (
    before: readonly Stop[],
    rows: readonly StopRow[]
  ): readonly (Stop["id"] | null)[] => {
    const named = rows.map(
      ({ name }) => before.find((stop) => stop.name === name)?.id ?? null
    );
    return named.map((id, index) => {
      const inPlace = before[index]?.id ?? null;
      return id ?? (named.includes(inPlace) ? null : inPlace);
    });
  };
  const record: RecordService = {
    // A business has a handful of routes; the package lists them in Turkish order.
    list: ({ limit, offset, search, sort }) => {
      const found = routes.routes
        .list()
        .filter(({ name }) => foldTurkish(name).includes(foldTurkish(search)));
      if (sort.direction === "desc") found.reverse();
      return {
        rows: found
          .slice(offset, offset + limit)
          .map(({ id }) => view.get(id) as RecordServiceRow),
        total: found.length,
      };
    },
    get: view.get,
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const rows = value("stops") as readonly StopRow[];
      const ids = kept(id === null ? [] : need(id).stops, rows);
      const driver = value("driver") as string | null;
      return routes.routes.save({
        ...(id === null || version === null
          ? {}
          : { id: id as RouteId, version }),
        name: value("name") as string,
        vehicle: (value("vehicle") ?? "") as string,
        driver: driver === null ? null : { type: DRIVER_TYPE, id: driver },
        capacity: value("capacity") as number | null,
        note: (value("note") ?? "") as string,
        stops: rows.map((stop, index) => ({
          id: ids[index] ?? null,
          name: stop.name,
          outboundTime: stop.outbound,
          returnTime: stop.return,
        })),
      }).id;
    },
    remove: ({ id, version }) => {
      routes.routes.remove(id as RouteId, version);
    },
  };

  const day: Routes["day"] = (route, on) => {
    const answer = routes.day(route as RouteId, on);
    return {
      name: answer.route.name,
      day: on,
      closed: answer.closed,
      vehicle: answer.route.vehicle,
      driver: driverOf(answer.route.driver)?.name ?? null,
      runs: answer.runs.map(({ boarded, off, run, stops }) => ({
        run,
        label: runLabel(run),
        isEntered: boarded !== null,
        stops: stops.map(({ name, riders, stopId, time }) => ({
          id: stopId,
          name,
          time,
          riders: riders.map((rider) => ({
            ...riderOf(rider.contact.id),
            boarded: rider.boarded,
          })),
        })),
        off: off.map(({ boarded: rode, change, contact }) => ({
          ...riderOf(contact.id),
          boarded: rode,
          change: change.id,
          why: changeText(change as Change),
        })),
      })),
    };
  };

  hooks.inUse.push((type, id) =>
    type === CONTACT_TYPE && routes.passengers.of(person(id)).length > 0
      ? "Serviste yolcu olan kişi silinmez; önce servisten çıkarın."
      : null
  );
  outputs.register({
    // The record is the route; the day is asked with it.
    code: "boarding-sheet",
    fileName: (route, { day: on }) =>
      fileName("boarding-sheet", need(route).name, on),
    layouts: { A4: SHEET },
    data: (route, company, params) => {
      const sheet = day(route, params["day"] as string);
      return {
        company,
        document: {
          title: (OUTPUT_NAMES["boarding-sheet"] as string).toLocaleUpperCase(
            "tr"
          ),
          subtitle: `${sheet.name} · ${dayText(sheet.day)}`,
        },
        vehicle: [sheet.vehicle, sheet.driver].filter(Boolean).join(" · "),
        closed: sheet.closed,
        runs: sheet.runs.map(({ label, off, stops }) => ({
          label,
          off: off.map(({ name }) => name).join(", "),
          rows: stops.flatMap(({ name: stop, riders, time }) =>
            riders.map(({ boarded, name, phone }) => ({
              time,
              stop,
              name,
              phone: phone === null ? "" : formatPhone(phone),
              mark: boarded === null ? "☐" : boarded ? "✓" : "–",
            }))
          ),
        })),
      };
    },
  });

  return {
    record,
    stops: (id) =>
      need(id).stops.map((stop) => ({ id: stop.id, ...rowOfStop(stop) })),
    passengers: (id) => {
      const { rides, stops } = need(id);
      const nameOfStop = (stop: string | null): string | null =>
        stops.find((each) => each.id === stop)?.name ?? null;
      return [...new Set(rides.map(({ contact }) => contact.id))]
        .map((contact) => {
          const own = rides.filter((ride) => ride.contact.id === contact);
          const stopOf = (run: Run): string | null =>
            own.find((ride) => ride.run === run)?.stopId ?? null;
          return {
            ...riderOf(contact),
            outbound: stopOf("outbound"),
            outboundName: nameOfStop(stopOf("outbound")),
            return: stopOf("return"),
            returnName: nameOfStop(stopOf("return")),
            days: [...new Set(own.flatMap(({ days }) => days))].sort(),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, "tr"));
    },
    setPassenger: ({ contact, days, route, ...stops }) => {
      people.need(contact);
      routes.passengers.set(
        route as RouteId,
        person(contact),
        (["outbound", "return"] as const).flatMap((run) => {
          const stopId = stops[run];
          return stopId === null
            ? []
            : [{ run, stopId: stopId as Stop["id"], days }];
        })
      );
    },
    day,
    change: ({ contact, ...given }) =>
      noticeOf(routes.changes.record({ ...given, contact: person(contact) })),
    takeBack: (change) => {
      const { outcome } = routes.changes.reverse(change as Change["id"]);
      return outcome === null ? null : noticeOf(outcome);
    },
    enter: ({ boarded, route, ...run }) => {
      routes.boarding.enter({
        ...run,
        routeId: route as RouteId,
        boarded: boarded.map(person),
      });
    },
  };
};

export type { Passenger, RouteDay, Routes };
export { createRoutes };

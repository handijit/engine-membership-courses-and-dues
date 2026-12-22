import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Stop = { readonly id: string; readonly name: string };
type Rider = { readonly name: string; readonly boarded: boolean | null };
type Day = {
  readonly closed: string | null;
  readonly driver: string | null;
  readonly runs: readonly {
    readonly run: string;
    readonly isEntered: boolean;
    readonly stops: readonly { name: string; riders: readonly Rider[] }[];
    readonly off: readonly (Rider & { change: string; why: string })[];
  }[];
};
type Notice = {
  readonly change: string;
  readonly route: string;
  readonly text: string;
  readonly driver: { readonly name: string; readonly phone: string | null };
};

const STOPS = [
  { name: "İskele", outbound: "07:40", return: "18:30" },
  { name: "Çarşı", outbound: "07:55", return: null },
  { name: "Okul", outbound: "08:20", return: "18:00" },
];
const route = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("routes.route", { name: "Moda servisi", stops: STOPS, ...values });
const stopsOf = (club: Club, { id }: Row): readonly Stop[] =>
  club.call("routes.stops", { route: id });

describe("the school service", () => {
  it("keeps the stops people ride from when the route is written again", () => {
    const club = openClub();
    const van = route(club);
    const [pier, market] = stopsOf(club, van) as [Stop, Stop, Stop];
    const ada = club.person("Ada Şahin");
    club.call("routes.passenger.set", {
      route: van.id,
      contact: ada.id,
      outbound: market.id,
    });
    // One renamed, one added in front: the others are the stops they were.
    const moved = club.change("routes.route", van, {
      stops: [
        { name: "Garaj", outbound: "07:30", return: null },
        { name: "Yeni İskele", outbound: "07:40", return: "18:30" },
        STOPS[1],
        STOPS[2],
      ],
    });
    expect(moved).toMatchObject({
      stop_count: 4,
      passengers: 1,
      vehicle: null,
    });
    const after = stopsOf(club, van);
    expect(after[2]?.id).toBe(market.id);
    expect(after[0]?.id).toBe(pier.id);
    expect(
      club.why("routes.route:save", {
        id: van.id,
        version: moved.version,
        stops: [STOPS[0], STOPS[2]],
      })
    ).toContain("yolcusu var");
    route(club, { name: "Çamlıca servisi" });
    const names = (query: Record<string, unknown>): unknown[] =>
      club.page("routes.route", query).rows.map((row) => row["name"]);
    expect(names({})).toEqual(["Çamlıca servisi", "Moda servisi"]);
    expect(names({ search: "MODA" })).toEqual(["Moda servisi"]);
    expect(names({ sort: { field: "name", direction: "desc" } })[0]).toBe(
      "Moda servisi"
    );
    const why = (channel: string): string =>
      club.why(channel, { route: "0198f0a0-0000-7000-8000-000000000000" });
    expect(why("routes.passengers")).toContain("Güzergâh bulunamadı");
    // A rider's card stays while they ride.
    expect(
      club.why("party.contact:remove", { id: ada.id, version: ada.version })
    ).toContain("önce servisten çıkarın");
    club.call("routes.passenger.set", { route: van.id, contact: ada.id });
    club.call("party.contact:remove", { id: ada.id, version: ada.version });
    const { id, version } = club.get("routes.route", van.id);
    club.call("routes.route:remove", { id, version });
    expect(club.page("routes.route").total).toBe(1);
  });

  it("takes off who does not ride, tells the driver, and reads the sheet back", () => {
    const club = openClub();
    const driver = club.add("staff.employee", {
      name: "Hasan Kaya",
      title: "Şoför",
      phone: "0533 111 22 33",
    });
    const van = route(club, { driver: driver.id, vehicle: "34 HD 1" });
    const [pier, market] = stopsOf(club, van) as [Stop, Stop];
    const ada = club.person("Ada Şahin");
    const can = club.person("Can Ak", { phone: "05321112233" });
    club.call("routes.passenger.set", {
      route: van.id,
      contact: can.id,
      outbound: market.id,
    });
    club.call("routes.passenger.set", {
      route: van.id,
      contact: ada.id,
      outbound: pier.id,
      return: pier.id,
    });
    expect(club.call("routes.passengers", { route: van.id })).toMatchObject([
      { name: "Ada Şahin", outboundName: "İskele", returnName: "İskele" },
      { name: "Can Ak", outboundName: "Çarşı", return: null, returnName: null },
    ]);
    const day = (on = TODAY): Day =>
      club.call("routes.day", { route: van.id, day: on });
    const notice = club.call<Notice>("routes.change", {
      contact: ada.id,
      day: TODAY,
      kind: "early_leave",
      time: "15:30",
    });
    expect(notice).toMatchObject({
      route: "Moda servisi",
      driver: { name: "Hasan Kaya" },
    });
    expect(notice.text).toContain("Ada Şahin:");
    expect(notice.text).toContain("15:30");
    const [there, home] = day().runs;
    expect(there?.stops.flatMap(({ riders }) => riders)).toHaveLength(2);
    expect(home?.off).toMatchObject([{ name: "Ada Şahin", boarded: null }]);
    const sheet = (): string =>
      (
        club.engine().outputs.render({
          output: "boarding-sheet",
          record: van.id,
          params: { day: TODAY },
        }) as { html: string }
      ).html;
    expect(sheet()).toContain("Binmeyecek: Ada Şahin");
    expect(sheet()).toContain("☐");
    expect(sheet()).toContain("0532 111 22 33");
    club.call("routes.boarding.enter", {
      route: van.id,
      day: TODAY,
      run: "outbound",
      boarded: [ada.id],
    });
    expect(day().runs[0]).toMatchObject({ isEntered: true });
    expect(sheet()).toContain("✓");
    expect(sheet()).toContain("–");
    expect(
      club.call<Notice | null>("routes.change.reverse", {
        change: notice.change,
      })?.text
    ).toContain("Ada Şahin");
    expect(day().runs[1]?.off).toHaveLength(0);
    // New Year's Day.
    expect(day("2027-01-01")).toMatchObject({ runs: [] });
    expect(day("2027-01-01").closed).not.toBeNull();
  });

  it("tells nobody when they ride no more, and writes without a driver", () => {
    const club = openClub();
    const van = route(club);
    const [pier] = stopsOf(club, van) as [Stop];
    const ada = club.person("Ada Şahin");
    const ride = (stop: string | null): unknown =>
      club.call("routes.passenger.set", {
        route: van.id,
        contact: ada.id,
        return: stop,
      });
    ride(pier.id);
    const notice = club.call<Notice>("routes.change", {
      contact: ada.id,
      day: TODAY,
      kind: "parent_pickup",
    });
    expect(notice.driver).toEqual({ name: "Şoför", phone: null });
    expect(
      club.call("routes.day", { route: van.id, day: TODAY })
    ).toMatchObject({ driver: null });
    ride(null);
    expect(
      club.call("routes.change.reverse", { change: notice.change })
    ).toBeNull();
  });
});

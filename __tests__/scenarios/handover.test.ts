import { MODULE_LIST } from "@handijitcom/engine-membership-courses-and-dues";
import { describe, expect, it } from "vitest";

import { openClub } from "../support/club";
import type { Club, Row } from "../support/club";

type Flow = {
  readonly id: string;
  readonly name: string;
  readonly state: string;
  readonly expectedAt: string | null;
  readonly arrivedAt: string | null;
  readonly takenBy: string | null;
  readonly taker: { readonly name: string } | null;
  readonly lateBy: number | null;
};
type Day = { readonly rows: readonly Flow[]; readonly total: number };

/** A nursery whose clock the scenario moves (local time, Türkiye); it opens on a Tuesday. */
const nursery = () => {
  let at = "2026-12-22T08:50";
  const club = openClub({ now: () => Date.parse(`${at}:00+03:00`) });
  return {
    club,
    at: (local: string) => {
      at = local;
    },
    day: (query: Record<string, unknown> = {}) =>
      club.call<Day>("handover.day", query),
  };
};
const classOf = (
  club: Club,
  values: Record<string, unknown> = { arrives_at: "09:00" }
): Row => club.add("program.group", { name: "Papatyalar", ...values });
const join = (club: Club, group: Row, name: string): Row => {
  const child = club.person(name, { role_child: true });
  club.call("program.member.move", {
    contact: child.id,
    from: null,
    to: group.id,
    on: "2026-12-01",
    reason: "Kayıt",
    isSure: true,
  });
  return child;
};

describe("the day's flow", () => {
  it("waits for a class on weekdays, says who is late and who did not come", () => {
    const { club, at, day } = nursery();
    const daisies = classOf(club);
    const ada = join(club, daisies, "Ada Şahin");
    const can = join(club, daisies, "Can Ak");
    club.person("Başka Biri");
    expect(day({ view: "expected" })).toMatchObject({
      total: 2,
      rows: [
        { name: "Ada Şahin", expectedAt: "09:00", state: "expected" },
        { name: "Can Ak" },
      ],
    });
    // Twenty minutes are allowed.
    at("2026-12-22T09:20");
    expect(day({ view: "late" }).total).toBe(0);
    at("2026-12-22T09:35");
    expect(day({ view: "late" }).rows[0]).toMatchObject({ lateBy: 35 });
    expect(day({ view: "expected" }).total).toBe(2);
    const waiting = (): readonly { text: string; detail: string }[] =>
      club.call<{ waiting: { text: string; detail: string }[] }>(
        "dashboard.tiles"
      ).waiting;
    expect(waiting()[0]).toMatchObject({
      text: "Ada Şahin",
      detail: "Papatyalar · 09:00 bekleniyordu, 35 dakika geçti",
    });
    club.call("handover.arrive", { contact: ada.id });
    club.call("handover.absent", { contact: can.id });
    club.call("handover.absent", { contact: can.id });
    expect(day().rows).toMatchObject([
      { name: "Ada Şahin", state: "arrived", arrivedAt: "09:35", lateBy: 35 },
      { name: "Can Ak", state: "absent", lateBy: null },
    ]);
    expect(waiting()).toHaveLength(0);
    expect(day({ search: "ŞAHİN" }).total).toBe(1);
    expect(club.why("handover.absent", { contact: ada.id })).toContain(
      "önce varışını geri alın"
    );
    // One who came after all.
    at("2026-12-22T10:00");
    club.call("handover.arrive", { contact: can.id, at: "09:50" });
    expect(day({ view: "arrived" }).total).toBe(2);
    expect(
      club.refusal("party.contact:remove", {
        id: can.id,
        version: club.get("party.contact", can.id).version,
      })
    ).not.toBeNull();
    // A Saturday and New Year's Day are days off.
    for (const [morning, total] of [
      ["2026-12-26T09:30", 0],
      ["2026-12-28T09:00", 2],
      ["2027-01-01T09:30", 0],
    ] as const) {
      at(morning);
      expect(day({ view: "expected" }).total).toBe(total);
    }
    const report = club.call<{ rows: readonly unknown[] }>(
      "dashboard.report.page",
      { id: "handover-arrivals" }
    );
    expect(report.rows).toHaveLength(2);
  });

  it("hands a child only to those on the list, or with the guardian's word", () => {
    const { club, at, day } = nursery();
    const ada = join(club, classOf(club, {}), "Ada Şahin");
    expect(day().rows[0]).toMatchObject({ expectedAt: null, lateBy: null });
    const mother = club.person("Fatma Şahin", { role_guardian: true });
    const uncle = club.person("Ali Şahin", { role_guardian: true });
    const stranger = club.person("Oya Er");
    for (const [related, kind] of [
      [mother, "guardian"],
      [mother, "pickup"],
      [uncle, "pickup"],
      [stranger, "emergency"],
    ] as const)
      club.call("party.link", { contact: ada.id, related: related.id, kind });
    expect(
      club
        .call<{ name: string }[]>("handover.takers", { contact: ada.id })
        .map(({ name }) => name)
        .sort()
    ).toEqual(["Ali Şahin", "Fatma Şahin"]);
    const hand = (given: Record<string, unknown>): string =>
      club.why("handover.pickup", { contact: ada.id, ...given });
    expect(hand({ by: uncle.id })).toContain("Geldi'ye basın");
    club.call("handover.arrive", { contact: ada.id });
    expect(
      club.why("handover.arrive", { contact: ada.id, at: "09:30" })
    ).toContain("Saat şimdiden sonra olamaz.");
    at("2026-12-22T17:00");
    expect(hand({ by: stranger.id })).toContain("velinin onayını yazın");
    expect(hand({})).toContain("Teslim alanı seçin.");
    expect(hand({ name: "Komşu Ayşe" })).toContain("Velinin onayını yazın");
    expect(hand({ by: uncle.id, at: "08:00" })).toContain("varıştan (08:50)");
    // One may take the boy: his name is offered at once. Two may take her: who it was is asked.
    const can = club.person("Can Ak", { role_child: true });
    club.call("party.link", {
      contact: can.id,
      related: uncle.id,
      kind: "pickup",
    });
    club.call("handover.arrive", { contact: can.id });
    expect(
      day({ view: "arrived" }).rows.find(({ id }) => id === can.id)?.taker
    ).toEqual({ id: uncle.id, name: "Ali Şahin" });
    club.call("handover.takeBack", { contact: can.id });
    expect(day({ view: "arrived" }).rows[0]?.taker).toBeNull();
    expect(hand({ by: uncle.id })).toBe("");
    expect(day({ view: "picked_up" }).rows[0]?.takenBy).toBe("Ali Şahin");
    expect(hand({ by: uncle.id })).toContain("teslim edildi");
    expect(club.why("handover.arrive", { contact: ada.id })).toContain(
      "önce teslimi geri alın"
    );
    club.call("handover.takeBack", { contact: ada.id });
    expect(
      hand({ name: "Komşu Ayşe", approval: "Annesi telefonla onayladı" })
    ).toBe("");
    expect(day({ view: "picked_up" }).rows[0]?.takenBy).toBe("Komşu Ayşe");
    club.call("handover.takeBack", { contact: ada.id });
    club.call("handover.takeBack", { contact: ada.id });
    expect(day().rows[0]?.state).toBe("expected");
    expect(club.why("handover.takeBack", { contact: ada.id })).toContain(
      "bugün yazılmış bir şey yok"
    );
  });

  it("waits at the first lesson's hour and marks the lesson one comes in for", () => {
    const { club, at, day } = nursery();
    const study = classOf(club, { arrives_at: "08:00" });
    const ada = join(club, study, "Ada Şahin");
    const can = join(club, study, "Can Ak");
    const lesson = (startsAt: string): string =>
      club.call<{ id: string }>("schedule.session.save", {
        group: study.id,
        startsAt,
        duration: 60,
      }).id;
    const first = lesson("2026-12-22T14:00");
    lesson("2026-12-22T15:30");
    // Another class has its lesson at the same hour.
    const other = club.add("program.group", { name: "Laleler" });
    club.call("schedule.session.save", {
      group: other.id,
      startsAt: "2026-12-22T13:45",
      duration: 60,
    });
    at("2026-12-22T13:50");
    expect(day().rows[0]?.expectedAt).toBe("14:00");
    club.call("handover.arrive", { contact: ada.id });
    at("2026-12-22T14:30");
    club.call("handover.arrive", { contact: can.id });
    // The hour is put right; the lesson keeps its mark.
    club.call("handover.arrive", { contact: ada.id, at: "13:55" });
    // One who is not waited for today.
    const guest = club.person("Oya Er");
    club.call("handover.arrive", { contact: guest.id });
    expect(day({ search: "oya" }).rows[0]).toMatchObject({
      expectedAt: null,
      arrivedAt: "14:30",
    });
    expect(
      club
        .call<{ people: { name: string; status: string }[] }>(
          "attendance.list",
          { session: first }
        )
        .people.map(({ name, status }) => [name, status])
    ).toEqual([
      ["Ada Şahin", "present"],
      ["Can Ak", "late"],
    ]);
    // A group with a timetable is waited for on its lessons' days only.
    at("2026-12-23T08:00");
    expect(day().total).toBe(0);
  });
});

it("a program without the day's flow waits for nobody", () => {
  const club = openClub({
    now: () => Date.parse("2026-12-22T09:35:00+03:00"),
    spec: {
      modules: MODULE_LIST.filter(
        (module) => !["handover", "routes", "logbook"].includes(module)
      ),
    },
  });
  join(club, classOf(club), "Ada Şahin");
  expect(
    club.call<{ waiting: readonly unknown[] }>("dashboard.tiles").waiting
  ).toEqual([]);
});

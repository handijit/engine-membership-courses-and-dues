import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Tiles = {
  readonly people: number;
  readonly waiting: readonly { text: string; detail: string; lead?: string }[];
};

const service = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("catalog.service", {
    name: "İngilizce A1",
    kind: "term_course",
    price: 1_000_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "once",
    ...values,
  });
const lead = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("leads.opportunity", {
    name: "Can Demir",
    phone: "0532 111 22 33",
    source: "referral",
    ...values,
  });
const group = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("program.group", { name: "A1 Akşam", ...values });
const lesson = (club: Club, of: Row, startsAt = "2026-12-24T18:00"): string =>
  club.call<{ id: string }>("schedule.session.save", {
    group: of.id,
    startsAt,
    duration: 90,
  }).id;
const read = (club: Club, row: Row): Row =>
  club.get("leads.opportunity", row.id);
const advance = (club: Club, row: Row, stage: string, values = {}): void => {
  club.call("leads.advance", { lead: row.id, stage, ...values });
};
const tiles = (club: Club): Tiles => club.call("dashboard.tiles");

describe("leads", () => {
  it("K4, S01: asked, talked to, a trial lesson, enrolled", () => {
    const club = openClub();
    const course = service(club);
    const can = lead(club, { service: course.id, note: "Akşam olsun" });
    expect(can).toMatchObject({
      stage: "new",
      service_name: "İngilizce A1",
      opened_on: TODAY,
      days: 0,
      lost_reason: null,
      last_contact: null,
    });
    // Those who only asked stand in no list of the members.
    expect(club.page("party.contact").total).toBe(0);
    advance(club, can, "contacted");
    expect(read(club, can)).toMatchObject({
      stage: "contacted",
      last_contact: TODAY,
    });
    const of = group(club, { service: course.id });
    expect(
      club.call("leads.trial.book", { lead: can.id, session: lesson(club, of) })
    ).toMatchObject({ phone: "+905321112233" });
    expect(read(club, can)).toMatchObject({
      stage: "trial",
      trial_on: "2026-12-24",
    });
    expect(
      club.call<{ items: { title: string }[] }>("messaging.task.list", {})
        .items[0]?.title
    ).toBe("Deneme dersi nasıl geçti: Can Demir");
    const person = club.call<{ contact: string; service: string }>(
      "leads.convert",
      { lead: can.id }
    );
    expect(person).toMatchObject({ name: "Can Demir", service: course.id });
    club.call("enrollment.wizard.submit", {
      person: { id: person.contact },
      service: person.service,
      group: of.id,
      startsOn: TODAY,
    });
    expect(read(club, can)["stage"]).toBe("enrolled");
    expect(club.page("party.contact").total).toBe(1);
    expect(
      club.why("leads.advance", { lead: can.id, stage: "enrolled" })
    ).toContain("Kayda çevir");
    // A mistaken conversion goes back.
    advance(club, can, "contacted", { note: "Kaydı geri alındı" });
    expect(read(club, can)["stage"]).toBe("contacted");
    expect(club.page("party.contact").total).toBe(0);
  });

  it("loses one for a reason and opens them again", () => {
    const club = openClub();
    const can = lead(club);
    expect(club.refusal("leads.advance", { lead: can.id, stage: "lost" })).toBe(
      "INVALID"
    );
    advance(club, can, "lost", { lostReason: "price", note: "Pahalı buldu" });
    expect(read(club, can)).toMatchObject({
      stage: "lost",
      lost_reason: "price",
    });
    const other = lead(club, { name: "Ece" });
    advance(club, other, "lost", { lostReason: "time" });
    expect(
      club.page("leads.opportunity", {
        filters: { stage: ["lost"], source: ["referral"] },
      }).total
    ).toBe(2);
    // Taken back, it stands where it stood, and nobody was spoken to.
    advance(club, can, "contacted", { undoes: "lost" });
    expect(read(club, can)).toMatchObject({
      stage: "contacted",
      last_contact: null,
    });
    advance(club, can, "new");
    expect(read(club, can)).toMatchObject({ stage: "new", lost_reason: null });
    expect(club.refusal("leads.convert", { lead: "yok" })).toBe("NOT_FOUND");
  });

  it("takes the talk back with the step that wrote it, and no other", () => {
    let now = Date.parse("2026-12-20T09:00:00Z");
    const club = openClub({ now: () => now });
    const can = lead(club);
    const seen = () => {
      const { stage, last_contact } = read(club, can);
      return [stage, last_contact];
    };
    advance(club, can, "contacted");
    advance(club, can, "new", { undoes: "contacted" });
    expect(seen()).toEqual(["new", null]);
    advance(club, can, "contacted");
    advance(club, can, "lost", { lostReason: "price" });
    // Opened again two days later: a talk of its own.
    now += 2 * 86_400_000;
    advance(club, can, "contacted");
    expect(seen()).toEqual(["contacted", "2026-12-22"]);
    advance(club, can, "lost", { lostReason: "price", undoes: "contacted" });
    expect(seen()).toEqual(["lost", "2026-12-20"]);
    advance(club, can, "contacted", { undoes: "lost" });
    expect(seen()).toEqual(["contacted", "2026-12-20"]);
  });

  it("changes a lead's card, removes it with its person", () => {
    const club = openClub();
    const course = service(club);
    const can = lead(club);
    const changed = club.change("leads.opportunity", can, {
      phone: "0533 000 11 22",
      service: course.id,
    });
    expect(changed["phone"]).toContain("533");
    expect(
      club.page("leads.opportunity", { filters: { service: [course.id] } })
        .total
    ).toBe(1);
    club.call("leads.opportunity:remove", {
      id: can.id,
      version: changed.version,
    });
    expect(club.page("leads.opportunity").total).toBe(0);
    // One who is a member already stays.
    const ece = lead(club, { name: "Ece" });
    club.call("enrollment.wizard.submit", {
      person: { id: ece["contact"] },
      service: course.id,
      startsOn: TODAY,
    });
    club.call("leads.opportunity:remove", {
      id: ece.id,
      version: read(club, ece).version,
    });
    expect(club.page("party.contact").total).toBe(1);
  });

  it("counts the days of one who asked in the first hour of a day from that day", () => {
    let now = Date.parse("2026-12-23T00:30:00+03:00");
    const club = openClub({ now: () => now });
    const can = lead(club);
    expect(can).toMatchObject({ opened_on: "2026-12-23", days: 0 });
    advance(club, can, "contacted");
    expect(read(club, can)).toMatchObject({
      days: 0,
      last_contact: "2026-12-23",
    });
    const ece = lead(club, { name: "Ece Ak", phone: "0532 111 22 34" });
    now += 3 * 86_400_000;
    expect(read(club, ece)["days"]).toBe(3);
    expect(tiles(club).waiting.map(({ detail }) => detail)).toContain(
      "Yeni, 3 gündür"
    );
  });

  it("says who has waited too long, and refuses a trial in a full lesson", () => {
    let now = Date.parse(`${TODAY}T09:00:00Z`);
    const club = openClub({ now: () => now });
    const can = lead(club);
    const of = group(club, { capacity: 1, service: service(club).id });
    club.call("enrollment.wizard.submit", {
      person: { name: "Ada" },
      service: of["service"],
      group: of.id,
      startsOn: TODAY,
    });
    expect(
      club.why("leads.trial.book", { lead: can.id, session: lesson(club, of) })
    ).toContain("Seçtiğiniz günde boş yer yok.");
    expect(read(club, can)["stage"]).toBe("new");
    expect(tiles(club).waiting).toEqual([]);
    now += 4 * 86_400_000;
    expect(
      tiles(club).waiting.filter(({ lead: whose }) => whose !== undefined)
    ).toMatchObject([
      {
        text: "Can Demir yanıt bekliyor",
        detail: "Yeni, 4 gündür",
        lead: can.id,
      },
    ]);
  });
});

describe("a lead without a phone", () => {
  it("is written; where they heard of us reads as not asked", () => {
    const club = openClub();
    const { id } = club.add("leads.opportunity", { name: "Can" });
    const lead = club.get("leads.opportunity", id);
    expect([lead["phone"] ?? null, lead["source"]]).toEqual([null, "unknown"]);
  });
});

describe("the waiting list", () => {
  const full = () => {
    let now = Date.parse(`${TODAY}T09:00:00Z`);
    const club = openClub({ now: () => now });
    const of = group(club, { capacity: 1, service: service(club).id });
    const ada = club.call<{ contact: string }>("enrollment.wizard.submit", {
      person: { name: "Ada" },
      service: of["service"],
      group: of.id,
      startsOn: TODAY,
    });
    const wait = (name: string, values = {}): Row =>
      club.add("leads.queue", {
        contact: club.person(name).id,
        group: of.id,
        requested_on: TODAY,
        priority: 0,
        ...values,
      });
    return {
      club,
      of,
      ada,
      wait,
      later: (minutes: number) => {
        now += minutes * 60_000;
      },
    };
  };
  const status = (club: Club, row: Row): unknown =>
    club.get("leads.queue", row.id)["status"];

  it("offers a freed place to the next in line, for an hour", () => {
    const { club, of, ada, wait, later } = full();
    const ece = wait("Ece");
    const can = wait("Can");
    const urgent = wait("Zeynep", { priority: 5 });
    const placeOf = (row: Row) => club.get("leads.queue", row.id)["place"];
    expect([placeOf(urgent), placeOf(ece), placeOf(can)]).toEqual([1, 2, 3]);
    expect(tiles(club).waiting).toEqual([]);
    club.call("program.member.move", {
      contact: ada.contact,
      from: of.id,
      to: null,
      on: TODAY,
      reason: "Bıraktı",
    });
    later(24 * 60);
    expect(tiles(club).waiting).toMatchObject([
      { text: "A1 Akşam: yer boşaldı", detail: "Sırada Zeynep" },
    ]);
    expect(club.call("leads.queue.offer", { entry: urgent.id })).toMatchObject({
      name: "Zeynep",
      place: "A1 Akşam",
    });
    expect(tiles(club).waiting).toEqual([]);
    expect(club.refusal("leads.queue.offer", { entry: urgent.id })).toBe(
      "WRONG_STATUS"
    );
    later(61);
    expect(status(club, urgent)).toBe("expired");
    expect(tiles(club).waiting).toMatchObject([{ detail: "Sırada Ece" }]);
    club.call("leads.queue.offer", { entry: ece.id });
    club.undo();
    expect(status(club, ece)).toBe("waiting");
    club.call("leads.queue.offer", { entry: ece.id });
    // Enrolling into the group is the answer.
    club.call("enrollment.wizard.submit", {
      person: { id: ece["contact"] },
      service: of["service"],
      group: of.id,
      startsOn: TODAY,
    });
    expect(status(club, ece)).toBe("accepted");
    club.call("leads.queue.answer", { entry: can.id, isAccepted: false });
    expect(status(club, can)).toBe("withdrawn");
    expect(
      club.refusal("leads.queue.answer", { entry: can.id, isAccepted: true })
    ).toBe("WRONG_STATUS");
    expect(
      club.page("leads.queue", { filters: { status: ["withdrawn"] } }).total
    ).toBe(1);
  });

  it("asks what is waited for; a service will do", () => {
    const { club, of, wait } = full();
    expect(
      club.refusal("leads.queue:save", {
        id: null,
        version: null,
        contact: club.person("Mert").id,
        requested_on: TODAY,
      })
    ).toBe("INVALID");
    const row = wait("Ece", { group: null, service: of["service"] });
    expect(club.call("leads.queue.offer", { entry: row.id })).toMatchObject({
      place: "İngilizce A1",
    });
    club.call("leads.queue.answer", { entry: row.id, isAccepted: true });
    expect(status(club, row)).toBe("accepted");
    club.call("leads.queue:remove", {
      id: row.id,
      version: club.get("leads.queue", row.id).version,
    });
    expect(club.refusal("leads.queue.offer", { entry: row.id })).toBe(
      "NOT_FOUND"
    );
  });
});

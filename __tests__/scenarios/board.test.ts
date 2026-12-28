import {
  callBy,
  proxyLimit,
  quorumOf,
  secondMeetingDays,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { Seat } from "@handijitcom/engine-membership-courses-and-dues";
import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Attendee = Seat & {
  readonly key: string;
  readonly name: string;
  readonly owes: boolean;
  readonly calledAt: string | null;
};
type Roll = {
  readonly rows: readonly Attendee[];
  readonly quorum: {
    readonly votes: number;
    readonly present: number;
    readonly needed: number;
    readonly shares: number;
    readonly presentShares: number;
    readonly shareless: number;
    readonly isMet: boolean;
  };
  readonly callBy: string | null;
  readonly second: string | null;
};
type Decision = {
  readonly id: string;
  readonly no: string;
  readonly followUp: string | null;
  readonly cancelReason: string | null;
};
type Closed = { readonly status: string; readonly second: string | null };

const NOWHERE = "0198f0a0-0000-7000-8000-000000000000";
const AGENDA = [{ item: "Açılış" }, { item: "İşletme projesi" }];

const rollOf = (club: Club, meeting: string): Roll =>
  club.call("board.roll", { meeting });
const meet = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("board.meeting", {
    body: "general_assembly",
    kind: "ordinary",
    date: TODAY,
    time: "19:30",
    place: "Toplantı salonu",
    agenda: AGENDA,
    ...values,
  });
const close = (
  club: Club,
  meeting: string,
  marks: readonly Record<string, unknown>[]
): Closed => club.call("board.attendance", { meeting, marks, isDone: true });
const decide = (
  club: Club,
  meeting: string,
  values: Record<string, unknown> = {}
): { id: string } =>
  club.call("board.resolution.add", {
    meeting,
    text: "İşletme projesi kabul edildi.",
    votesFor: 1,
    ...values,
  });
const book = (club: Club, query = {}): readonly Decision[] =>
  club.call<{ rows: readonly Decision[] }>("board.resolutions", query).rows;
const paper = (
  club: Club,
  output: string,
  record: string,
  params = {}
): string =>
  (
    club.engine().outputs.render({ output, record, params }) as {
      html: string;
    }
  ).html;

/** A building of flats, each with an owner and its land share. */
const building = (count: number, share: (index: number) => number | null) => {
  const club = openClub({ spec: { assembly: "share" } });
  const flats = Array.from({ length: count }, (_, index) => {
    const flat = club.add("units.unit", {
      name: String(index + 1),
      kind: "apartment",
      land_share: share(index),
    });
    const owner = club.person(`Malik ${String(index + 1).padStart(2, "0")}`, {
      role: "owner",
    });
    club.call("units.owner.change", {
      unit: flat.id,
      role: "owner",
      contact: owner.id,
      on: "2026-01-01",
    });
    return { flat: flat.id, owner: owner.id };
  });
  return { club, flats };
};
const members = (club: Club, count: number): readonly Row[] =>
  Array.from({ length: count }, (_, index) =>
    club.person(`Üye ${String(index + 1)}`, { role_member: true })
  );
const here = (key: string, proxy: string | null = null) => ({
  key,
  present: true,
  proxy,
});

describe("the rules of a meeting", () => {
  const seat = (contact: string | null, present: boolean, landShare = 10) => ({
    contact,
    unit: `${String(contact)}-${String(Math.random())}`,
    landShare,
    present,
    proxy: null,
    eligible: true,
  });
  const ask = {
    body: "general_assembly",
    basis: "share",
    round: 1,
    qualified: false,
    organMembers: 8,
  } as const;

  it("gives an owner of many flats at most a third of the votes (634, article 31)", () => {
    // One has eight flats of twelve: four votes of eight in all.
    const rows = [
      ...Array.from({ length: 8 }, () => seat("a", true)),
      seat("b", false),
      seat("c", false),
      seat("d", false),
      seat(null, false),
    ];
    expect(quorumOf(ask, rows)).toMatchObject({
      votes: 8,
      present: 4,
      needed: 5,
      isMet: false,
    });
  });

  it("asks both majorities the first time and none the second (634, article 30)", () => {
    const rows = [seat("a", true, 5), seat("b", true, 5), seat("c", false, 90)];
    expect(quorumOf(ask, rows)).toMatchObject({
      present: 2,
      needed: 2,
      isMet: false,
    });
    expect(quorumOf({ ...ask, round: 2 }, rows)).toMatchObject({
      needed: 1,
      isMet: true,
    });
    expect(
      quorumOf(
        { ...ask, round: 2 },
        rows.map((row) => ({ ...row, present: false }))
      ).isMet
    ).toBe(false);
  });

  it("asks two thirds to change the statutes, twice the organs the second time (Civil Code, article 78)", () => {
    const club = { ...ask, basis: "person" } as const;
    const rows = Array.from({ length: 30 }, (_, index) =>
      seat(String(index), index < 16)
    );
    expect(quorumOf(club, rows)).toMatchObject({ needed: 16, isMet: true });
    expect(quorumOf({ ...club, qualified: true }, rows)).toMatchObject({
      needed: 20,
      isMet: false,
    });
    expect(quorumOf({ ...club, round: 2 }, rows)).toMatchObject({
      needed: 16,
      isMet: true,
    });
  });

  it("knows the days of the second meeting and of the call", () => {
    expect(secondMeetingDays("share", "2026-12-22")).toEqual({
      from: "2026-12-29",
      to: "2027-01-06",
    });
    expect(secondMeetingDays("person", "2026-12-22").to).toBe("2027-02-20");
    const asked = {
      body: "general_assembly",
      basis: "share",
      round: 1,
    } as const;
    expect(callBy({ ...asked, kind: "ordinary" }, "2026-12-22")).toBeNull();
    expect(callBy({ ...asked, kind: "extraordinary" }, "2026-12-22")).toBe(
      "2026-12-07"
    );
    expect(
      callBy({ ...asked, basis: "person", kind: "ordinary" }, "2026-12-22")
    ).toBe("2026-12-07");
    expect([40, 41, 60, 100].map(proxyLimit)).toEqual([2, 2, 3, 5]);
  });
});

describe("a building's general assembly", () => {
  it("S13: 48 flats, 20 come and 6 by proxy: too few, then enough", () => {
    const { club, flats } = building(48, (index) => (index < 24 ? 10 : 30));
    const meeting = meet(club, { second_on: "2027-01-05" });
    expect(meeting).toMatchObject({ round: 1, status: "planned" });
    const start = rollOf(club, meeting.id);
    expect(start.quorum).toMatchObject({ votes: 48, shares: 960, present: 0 });
    // Twenty in all, six of them by a proxy: 20 of 48.
    const marks = flats
      .slice(0, 20)
      .map(({ flat }, index) =>
        here(flat, index < 6 ? `Vekil ${String(index % 3)}` : null)
      );
    // One proxy for three of 48 is over a twentieth of the votes.
    expect(
      club.why("board.attendance", {
        meeting: meeting.id,
        marks: marks.map((mark, index) =>
          index < 6 ? { ...mark, proxy: "Ali Vekil" } : mark
        ),
      })
    ).toContain("en çok 2 oya vekil");
    const first = close(club, meeting.id, marks);
    expect(first.status).toBe("no_quorum");
    expect(rollOf(club, meeting.id)).toMatchObject({
      second: first.second,
      quorum: { present: 20, needed: 25, presentShares: 200, isMet: false },
    });
    expect(paper(club, "minutes", meeting.id)).toContain(
      "toplantı yapılamamıştır"
    );
    expect(
      club.why("board.resolution.add", {
        meeting: meeting.id,
        text: "Olmaz",
        votesFor: 1,
      })
    ).toContain("çoğunluğu sağlanmış");

    const second = club.get("board.meeting", first.second as string);
    expect(second).toMatchObject({
      round: 2,
      date: "2027-01-05",
      time: "19:30",
      second_on: null,
      agenda: AGENDA,
    });
  });

  it("closes the second meeting with whoever came, and keeps its resolutions as written", () => {
    let now = Date.parse(`${TODAY}T09:00:00Z`);
    const club = openClub({ spec: { assembly: "share" }, now: () => now });
    const flat = (name: string, share: number | null): string =>
      club.add("units.unit", { name, kind: "apartment", land_share: share }).id;
    const own = (unit: string, name: string): string => {
      const { id } = club.person(name, { role_owner: true });
      club.call("units.owner.change", {
        unit,
        role: "owner",
        contact: id,
        on: "2026-01-01",
      });
      return id;
    };
    const [one, two, three] = [
      flat("1", 10),
      flat("2", null),
      flat("3", 10),
    ] as [string, string, string];
    const ada = own(one, "Ada");
    own(two, "Berk");
    const meeting = meet(club);
    expect(meeting["second_on"]).toBe("2026-12-29");
    const { rows, quorum } = rollOf(club, meeting.id);
    expect(rows.map(({ name }) => name)).toEqual([
      "Ada",
      "Berk",
      "Malik kaydı yok",
    ]);
    expect(quorum).toMatchObject({ votes: 3, shareless: 1 });
    expect(
      club.why("board.attendance", {
        meeting: meeting.id,
        marks: [here(one), here(two)],
        isDone: true,
      })
    ).toContain("1 daire için arsa payı yazılmamış");
    club.change("units.unit", club.get("units.unit", two), { land_share: 10 });
    // A flat without an owner is counted, yet nobody comes for it.
    const { status, second } = close(club, meeting.id, [
      here(one),
      here(three),
    ]);
    expect(status).toBe("no_quorum");
    expect(
      club.refusal("board.meeting:remove", {
        id: meeting.id,
        version: club.get("board.meeting", meeting.id).version,
      })
    ).toBe("CONFLICT");

    // Taken back, the second meeting goes with it.
    club.call("board.reopen", { meeting: meeting.id });
    expect(club.page("board.meeting").total).toBe(1);
    expect(club.why("board.meeting:get", second)).not.toBe("");
    const again = close(club, meeting.id, [here(one)]);
    const next = again.second as string;
    expect(
      club.why("board.attendance", {
        meeting: next,
        marks: [here(one)],
        isDone: true,
      })
    ).toContain("(29.12.2026) gelmeden");
    expect(paper(club, "meeting-call", next)).toContain(
      "bu, ikinci toplantıdır"
    );
    now = Date.parse("2026-12-29T18:00:00Z");
    expect(close(club, next, [here(one, "Eşi")]).status).toBe("held");
    expect(club.why("board.reopen", { meeting: meeting.id })).toContain(
      "İkinci toplantısı yapılmış"
    );
    // What the roll was closed with stays, whoever owns the flat later.
    club.change("units.unit", club.get("units.unit", one), { land_share: 99 });
    expect(rollOf(club, next).rows[0]).toMatchObject({
      landShare: 10,
      proxy: "Eşi",
      contact: ada,
    });

    const made = decide(club, next, { followUpOn: "2026-12-29" });
    expect(book(club)).toMatchObject([
      { no: "2026/1", followUp: "open", body: "general_assembly" },
    ]);
    expect(
      club
        .call<{ waiting: { text: string; isResolution?: true }[] }>(
          "dashboard.tiles"
        )
        .waiting.filter(({ isResolution }) => isResolution)
    ).toMatchObject([
      { text: "Genel kurul kararı 2026/1: İşletme projesi kabul edildi." },
    ]);
    const printed = paper(club, "minutes", next);
    expect(printed).toContain("ikinci kez toplanmıştır");
    expect(printed).toContain("Karar 2026/1");
    club.call("board.resolution.follow", { resolution: made.id, isDone: true });
    expect(book(club, { isOpen: true })).toEqual([]);
    club.call("board.resolution.follow", {
      resolution: made.id,
      isDone: false,
    });
    expect(book(club, { isOpen: true })).toHaveLength(1);
    // One written wrong is cancelled; its number is not given again.
    club.call("board.resolution.cancel", {
      resolution: made.id,
      reason: "Yanlış yazıldı",
    });
    expect(
      club.refusal("board.resolution.cancel", {
        resolution: made.id,
        reason: "Yine",
      })
    ).toBe("WRONG_STATUS");
    const other = decide(club, next);
    expect(book(club).map(({ no }) => no)).toEqual(["2026/2", "2026/1"]);
    expect(
      club.why("board.resolution.follow", {
        resolution: other.id,
        isDone: true,
      })
    ).toContain("takip günü yazılmamış");
    expect(club.why("board.reopen", { meeting: next })).toContain(
      "Kararı deftere yazılmış"
    );
    expect(
      club.why("board.resolution.add", {
        meeting: next,
        text: "Çok oy",
        votesFor: 2,
      })
    ).toContain("1 oy var; 2 oy yazılmış");
    const kept = paper(club, "resolution-book", "general_assembly", {
      year: "2026",
    });
    expect(kept).toContain("İPTAL EDİLDİ: Yanlış yazıldı");
    expect(kept.indexOf("2026/1")).toBeLessThan(kept.indexOf("2026/2"));
    expect(paper(club, "resolution-book", "board")).toContain(
      "Karar alınmamıştır"
    );
    expect(() => paper(club, "resolution-book", "club")).toThrow(
      "Kurulu seçin"
    );
    expect(
      club.call<{ rows: { values: Record<string, unknown> }[] }>(
        "dashboard.report.page",
        {
          id: "resolutions",
          request: { filters: {}, grouping: null, limit: 50 },
        }
      ).rows
    ).toHaveLength(2);
    expect(
      club.refusal("party.contact:remove", {
        id: ada,
        version: club.get("party.contact", ada).version,
      })
    ).toBe("BLOCKED");
    // One who was never there may go.
    const guest = club.person("Misafir");
    club.call("party.contact:remove", { id: guest.id, version: guest.version });
  });

  it("prints the call with a line to sign, the proxy's form and the roll", () => {
    const { club, flats } = building(3, () => 10);
    const meeting = meet(club, { kind: "extraordinary" });
    const call = paper(club, "meeting-call", meeting.id);
    for (const text of [
      "Olağanüstü genel kurul toplantısı",
      "İşletme projesi",
      "29.12.2026",
      "Malik 03",
      "Çağrıyı aldım",
    ])
      expect(call).toContain(text);
    expect(paper(club, "proxy-form", meeting.id)).toContain("vekil ettim");
    expect(() => paper(club, "minutes", meeting.id)).toThrow(
      "hazirun kapatılınca"
    );
    expect(paper(club, "attendance-roll", meeting.id)).not.toContain("Gelmedi");
    club.call("board.called", {
      meeting: meeting.id,
      contacts: flats.map(({ owner }) => owner),
    });
    club.call("board.called", {
      meeting: meeting.id,
      contacts: [flats[0]?.owner],
    });
    const { rows, callBy: until } = rollOf(club, meeting.id);
    expect(rows.every(({ calledAt }) => calledAt !== null)).toBe(true);
    expect(until).toBe("2026-12-07");
    // One proxy for two owners at most in a small building.
    const all = (proxy: string | null) =>
      flats.map(({ flat }) => here(flat, proxy));
    expect(
      club.why("board.attendance", {
        meeting: meeting.id,
        marks: all("Ali Vekil"),
      })
    ).toContain("en çok 2 kişiye");
    club.call("board.attendance", {
      meeting: meeting.id,
      marks: all(null).slice(0, 2),
    });
    expect(rollOf(club, meeting.id).quorum).toMatchObject({
      present: 2,
      isMet: true,
    });
    expect(close(club, meeting.id, []).status).toBe("held");
    const roll = paper(club, "attendance-roll", meeting.id);
    expect(roll).toContain("Gelmedi");
    expect(roll).toContain("Toplam 30 arsa payından 20 pay");
    expect(() =>
      club.change("board.meeting", club.get("board.meeting", meeting.id), {
        place: "Başka",
      })
    ).toThrow("hazirunu kapatılmış");
    const next = meet(club, { date: "2027-02-01" });
    expect(() =>
      club.change("board.meeting", next, { second_on: "2027-02-20" })
    ).toThrow("08.02.2027 ile 16.02.2027");
    // A flat sold since is its new owner's in what is still to come.
    const flat = flats[2]?.flat as string;
    club.call("board.attendance", { meeting: next.id, marks: [here(flat)] });
    const heir = club.person("Yeni Malik", { role_owner: true });
    club.call("units.owner.change", {
      unit: flat,
      role: "owner",
      contact: heir.id,
      on: TODAY,
    });
    club.call("board.attendance", { meeting: next.id, marks: [] });
    expect(rollOf(club, next.id).rows[2]).toMatchObject({
      name: "Yeni Malik",
      present: false,
    });
  });
});

describe("a club's meetings", () => {
  it("counts the members who may attend, each for themselves", () => {
    const club = openClub();
    const people = members(club, 5);
    club.person("Sporcu", { role_athlete: true });
    club.owe(club.accountOf(people[4]?.id as string), 50_000, TODAY);
    const meeting = meet(club, { qualified: true });
    const { rows, quorum, callBy: until } = rollOf(club, meeting.id);
    expect(rows.map(({ name, owes }) => [name, owes])).toEqual([
      ["Üye 1", false],
      ["Üye 2", false],
      ["Üye 3", false],
      ["Üye 4", false],
      ["Üye 5", true],
    ]);
    expect(quorum).toMatchObject({ votes: 5, needed: 4 });
    expect(until).toBe("2026-12-07");
    const id = (index: number): string => people[index]?.id as string;
    const without = { key: id(4), present: false, eligible: false };
    expect(
      club.why("board.attendance", {
        meeting: meeting.id,
        marks: [here(id(0), "Vekil")],
      })
    ).toContain("vekille oy kullanılmaz");
    expect(
      club.why("board.attendance", {
        meeting: meeting.id,
        marks: [{ ...without, present: true }],
      })
    ).toContain("Katılma hakkı olmayan");
    expect(() => paper(club, "proxy-form", meeting.id)).toThrow(
      "vekâletname basılmaz"
    );
    // One who left the club after the roll was first kept has no line in it any more.
    const gone = club.person("Ayrılan", { role_member: true });
    club.call("board.attendance", {
      meeting: meeting.id,
      marks: [here(gone.id)],
    });
    club.change("party.contact", gone, { role_member: false });
    expect(
      close(club, meeting.id, [here(id(0)), here(id(1)), here(id(2)), without])
        .status
    ).toBe("held");
    expect(rollOf(club, meeting.id).quorum).toMatchObject({
      votes: 4,
      needed: 3,
    });
    expect(paper(club, "attendance-roll", meeting.id)).not.toContain("Üye 5");
    // The whole of it is one step back.
    club.undo();
    expect(club.get("board.meeting", meeting.id)["status"]).toBe("planned");
  });

  it("starts a board's meeting with those of the last one", () => {
    const club = openClub();
    const [ada, can, deniz] = members(club, 3) as [Row, Row, Row];
    const first = meet(club, { body: "board", second_on: "2027-05-05" });
    expect(first["second_on"]).toBeNull();
    expect(rollOf(club, first.id).rows).toEqual([]);
    for (const { id } of [ada, can, deniz])
      club.call("board.member.add", { meeting: first.id, contact: id });
    expect(
      club.refusal("board.member.add", { meeting: first.id, contact: ada.id })
    ).toBe("CONFLICT");
    club.call("board.member.remove", { meeting: first.id, contact: deniz.id });
    expect(
      club.refusal("board.member.remove", {
        meeting: first.id,
        contact: deniz.id,
      })
    ).toBe("NOT_FOUND");
    expect(rollOf(club, first.id)).toMatchObject({
      callBy: null,
      quorum: { votes: 2, needed: 2 },
    });
    expect(paper(club, "meeting-call", first.id)).toContain(
      "Yönetim kurulu toplantısı"
    );
    // Too few: a board has no second meeting of its own.
    expect(close(club, first.id, [here(ada.id)])).toEqual({
      status: "no_quorum",
      second: null,
    });
    club.call("board.reopen", { meeting: first.id });
    expect(club.why("board.reopen", { meeting: first.id })).toContain("açık");
    close(club, first.id, [here(ada.id), here(can.id)]);
    decide(club, first.id, {
      votesFor: 2,
      text: "Uzun bir karar ".repeat(10).trim(),
      followUpOn: TODAY,
    });
    expect(
      club
        .call<{ waiting: { text: string }[] }>("dashboard.tiles")
        .waiting.some(({ text }) => text.endsWith("…"))
    ).toBe(true);
    // A board's papers name no flat, no share and no proxy.
    const sheet = paper(club, "attendance-roll", first.id);
    expect(sheet).toContain("Üye 1");
    expect(sheet).not.toContain("Arsa payı");
    // Everyone on the board signs, and nobody else.
    const signs = paper(club, "minutes", first.id).match(
      /hd-sign__title">[^<]*/gu
    );
    expect(signs?.[0]).toContain("Başkan");
    expect(signs).toHaveLength(rollOf(club, first.id).rows.length);
    expect(book(club, { meeting: first.id })).toMatchObject([{ no: "2026/1" }]);
    expect(book(club, { search: "yok böyle" })).toEqual([]);

    const next = meet(club, { body: "board", date: "2027-01-05" });
    expect(rollOf(club, next.id).rows.map(({ name }) => name)).toEqual([
      "Üye 1",
      "Üye 2",
    ]);
    expect(() =>
      club.change("board.meeting", next, { body: "general_assembly" })
    ).toThrow("Kurul sonradan değişmez");
    expect(club.change("board.meeting", next, { place: "Ofis" })).toMatchObject(
      { place: "Ofis", round: 1 }
    );
    club.call("board.called", { meeting: next.id, contacts: [ada.id] });
    club.call("board.cancel", { meeting: next.id });
    expect(club.why("board.cancel", { meeting: next.id })).toContain(
      "iptal edilmiş"
    );
    expect(
      club
        .page("board.meeting", { filters: { status: ["cancelled"] } })
        .rows.map(({ id }) => id)
    ).toEqual([next.id]);
    expect(
      club.page("board.meeting", { filters: { body: ["board"] } }).total
    ).toBe(2);
    club.call("board.meeting:remove", {
      id: next.id,
      version: club.get("board.meeting", next.id).version,
    });
    expect(club.page("board.meeting").total).toBe(1);
    const assembly = meet(club, { date: "2027-03-01" });
    expect(
      club.why("board.member.add", { meeting: assembly.id, contact: ada.id })
    ).toContain("kayıtlardan gelir");
    expect(club.refusal("board.roll", { meeting: NOWHERE })).toBe("NOT_FOUND");
    expect(
      club.refusal("board.resolution.follow", {
        resolution: NOWHERE,
        isDone: true,
      })
    ).toBe("NOT_FOUND");
  });
});

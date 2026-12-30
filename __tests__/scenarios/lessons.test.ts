import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Lesson = {
  readonly id: string;
  readonly version: number;
  readonly startsAt: string;
  readonly status: string;
  readonly people: number;
  readonly instructorName: string | null;
  readonly roomName: string | null;
};
type Person = {
  readonly contact: string;
  readonly name: string;
  readonly status: string | null;
  readonly remaining: number | null;
  readonly isMakeup: boolean;
  readonly isShort: boolean;
};
type List = { readonly people: readonly Person[] };
type Enrolled = { enrollment: string; contact: string };

/** A group with a service of eight lessons, its teacher and its room. */
const course = (
  club: Club,
  {
    group: groupValues = {},
    ...values
  }: Record<string, unknown> & { group?: Record<string, unknown> } = {}
) => {
  const service = club.add("catalog.service", {
    name: "İngilizce A1",
    kind: "term_course",
    price: 800_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "once",
    entitlement_unit: "session",
    entitlement_amount: 8,
    cancel_window_min: 360,
    ...values,
  });
  const teacher = club.add("staff.employee", {
    name: "Deniz Ak",
    title: "Öğretmen",
  });
  const group = club.add("program.group", {
    name: "A1 Akşam",
    service: service.id,
    instructor: teacher.id,
    ...groupValues,
  });
  return { service, group, teacher };
};
const enrol = (
  club: Club,
  { service, group }: { service: Row; group: Row },
  name: string,
  values: Record<string, unknown> = {}
): Enrolled =>
  club.call("enrollment.wizard.submit", {
    person: { name },
    service: service.id,
    group: group.id,
    startsOn: "2026-12-01",
    isSure: true,
    ...values,
  });
const lesson = (
  club: Club,
  group: Row,
  startsAt: string,
  values: Record<string, unknown> = {}
): string =>
  club.call<{ id: string }>("schedule.session.save", {
    group: group.id,
    startsAt,
    duration: 90,
    ...values,
  }).id;
const board = (club: Club, values: Record<string, unknown> = {}): Lesson[] =>
  club.call("schedule.board", {
    from: "2026-12-01",
    to: "2027-01-31",
    ...values,
  });
const list = (club: Club, session: string): readonly Person[] =>
  club.call<List>("attendance.list", { session }).people;
const mark = (
  club: Club,
  session: string,
  contact: string,
  status: string
): Person =>
  club
    .call<List>("attendance.mark", { session, contact, status })
    .people.find((row) => row.contact === contact) as Person;

describe("the lesson plan", () => {
  it("writes a group's weeks, says what clashes and is taken back whole", () => {
    const club = openClub();
    const { group, teacher } = course(club);
    const plan = {
      group: group.id,
      from: "2026-12-21",
      until: "2027-01-10",
      slots: [
        { weekday: 2, startsAt: "18:00", duration: 90 },
        { weekday: 4, startsAt: "18:00", duration: 90 },
        { weekday: 6, startsAt: "10:00", duration: 60 },
      ],
    };
    expect(club.call("schedule.series.preview", plan)).toMatchObject({
      count: 9,
      clashes: [],
    });
    expect(club.call("schedule.series.create", plan)).toEqual({ count: 9 });
    expect(board(club)).toHaveLength(9);
    expect(board(club)[0]).toMatchObject({
      title: "A1 Akşam",
      startsAt: "2026-12-22T18:00",
      endsAt: "2026-12-22T19:30",
      instructor: teacher.id,
      instructorName: "Deniz Ak",
      room: null,
      isClosed: false,
    });
    expect(board(club, { instructor: teacher.id })).toHaveLength(9);
    expect(board(club, { room: teacher.id })).toHaveLength(0);

    // The teacher cannot be in two lessons (rule 9), but with a reason.
    const other = club.add("program.group", {
      name: "B1",
      instructor: teacher.id,
    });
    const second = {
      ...plan,
      group: other.id,
      slots: [{ weekday: 2, startsAt: "19:00", duration: 60 }],
    };
    expect(club.call("schedule.series.preview", second)).toMatchObject({
      count: 3,
      clashes: [
        { startsAt: "2026-12-22T19:00", text: "Deniz Ak: A1 Akşam" },
        { startsAt: "2026-12-29T19:00" },
        { startsAt: "2027-01-05T19:00" },
      ],
    });
    expect(club.refusal("schedule.series.create", second)).toBeDefined();
    club.call("schedule.series.create", { ...second, reason: "Birlikte ders" });
    // The second plan, the other group and the first plan.
    for (let step = 0; step < 3; step += 1) club.undo();
    expect(board(club)).toHaveLength(0);
    // What the lessons held is free again.
    expect(
      club.call("schedule.series.preview", {
        ...second,
        group: group.id,
        slots: plan.slots,
      })
    ).toMatchObject({ count: 9, clashes: [] });
  });

  it("works the lessons' places out anew only when a lesson is taken back", () => {
    const club = openClub();
    const { group } = course(club);
    club.call("schedule.series.create", {
      group: group.id,
      from: "2026-12-21",
      until: "2027-01-10",
      slots: [{ weekday: 2, startsAt: "19:00", duration: 60 }],
    });
    const { db } = club.engine().data;
    const titles = (): unknown =>
      db.prepare("SELECT DISTINCT title FROM scheduling_allocation").all();
    // A mark on the worked out rows: it stays until they are written anew.
    db.exec("UPDATE scheduling_allocation SET title = 'işaret'");
    club.person("Ece Kaya");
    club.undo();
    expect(titles()).toEqual([{ title: "işaret" }]);
    club.call("schedule.session.save", {
      group: group.id,
      startsAt: "2027-02-02T19:00",
      duration: 60,
    });
    club.undo();
    expect(titles()).not.toContainEqual({ title: "işaret" });
  });

  it("ends a group's weeks from a day, moves one lesson and refuses what cannot be", () => {
    const club = openClub();
    const { group } = course(club);
    const room = club.add("units.unit", {
      name: "Derslik 1",
      kind: "classroom",
    });
    club.call("schedule.series.create", {
      group: group.id,
      from: "2026-12-21",
      until: "2027-01-10",
      slots: [{ weekday: 3, startsAt: "18:00", duration: 90 }],
    });
    const [first] = board(club) as [Lesson];
    club.call("schedule.session.save", {
      id: first.id,
      version: first.version,
      group: group.id,
      startsAt: "2026-12-24T17:00",
      duration: 60,
      instructor: null,
      room: room.id,
    });
    expect(board(club, { group: group.id })[0]).toMatchObject({
      startsAt: "2026-12-24T17:00",
      instructor: null,
      roomName: "Derslik 1",
    });
    expect(
      club.call("schedule.series.end", { group: group.id, from: "2026-12-28" })
    ).toEqual({ count: 2 });
    expect(board(club)).toHaveLength(1);
    const why = (values: Record<string, unknown>) =>
      club.why("schedule.series.create", {
        group: group.id,
        from: "2026-12-21",
        until: "2026-12-22",
        slots: [{ weekday: 3, startsAt: "18:00", duration: 90 }],
        ...values,
      });
    expect(why({})).toContain("Bu günlerde ders oluşmuyor.");
    expect(why({ until: "2026-12-01" })).toContain("Bitiş başlangıçtan önce");
    expect(why({ group: "yok" })).toContain("Grup bulunamadı");
    expect(why({ instructor: "yok" })).toContain("Kayıt bulunamadı");
  });

  it("closes no roll before its lesson starts: nobody has come yet", () => {
    const club = openClub();
    const made = course(club);
    enrol(club, made, "Ada");
    const tonight = lesson(club, made.group, `${TODAY}T18:00`);
    expect(club.why("attendance.close", { session: tonight })).toContain(
      "Başlamayan dersin"
    );
  });

  it("takes a cancelled lesson back; asks where its hours were given away", () => {
    const club = openClub();
    const made = course(club);
    const coming = lesson(club, made.group, "2026-12-23T18:00");
    const back = { session: coming };
    expect(club.refusal("schedule.session.reopen", back)).toBe("WRONG_STATUS");
    const statusOf = (): unknown =>
      club.read(
        "SELECT status FROM scheduling_session WHERE id = ?",
        coming
      )[0];
    const cancel = (): void => {
      club.call("schedule.session.cancel", { session: coming, reason: "Kar" });
    };
    cancel();
    expect(statusOf()).toEqual({ status: "cancelled" });
    club.call("schedule.session.reopen", back);
    expect(statusOf()).toEqual({ status: "planned" });
    cancel();
    lesson(club, made.group, "2026-12-23T18:00");
    expect(club.refusal("schedule.session.reopen", back)).toBe("CONFLICT");
    club.call("schedule.session.reopen", { ...back, isSure: true });
    expect(statusOf()).toEqual({ status: "planned" });
  });

  it("calls a lesson off and says whom to tell; a taken one stays", () => {
    const club = openClub();
    const made = course(club);
    const ada = enrol(club, made, "Ada");
    const coming = lesson(club, made.group, "2026-12-23T18:00");
    expect(
      club.call("schedule.session.cancel", {
        session: coming,
        reason: "Öğretmen hasta",
      })
    ).toMatchObject({ people: [{ person: "Ada" }] });
    expect(club.refusal("attendance.close", { session: coming })).toBe(
      "WRONG_STATUS"
    );
    expect(
      club.refusal("schedule.session.save", {
        id: coming,
        version: 2,
        group: made.group.id,
        startsAt: "2026-12-24T18:00",
        duration: 90,
      })
    ).toBe("WRONG_STATUS");
    const taken = lesson(club, made.group, "2026-12-21T18:00");
    mark(club, taken, ada.contact, "present");
    const off = { session: taken, reason: "x" };
    expect(club.refusal("schedule.session.cancel", off)).toBe("WRONG_STATUS");
    expect(
      club.refusal("schedule.session.cancel", { ...off, session: "yok" })
    ).toBe("NOT_FOUND");
  });
});

describe("a series put right from one of its lessons", () => {
  const written = () => {
    const club = openClub();
    const made = course(club, { group: { capacity: 2 } });
    club.call("schedule.series.create", {
      group: made.group.id,
      from: "2026-12-21",
      until: "2027-01-17",
      slots: [
        { weekday: 2, startsAt: "18:00", duration: 90 },
        { weekday: 4, startsAt: "18:00", duration: 90 },
      ],
    });
    return { club, ...made };
  };
  const starts = (club: Club) => board(club).map(({ startsAt }) => startsAt);
  const change = (club: Club, group: Row, at: string, startsAt: string) => {
    const { id, version } = board(club).find(
      (each) => each.startsAt === at
    ) as Lesson;
    return { id, version, group: group.id, startsAt, duration: 60 };
  };

  it("moves the same weekday's later lessons, forwards and back, and is taken back in one step", () => {
    const { club, group } = written();
    const before = starts(club);
    expect(before).toHaveLength(8);
    // A week on, each lands where the next one was.
    const later = change(club, group, "2026-12-29T18:00", "2027-01-05T18:00");
    expect(club.call("schedule.following.save", later)).toEqual({ count: 3 });
    expect(starts(club).filter((at) => at.startsWith("2027-01-19"))).toEqual([
      "2027-01-19T18:00",
    ]);
    club.undo();
    expect(starts(club)).toEqual(before);
    const earlier = {
      ...change(club, group, "2026-12-29T18:00", "2026-12-28T17:00"),
      version: undefined,
    };
    club.call("schedule.following.save", earlier);
    expect(starts(club)).toEqual([
      "2026-12-22T18:00",
      "2026-12-24T18:00",
      "2026-12-28T17:00",
      "2026-12-31T18:00",
      "2027-01-04T17:00",
      "2027-01-07T18:00",
      "2027-01-11T17:00",
      "2027-01-14T18:00",
    ]);
  });

  it("removes a lesson and the later ones but those with somebody in", () => {
    const { club, group } = written();
    const at = (startsAt: string) =>
      (board(club).find((each) => each.startsAt === startsAt) as Lesson).id;
    const guest = club.person("Ece Su");
    const kept = at("2027-01-07T18:00");
    club.call("schedule.book", { session: kept, contact: guest.id });
    expect(
      club.call("schedule.following.remove", {
        session: at("2026-12-29T18:00"),
      })
    ).toEqual({ count: 5, kept: 1 });
    expect(starts(club)).toEqual([
      "2026-12-22T18:00",
      "2026-12-24T18:00",
      "2027-01-07T18:00",
    ]);
    expect(club.why("schedule.following.remove", { session: kept })).toContain(
      "Kaldırılacak ders yok"
    );
    const off = change(club, group, "2026-12-22T18:00", "2026-12-23T18:00");
    club.call("schedule.session.cancel", { session: off.id, reason: "" });
    expect(club.refusal("schedule.following.save", off)).toBe("WRONG_STATUS");
  });

  it("gives the lessons to come the places their group is given", () => {
    const { club, group } = written();
    const capacities = () =>
      club
        .engine()
        .data.db.prepare(
          "SELECT DISTINCT capacity FROM scheduling_session WHERE deleted_at IS NULL"
        )
        .all();
    expect(capacities()).toEqual([{ capacity: 2 }]);
    club.call("program.group:save", {
      id: group.id,
      version: group.version,
      capacity: 5,
    });
    expect(capacities()).toEqual([{ capacity: 5 }]);
    expect(board(club)[0]?.instructorName).toBe("Deniz Ak");
    club.undo();
    expect(capacities()).toEqual([{ capacity: 2 }]);
  });
});

describe("a roll opened again", () => {
  it("takes back what the closing wrote and leaves what was marked by hand", () => {
    const club = openClub();
    const made = course(club);
    const ada = enrol(club, made, "Ada");
    const ege = enrol(club, made, "Ege");
    const guest = club.person("Ece Su");
    const id = lesson(club, made.group, "2026-12-21T18:00");
    club.call("schedule.book", { session: id, contact: guest.id });
    mark(club, id, ege.contact, "absent");
    const rights = () =>
      Object.fromEntries(
        list(club, id).map(({ name, status, remaining }) => [
          name,
          [status, remaining],
        ])
      );
    const before = rights();
    expect(club.why("attendance.reopen", { session: id })).toContain(
      "zaten açık"
    );
    club.call("attendance.close", { session: id });
    expect(rights()).toMatchObject({
      Ada: ["present", 7],
      "Ece Su": ["present", null],
    });
    club.call("attendance.reopen", { session: id });
    expect(rights()).toEqual(before);
    expect(mark(club, id, ada.contact, "excused").remaining).toBe(8);
    club.call("attendance.close", { session: id });
    expect(rights()["Ada"]).toEqual(["excused", 8]);
  });

  it("calls one who stays away once, however often the roll is closed", () => {
    const club = openClub();
    const made = course(club);
    const { contact } = enrol(club, made, "Ada");
    const ids = ["01", "03", "08"].map((day) =>
      lesson(club, made.group, `2026-12-${day}T18:00`)
    );
    for (const id of ids) {
      mark(club, id, contact, "absent");
      club.call("attendance.close", { session: id });
    }
    const tasks = () =>
      club
        .engine()
        .data.db.prepare(
          "SELECT COUNT(*) AS count FROM reminder_task WHERE title LIKE '%kez gelmedi%'"
        )
        .get();
    const once = tasks();
    const last = ids[2] as string;
    club.call("attendance.reopen", { session: last });
    club.call("attendance.close", { session: last });
    expect(tasks()).toEqual(once);
  });
});

describe("a full lesson", () => {
  it("asks first, seats all the same or puts in line, and seats one of the line", () => {
    const club = openClub();
    const made = course(club, { group: { capacity: 1 } });
    enrol(club, made, "Ada");
    const id = lesson(club, made.group, "2026-12-23T18:00");
    const guest = club.person("Ece Su");
    const book = { session: id, contact: guest.id };
    expect(club.why("schedule.book", { ...book, whenFull: "ask" })).toContain(
      "dolu (1 kişilik)"
    );
    const line = () =>
      club
        .call<{ inLine: { name: string }[] }>("attendance.list", {
          session: id,
        })
        .inLine.map(({ name }) => name);
    expect(line()).toEqual([]);
    expect(club.call("schedule.book", book)).toEqual({ status: "waiting" });
    expect(club.call("schedule.book", book)).toEqual({ status: "waiting" });
    expect(line()).toEqual(["Ece Su"]);
    expect(
      club.call("schedule.book", { ...book, whenFull: "seat" })
    ).toMatchObject({ status: "enrolled" });
    expect(line()).toEqual([]);
    expect(list(club, id).map(({ name }) => name)).toEqual(["Ada", "Ece Su"]);
  });
});

describe("attendance", () => {
  it("S02: eight rights, five lessons, an excuse, a late no and a makeup leave two", () => {
    const club = openClub();
    const made = course(club);
    const { contact } = enrol(club, made, "Ada");
    const days = [1, 3, 8, 10, 15];
    for (const day of days) {
      const id = lesson(
        club,
        made.group,
        `2026-12-${String(day).padStart(2, "0")}T18:00`
      );
      club.call("attendance.close", { session: id });
    }
    const excused = lesson(club, made.group, "2026-12-17T18:00");
    expect(mark(club, excused, contact, "excused").remaining).toBe(3);
    // Told an hour before a lesson whose service wants six: the right is gone.
    const late = lesson(club, made.group, "2026-12-22T13:00");
    expect(club.call("attendance.sayNo", { session: late, contact })).toEqual({
      status: "cancelled_late",
    });
    expect(list(club, late)[0]).toMatchObject({ remaining: 2 });
    // The excused lesson is made up in another group's: it takes no second right.
    const other = club.add("program.group", { name: "A1 Hafta sonu" });
    const makeup = lesson(club, other, "2026-12-19T10:00");
    const [open, ...more] = club.call<{ id: string; contact: string }[]>(
      "attendance.makeups"
    ) as [{ id: string; contact: string }];
    expect(more).toEqual([]);
    expect(open.contact).toBe(contact);
    club.call("attendance.makeup.assign", { makeup: open.id, session: makeup });
    expect(club.call("attendance.makeups")).toEqual([]);
    expect(mark(club, makeup, contact, "present")).toMatchObject({
      isMakeup: true,
    });
    expect(list(club, late)[0]).toMatchObject({ remaining: 2 });
    // Its makeup given, the excused lesson is no longer corrected.
    expect(
      club.why("attendance.mark", {
        session: excused,
        contact,
        status: "present",
      })
    ).toContain("telafisi verilmiş");
    expect(
      club.call("attendance.history", { contact, limit: 3 })
    ).toMatchObject({
      total: 8,
      rows: [
        { status: "cancelled_late" },
        { status: "present", isMakeup: true, lesson: "A1 Hafta sonu" },
        { status: "excused" },
      ],
    });
  });

  it("gives the right back when a mark is corrected, and closes the makeup it opened", () => {
    const club = openClub();
    const made = course(club);
    const { contact } = enrol(club, made, "Ada");
    const id = lesson(club, made.group, "2026-12-21T18:00");
    expect(mark(club, id, contact, "present").remaining).toBe(7);
    expect(mark(club, id, contact, "late").remaining).toBe(7);
    expect(mark(club, id, contact, "excused").remaining).toBe(8);
    expect(club.call("attendance.makeups")).toHaveLength(1);
    expect(mark(club, id, contact, "present").remaining).toBe(7);
    expect(club.call("attendance.makeups")).toHaveLength(0);
  });

  it("takes minutes where the right is minutes", () => {
    const club = openClub();
    const made = course(club, {
      entitlement_unit: "minute",
      entitlement_amount: 200,
    });
    const { contact } = enrol(club, made, "Ada");
    const ids = ["01", "03", "08"].map((day) =>
      lesson(club, made.group, `2026-12-${day}T18:00`)
    ) as [string, string, string];
    expect(mark(club, ids[0], contact, "present").remaining).toBe(110);
    expect(mark(club, ids[1], contact, "present").remaining).toBe(20);
    // Twenty minutes do not pay for ninety: the mark stands and nothing is taken.
    expect(mark(club, ids[2], contact, "present")).toMatchObject({
      remaining: 20,
      isShort: true,
    });
  });

  it("lets a lesson without a right stand, and takes it when more are bought", () => {
    const club = openClub();
    const made = course(club, { entitlement_amount: 1 });
    const { contact, enrollment } = enrol(club, made, "Ada");
    const ids = ["01", "03"].map((day) =>
      lesson(club, made.group, `2026-12-${day}T18:00`)
    ) as [string, string];
    mark(club, ids[0], contact, "present");
    expect(mark(club, ids[1], contact, "present").isShort).toBe(true);
    club.call("enrollment.addEntitlement", { enrollment, units: 4 });
    expect(list(club, ids[1])[0]).toMatchObject({
      isShort: false,
      remaining: 3,
    });
  });

  it("asks only for the roll of a lesson that is over", () => {
    // It is noon.
    const club = openClub();
    const { group } = course(club);
    const [done, running, ahead] = ["09:00", "11:00", "17:00"].map((hour) =>
      lesson(club, group, `2026-12-22T${hour}`)
    ) as [string, string, string];
    const phases = { [done]: "over", [running]: "running", [ahead]: "ahead" };
    expect(club.call("attendance.sessions", { view: "today" })).toMatchObject({
      total: 3,
      rows: [done, running, ahead].map((id) => ({ id, phase: phases[id] })),
    });
    expect(
      club.call("attendance.sessions", { view: "unclosed" })
    ).toMatchObject({ total: 1, rows: [{ id: done }] });
    for (const [id, phase] of Object.entries(phases)) {
      expect(club.call("attendance.list", { session: id })).toMatchObject({
        lesson: { phase },
      });
      expect(board(club).find((each) => each.id === id)).toMatchObject({
        phase,
      });
    }
  });

  it("closes a lesson when everyone is marked, and calls who stayed away three times", () => {
    const club = openClub();
    const made = course(club);
    const ada = enrol(club, made, "Ada");
    enrol(club, made, "Can");
    const ids = ["17", "18", "21"].map((day) =>
      lesson(club, made.group, `2026-12-${day}T18:00`)
    );
    expect(
      club.call("attendance.sessions", { view: "unclosed" })
    ).toMatchObject({ total: 3 });
    for (const id of ids) {
      mark(club, id, ada.contact, "absent");
      // Who has no mark came; the one marked away stays so.
      expect(club.call("attendance.close", { session: id })).toMatchObject({
        came: 1,
        lesson: { closedAt: expect.any(String) as string },
        people: [
          { name: "Ada", status: "absent" },
          { name: "Can", status: "present" },
        ],
      });
    }
    const tasks = club.read<{ title: string }>(
      "SELECT title FROM reminder_task WHERE title LIKE 'Ada%'"
    );
    expect(tasks).toEqual([{ title: "Ada 3 kez gelmedi; arayın" }]);
    expect(
      club.call("attendance.sessions", { view: "unclosed" })
    ).toMatchObject({ total: 0 });
    expect(
      club.call("attendance.sessions", { view: "all", search: "akşam" })
    ).toMatchObject({
      total: 3,
      rows: ["21", "18", "17"].map((day) => ({
        startsAt: `2026-12-${day}T18:00`,
        came: 1,
        away: 1,
        isClosed: true,
      })),
    });
    expect(club.call("attendance.sessions", {})).toMatchObject({ total: 0 });
  });

  it("marks only who will not come on a coming day, and a frozen person not at all", () => {
    const club = openClub();
    const made = course(club, {
      freeze_allowance_days: 60,
      freeze_allowance_count: 1,
    });
    const { contact, enrollment } = enrol(club, made, "Ada");
    const coming = lesson(club, made.group, "2026-12-29T18:00");
    const come = { session: coming, contact, status: "present" };
    expect(club.refusal("attendance.mark", come)).toBe("WRONG_STATUS");
    expect(mark(club, coming, contact, "sick").status).toBe("sick");
    club.call("enrollment.freeze", {
      enrollment,
      startsOn: "2026-12-20",
      endsOn: "2027-01-05",
      reason: "Tatil",
    });
    const today = lesson(club, made.group, "2026-12-21T18:00");
    expect(club.why("attendance.mark", { ...come, session: today })).toContain(
      "Ada dondurulmuş"
    );
    // Nobody waits for a mark: the lesson closes.
    club.call("attendance.close", { session: today });
    expect(club.refusal("attendance.list", { session: "yok" })).toBe(
      "NOT_FOUND"
    );
    expect(
      club.refusal("attendance.mark", {
        ...come,
        session: today,
        contact: "yok",
      })
    ).toBe("NOT_FOUND");
  });

  it("keeps the seats of a lesson: a guest waits for the one who will not come", () => {
    const club = openClub();
    const made = course(club, { group: { capacity: 2 } });
    const ada = enrol(club, made, "Ada");
    enrol(club, made, "Can");
    const id = lesson(club, made.group, "2026-12-29T18:00");
    const guest = club.person("Ece").id;
    expect(
      club.call("schedule.book", { session: id, contact: guest })
    ).toMatchObject({ status: "waiting" });
    expect(list(club, id)).toHaveLength(2);
    expect(
      club.call("attendance.sayNo", { session: id, contact: ada.contact })
    ).toEqual({ status: "cancelled_on_time" });
    expect(
      club.read(
        "SELECT status FROM scheduling_attendance WHERE contact_id = ?",
        guest
      )
    ).toEqual([{ status: "offered" }]);
    // A full lesson gives no place to a makeup.
    const missed = lesson(club, made.group, "2026-12-21T18:00");
    mark(club, missed, ada.contact, "excused");
    const [makeup] = club.call<{ id: string }[]>("attendance.makeups") as [
      { id: string },
    ];
    const small = club.add("program.group", { name: "Küçük", capacity: 1 });
    enrol(club, { ...made, group: small }, "Naz");
    const full = lesson(club, small, "2026-12-30T18:00");
    const assign = { makeup: makeup.id, session: full };
    expect(club.why("attendance.makeup.assign", assign)).toContain(
      "boş yer yok"
    );
    expect(club.call("attendance.makeups")).toHaveLength(1);
  });

  it("prints a group's list and takes its marks back in one go", () => {
    const club = openClub();
    const made = course(club);
    const people = ["Ada", "Can"].map((name) => enrol(club, made, name));
    const ids = ["15", "17"].map((day) =>
      lesson(club, made.group, `2026-12-${day}T18:00`)
    );
    const asked = {
      group: made.group.id,
      from: "2026-12-14",
      to: "2026-12-20",
    };
    expect(club.call("attendance.sheet", asked)).toMatchObject({
      name: "A1 Akşam",
      sessions: [{ id: ids[0], isClosed: false }, { id: ids[1] }],
      people: [
        { name: "Ada", marks: { [ids[0] as string]: null } },
        { name: "Can" },
      ],
    });
    const paper = (output: string, record: string, params = {}): string =>
      club
        .call<{ html: string }>("outputs.render", { output, record, params })
        .html.replace(/\s+/g, " ");
    const absent = club.person("Efe").id;
    club.call("schedule.book", { session: ids[1], contact: absent });
    mark(club, ids[1] as string, absent, "absent");
    const sheet = paper("attendance-sheet", made.group.id, asked);
    expect(sheet).toContain("15.12<br>18:00");
    expect(sheet).toContain(
      '<td>Efe</td><td class="hd-center">–</td><td class="hd-center">Y</td>'
    );
    expect(sheet).toContain("+: Geldi · G: Geç geldi · Y: Gelmedi");
    const week = paper("timetable", "2026-12-14", { group: made.group.id });
    expect(week).toContain("14.12.2026 – 20.12.2026");
    expect(week).toContain(
      "<strong>18:00–19:30</strong><br>A1 Akşam<br>Deniz Ak"
    );
    expect(paper("timetable", "2026-12-14", {})).toContain("A1 Akşam");
    const marks = ids.flatMap((session) =>
      people.map(({ contact }) => ({ session, contact, status: "present" }))
    );
    expect(
      club.call("attendance.sheet.enter", { marks: marks.slice(0, 3) })
    ).toEqual({ marked: 3, closed: 1 });
    expect(
      club.call("attendance.sheet.enter", { marks, isClosing: false })
    ).toEqual({ marked: 4, closed: 0 });
    expect(club.call("attendance.sheet.enter", { marks })).toEqual({
      marked: 4,
      closed: 1,
    });
    expect(list(club, ids[0] as string)[0]).toMatchObject({ remaining: 6 });
    const why = (values: Record<string, unknown>) =>
      club.why("attendance.sheet", { ...asked, ...values });
    expect(why({ group: "yok" })).toContain("Grup bulunamadı.");
    expect(why({ from: "2026-11-01", to: "2026-11-30" })).toContain("ders yok");
    for (let day = 1; day <= 30; day += 1)
      lesson(club, made.group, `2027-01-${String(day).padStart(2, "0")}T10:00`);
    expect(why({ from: "2026-12-01", to: "2027-01-31" })).toContain(
      "en çok 31 ders"
    );
  });

  it("tells Bugün the lessons whose list is not closed a quarter after their end", () => {
    const club = openClub();
    const { group } = course(club);
    lesson(club, group, "2026-12-22T10:00", { duration: 60 });
    // Ended at 11:50; it is twelve now.
    lesson(club, group, "2026-12-22T11:10", { duration: 40 });
    const waiting = club.engine().hooks.waiting.flatMap((ask) => ask());
    expect(waiting).toMatchObject([
      {
        text: "A1 Akşam yoklaması kapanmadı",
        detail: "22.12 10:00",
      },
    ]);
    expect(TODAY).toBe("2026-12-22");
  });

  it("writes everyone else as come at its close, and a wrong one is put right after it", () => {
    const club = openClub();
    const made = course(club);
    const ada = enrol(club, made, "Ada");
    const can = enrol(club, made, "Can");
    const id = lesson(club, made.group, "2026-12-21T18:00");
    mark(club, id, ada.contact, "absent");
    const people = (): readonly { name: string; remaining: number }[] =>
      club.call<{ people: { name: string; remaining: number }[] }>(
        "attendance.list",
        { session: id }
      ).people;
    const before = people()[1]?.remaining as number;
    club.call("attendance.close", { session: id });
    expect(people()[1]?.remaining).toBe(before - 1);
    expect(mark(club, id, can.contact, "excused").remaining).toBe(before);
    // Two away with leave in one lesson: each has a makeup of their own.
    mark(club, id, ada.contact, "excused");
    expect(
      club.call<readonly { name: string }[]>("attendance.makeups")
    ).toMatchObject([{ name: "Ada" }, { name: "Can" }]);
  });

  it("stays as it was once its period is closed, by any way", () => {
    const club = openClub();
    const period = club.add("program.period", {
      name: "2026 Güz",
      kind: "term",
      starts_on: "2026-09-01",
      ends_on: "2026-12-21",
    });
    const made = course(club, { group: { period: period.id } });
    const { contact } = enrol(club, made, "Ada");
    const id = lesson(club, made.group, "2026-12-21T18:00");
    club.call("attendance.mark", { session: id, contact, status: "present" });
    club
      .engine()
      .data.db.exec(
        `UPDATE membership_period SET closed_at = '2026-12-22T00:00:00.000Z' WHERE id = '${period.id}'`
      );
    const locked = (channel: string, input: unknown) =>
      expect(club.refusal(channel, input)).toBe("PERIOD_LOCKED");
    locked("attendance.mark", { session: id, contact, status: "absent" });
    locked("attendance.close", { session: id });
    locked("schedule.session.save", {
      group: made.group.id,
      startsAt: "2026-12-21T10:00",
      duration: 60,
    });
    locked("schedule.series.create", {
      group: made.group.id,
      from: "2026-12-14",
      until: "2026-12-21",
      slots: [{ weekday: 1, startsAt: "10:00", duration: 60 }],
    });
  });
});

describe("days away", () => {
  type Absence = { id: string; name: string; lessons: number };
  const absences = (club: Club) =>
    club.call<Absence[]>("schedule.absence.list", {});

  it("says which lessons are left and gives them to someone else", () => {
    const club = openClub();
    const { group, teacher } = course(club);
    const [monday, tuesday] = [
      "2026-12-28T18:00",
      "2026-12-29T18:00",
      "2026-12-31T18:00",
    ].map((at) => lesson(club, group, at)) as [string, string, string];
    const away = club.call<Absence>("schedule.absence.save", {
      staff: teacher.id,
      from: "2026-12-28",
      to: "2026-12-29",
      note: "Rapor",
    });
    expect(away).toMatchObject({
      name: "Deniz Ak",
      from: "2026-12-28",
      to: "2026-12-29",
      start: null,
      note: "Rapor",
      lessons: 2,
    });
    // A lesson is not written on such a day without a reason.
    const more = {
      group: group.id,
      startsAt: "2026-12-29T10:00",
      duration: 60,
    };
    expect(club.why("schedule.session.save", more)).toContain("uygun değil");

    const other = club.add("staff.employee", {
      name: "Ece Su",
      title: "Öğretmen",
    });
    const cover = { id: away.id, instructor: other.id };
    expect(
      club.call("schedule.absence.cover", { ...cover, lessons: [monday] })
    ).toEqual({ count: 1 });
    expect(board(club).map(({ instructorName }) => instructorName)).toEqual([
      "Ece Su",
      "Deniz Ak",
      "Deniz Ak",
    ]);
    expect(
      club
        .call<Lesson[]>("schedule.absence.lessons", { id: away.id })
        .map(({ id }) => id)
    ).toEqual([tuesday]);
    // What is already given is not given again.
    expect(
      club.refusal("schedule.absence.cover", { ...cover, lessons: [monday] })
    ).toBe("WRONG_STATUS");
    club.undo();
    expect(absences(club)[0]?.lessons).toBe(2);

    // Someone who is away themselves takes a lesson with a reason only.
    club.call("schedule.absence.save", {
      staff: other.id,
      from: "2026-12-28",
      to: "2026-12-28",
    });
    const both = { ...cover, lessons: [monday, tuesday] };
    expect(club.refusal("schedule.absence.cover", both)).toBe("CONFLICT");
    expect(absences(club).map(({ lessons }) => lessons)).toEqual([2, 0]);
    club.call("schedule.absence.cover", { ...both, reason: "Geldi" });
    // The lessons that are theirs now fall in their own leave.
    expect(absences(club).map(({ lessons }) => lessons)).toEqual([0, 1]);
  });

  it("is of some hours, is changed and taken back, and never overlaps", () => {
    const club = openClub();
    const { group, teacher } = course(club);
    lesson(club, group, "2026-12-28T18:00");
    const day = { staff: teacher.id, from: "2026-12-28", to: "2026-12-28" };
    const morning = club.call<Absence>("schedule.absence.save", {
      ...day,
      start: "09:00",
      end: "12:00",
    });
    expect(morning.lessons).toBe(0);
    const evening = club.call<Absence>("schedule.absence.save", {
      ...day,
      start: "19:00",
      end: "20:00",
    });
    expect(evening.lessons).toBe(1);
    for (const wrong of [
      day,
      { ...day, start: "11:00", end: "13:00" },
      { ...day, to: "2026-12-27" },
      { ...day, start: "21:00" },
      { ...day, start: "22:00", end: "21:00" },
    ])
      expect(club.refusal("schedule.absence.save", wrong)).toBe("INVALID");
    // The same absence, longer: its own days are no clash.
    club.call("schedule.absence.save", {
      ...day,
      id: evening.id,
      to: "2026-12-30",
      start: "19:00",
      end: "20:00",
    });
    expect(absences(club)).toHaveLength(2);
  });

  it("goes and comes back", () => {
    const club = openClub();
    const { teacher } = course(club);
    const { id } = club.call<Absence>("schedule.absence.save", {
      staff: teacher.id,
      from: "2026-12-28",
      to: "2026-12-30",
    });
    club.call("schedule.absence.remove", { id });
    expect(absences(club)).toEqual([]);
    expect(club.refusal("schedule.absence.remove", { id })).toBe("NOT_FOUND");
    club.undo();
    expect(absences(club)).toMatchObject([
      { from: "2026-12-28", to: "2026-12-30" },
    ]);
  });
});

describe("a mark corrected after a cancellation", () => {
  it("leaves the rights the refund closed, and settles them when it is taken back", () => {
    const club = openClub();
    const service = club.add("catalog.service", {
      name: "8 ders",
      kind: "entitlement_pack",
      price: 100_000,
      revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
      billing_period: "once",
      entitlement_unit: "session",
      entitlement_amount: 8,
    });
    const group = club.add("program.group", {
      name: "Sabah",
      service: service.id,
    });
    const { contact, enrollment } = club.call<{
      contact: string;
      enrollment: string;
    }>("enrollment.wizard.submit", {
      person: { name: "Ada" },
      startsOn: "2026-12-01",
      service: service.id,
      group: group.id,
    });
    const [first, second] = ["07", "08"].map(
      (day) =>
        club.call<{ id: string }>("schedule.session.save", {
          group: group.id,
          startsAt: `2026-12-${day}T09:00`,
          duration: 60,
        }).id
    );
    const mark = (session: string | undefined, status: string): void => {
      club.call("attendance.mark", { session, contact, status });
    };
    const left = (): number =>
      club.get("enrollment.enrollment", enrollment)["remaining"] as number;
    mark(first, "present");
    mark(second, "excused");
    expect(left()).toBe(7);
    club.call("enrollment.cancel", {
      enrollment,
      on: TODAY,
      reason: "Taşındı",
      payout: "credit_left",
    });
    mark(first, "excused");
    mark(second, "present");
    mark(second, "late");
    club.call("enrollment.cancel.reverse", {
      enrollment,
      reason: "Vazgeçti",
    });
    expect(left()).toBe(7);
    mark(second, "excused");
    expect(left()).toBe(8);
  });
});

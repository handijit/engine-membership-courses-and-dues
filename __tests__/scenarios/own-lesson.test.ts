import { mergeAndTakeBack } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { describe, expect, it } from "vitest";

import { openClub } from "../support/club";
import type { Club } from "../support/club";

type Lesson = {
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly group: string | null;
  readonly person: string | null;
  readonly personName: string | null;
  readonly startsAt: string;
  readonly people: number;
  readonly instructorName: string | null;
};
type Person = {
  readonly contact: string;
  readonly status: string | null;
  readonly remaining: number | null;
  readonly isUsed: boolean;
};

/** A teacher and one with a pack of rights, for whom no group is opened. */
const pupil = (club: Club, values: Record<string, unknown> = {}) => {
  const teacher = club.add("staff.employee", {
    name: "Ayşe Kaya",
    title: "Öğretmen",
  });
  const service = club.add("catalog.service", {
    name: "Birebir",
    kind: "entitlement_pack",
    price: 800_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "once",
    entitlement_unit: "session",
    entitlement_amount: 8,
    ...values,
  });
  const { contact } = club.call<{ contact: string }>(
    "enrollment.wizard.submit",
    {
      person: { name: "Elif Ak" },
      service: service.id,
      startsOn: "2026-12-01",
      isSure: true,
    }
  );
  return { contact, teacher };
};
const board = (club: Club): readonly Lesson[] =>
  club.call("schedule.board", { from: "2026-12-01", to: "2027-02-28" });
const roll = (club: Club, session: string): readonly Person[] =>
  club.call<{ people: readonly Person[] }>("attendance.list", { session })
    .people;
const write = (club: Club, values: Record<string, unknown>): string =>
  club.call<{ id: string }>("schedule.session.save", {
    startsAt: "2026-12-16T17:00",
    duration: 60,
    ...values,
  }).id;

describe("a lesson of one's own", () => {
  it("is written for a person without a group, and takes their right", () => {
    const club = openClub();
    const { contact, teacher } = pupil(club);
    const id = write(club, { person: contact, instructor: teacher.id });
    expect(board(club)).toMatchObject([
      {
        title: "Elif Ak · özel ders",
        group: null,
        person: contact,
        personName: "Elif Ak",
        people: 1,
        instructorName: "Ayşe Kaya",
      },
    ]);
    expect(roll(club, id)).toMatchObject([
      { contact, status: "enrolled", remaining: 8 },
    ]);
    club.call("attendance.mark", { session: id, contact, status: "present" });
    expect(roll(club, id)).toMatchObject([
      { status: "present", remaining: 7, isUsed: true },
    ]);
  });

  it("is of a group or of a person, never of both or of neither", () => {
    const club = openClub();
    const { contact } = pupil(club);
    const group = club.add("program.group", { name: "A1" });
    expect(() => write(club, {})).toThrow("Kimin için olduğunu seçin.");
    expect(() => write(club, { person: contact, group: group.id })).toThrow(
      "Kimin için olduğunu seçin."
    );
  });

  it("says whose lesson holds the teacher or the person", () => {
    const club = openClub();
    const { contact, teacher } = pupil(club);
    write(club, { person: contact, instructor: teacher.id });
    const other = club.add("party.contact", { name: "Can Su" });
    expect(() =>
      write(club, { person: other.id, instructor: teacher.id })
    ).toThrow(/Ayşe Kaya bu saatte dolu: .*, Elif Ak · özel ders/u);
    expect(() => write(club, { person: contact })).toThrow(
      /Elif Ak bu saatte dolu: .*, Elif Ak · özel ders/u
    );
  });

  it("moves with its teacher away: another gives it, still the person's", () => {
    const club = openClub();
    const { contact, teacher } = pupil(club);
    const id = write(club, {
      person: contact,
      instructor: teacher.id,
      startsAt: "2026-12-30T17:00",
    });
    const other = club.add("staff.employee", {
      name: "Deniz Ak",
      title: "Öğretmen",
    });
    const absence = club.call<{ id: string }>("schedule.absence.save", {
      staff: teacher.id,
      from: "2026-12-30",
      to: "2026-12-30",
    });
    club.call("schedule.absence.cover", {
      id: absence.id,
      lessons: [id],
      instructor: other.id,
    });
    expect(board(club)).toMatchObject([
      { id, person: contact, people: 1, instructorName: "Deniz Ak" },
    ]);
  });

  it("stays with whom two cards of one person are joined to", () => {
    const club = openClub();
    const { contact, teacher } = pupil(club);
    const twin = club.add("party.contact", { name: "Elif Ak" });
    const own = write(club, { person: contact, instructor: teacher.id });
    const others = write(club, {
      person: twin.id,
      startsAt: "2026-12-17T17:00",
    });
    expect(
      mergeAndTakeBack(club, { keep: contact, merge: twin.id as string })
    ).toEqual([]);
    club.call("party.duplicates.merge", {
      keep: contact,
      merge: twin.id,
      version: club.read<{ version: number }>(
        "SELECT version FROM party_contact WHERE id = ?",
        twin.id as string
      )[0]?.version,
    });
    expect(board(club)).toMatchObject([
      { id: own, person: contact, people: 1 },
      { id: others, person: contact, people: 1 },
    ]);
    // Both hold the one person: neither hour is given twice.
    for (const startsAt of ["2026-12-16T17:00", "2026-12-17T17:00"])
      expect(() => write(club, { person: contact, startsAt })).toThrow(
        "bu saatte dolu"
      );
  });

  it("is written week by week, and the weeks left are taken away", () => {
    const club = openClub();
    const { contact, teacher } = pupil(club);
    const plan = {
      person: contact,
      instructor: teacher.id,
      slots: [{ weekday: 3, startsAt: "17:00", duration: 60 }],
      from: "2026-12-30",
      until: "2027-01-20",
    };
    expect(club.call("schedule.series.preview", plan)).toMatchObject({
      count: 4,
      clashes: [],
    });
    expect(club.call("schedule.series.create", plan)).toEqual({ count: 4 });
    // Her teacher is taken at that hour, and by whom is said.
    const { clashes } = club.call<{ clashes: readonly { text: string }[] }>(
      "schedule.series.preview",
      { ...plan, person: club.person("Can Su").id }
    );
    expect(clashes.map(({ text }) => text)).toEqual(
      Array.from({ length: 4 }, () => "Ayşe Kaya: Elif Ak · özel ders")
    );
    const lessons = board(club);
    expect(lessons.map(({ people }) => people)).toEqual([1, 1, 1, 1]);
    // One she said she cannot come to is kept; the rest go with the places kept in them.
    club.call("attendance.mark", {
      session: lessons[1]?.id,
      contact,
      status: "excused",
    });
    expect(
      club.call("schedule.following.remove", { session: lessons[0]?.id })
    ).toEqual({ count: 3, kept: 1 });
    expect(board(club).map(({ id }) => id)).toEqual([lessons[1]?.id]);
  });

  it.each([
    ["lessons", {}, 100_000],
    [
      "minutes",
      { entitlement_unit: "minute", entitlement_amount: 480 },
      100_000,
    ],
    ["entries", { entitlement_unit: "entry" }, 0],
  ])("pays its teacher a part of the fee: %s", (_unit, values, fee) => {
    const club = openClub();
    const { contact, teacher } = pupil(club, values);
    club.add("commission.rule", {
      name: "Pay",
      method: "percent",
      rate: 5_000,
    });
    const session = write(club, {
      person: contact,
      instructor: teacher.id,
      startsAt: "2026-12-09T17:00",
    });
    club.call("attendance.mark", { session, contact, status: "present" });
    club.call("attendance.close", { session });
    club.call("commission.period.compute", {
      startsOn: "2026-12-01",
      endsOn: "2026-12-31",
    });
    const { entries } = club.call<{
      entries: readonly { name: string; payableAmount: number }[];
    }>("commission.month", { month: "2026-12" });
    expect(entries.map(({ payableAmount }) => payableAmount)).toEqual([
      fee / 2,
    ]);
  });
});

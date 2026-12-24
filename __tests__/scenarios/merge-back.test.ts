import { mergeAndTakeBack } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { describe, expect, it } from "vitest";

import { readState, stateDifferences } from "../../lib/testing/merge-back";
import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Enrolled = { enrollment: string; contact: string; account: string };

const PERSON_FIELDS = {
  school: { kind: "text", label: "Okul" },
  grade: { kind: "text", label: "Sınıf" },
} as const;

/** A club with two groups of one course, eight lessons a pack. */
const openCourse = () => {
  const club = openClub({ spec: { personFields: PERSON_FIELDS } });
  const service = club.add("catalog.service", {
    name: "İngilizce A1",
    kind: "term_course",
    price: 800_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "installments",
    refund_regime: "meb",
    entitlement_unit: "session",
    entitlement_amount: 8,
  });
  const [evening, weekend] = ["A1 Akşam", "A1 Hafta sonu"].map((name) =>
    club.add("program.group", { name, service: service.id })
  ) as [Row, Row];
  return { club, evening, service, weekend };
};

const lesson = (club: Club, group: Row, startsAt: string): string =>
  club.call<{ id: string }>("schedule.session.save", {
    group: group.id,
    startsAt,
    duration: 90,
  }).id;

/**
 * Everything a year leaves on a child: a guardian who pays, instalments paid in part, marks, a
 * makeup lesson, a cancelled enrolment with its refund, a debt of their own, a paper, a task.
 */
const live = (
  { club, evening, service, weekend }: ReturnType<typeof openCourse>,
  name: string,
  sessions: readonly [string, string, string]
): Enrolled => {
  const enroll = (group: Row, person: object): Enrolled =>
    club.call("enrollment.wizard.submit", {
      person,
      guardian: { name: `${name} velisi` },
      service: service.id,
      group: group.id,
      startsOn: "2026-12-01",
      installments: 4,
      firstDueOn: "2026-12-05",
      isSure: true,
    });
  const made = enroll(evening, { name });
  const { contact } = made;
  club.pay(made.account, 250_000, TODAY);
  const [present, excused, makeup] = sessions;
  const mark = (session: string, status: string): unknown =>
    club.call("attendance.mark", { session, contact, status });
  mark(present, "present");
  mark(excused, "excused");
  const right = club
    .call<{ id: string; contact: string }[]>("attendance.makeups")
    .find((row) => row.contact === contact);
  club.call("attendance.makeup.assign", {
    makeup: right?.id,
    session: makeup,
  });
  mark(makeup, "present");
  const second = club.call<Enrolled>("enrollment.wizard.submit", {
    person: { id: contact },
    service: service.id,
    group: weekend.id,
    startsOn: "2026-12-01",
    isSure: true,
  });
  club.pay(second.account, 800_000, TODAY);
  club.call("enrollment.cancel", {
    enrollment: second.enrollment,
    on: TODAY,
    reason: "Taşındı",
    payout: "cash",
  });
  club.owe(club.accountOf(contact), 40_000, "2026-12-10");
  club.document(contact, "health");
  club.call("messaging.task.add", { title: "Ara", contact });
  return made;
};

/** Two cards of one child, each with a year of its own behind it. */
const openTwins = () => {
  const course = openCourse();
  const { club, evening, weekend } = course;
  const sessions = [
    lesson(club, evening, "2026-12-03T18:00"),
    lesson(club, evening, "2026-12-08T18:00"),
    lesson(club, weekend, "2026-12-19T10:00"),
  ] as const;
  const kept = live(course, "Can Er", sessions);
  const gone = live(course, "Can Er", sessions);
  const subject = { type: "membership.match", id: "m1" };
  club.call("messaging.invite", {
    subject,
    contacts: [kept.contact, gone.contact],
  });
  const card = club.get("party.contact", gone.contact);
  club.change("party.contact", card, { school: "Cumhuriyet", grade: "5" });
  return { club, evening, gone, kept };
};

const merge = (club: Club, keep: string, gone: string): unknown =>
  club.call("party.duplicates.merge", {
    keep,
    merge: gone,
    version: club.read<{ version: number }>(
      "SELECT version FROM party_contact WHERE id = ?",
      gone
    )[0]?.version,
  });

describe("a merge taken back", () => {
  it("leaves every row and balance of both cards as it was, whichever stayed", () => {
    const { club, gone, kept } = openTwins();
    const counts = club.read<{ n: number }>(
      `SELECT COUNT(*) AS n FROM scheduling_attendance UNION ALL SELECT COUNT(*) FROM entitlement_movement
       UNION ALL SELECT COUNT(*) FROM membership_refund UNION ALL SELECT COUNT(*) FROM party_account_member`
    );
    // The scene is what it says: marks, rights, refunds and family accounts are there.
    for (const { n } of counts) expect(n).toBeGreaterThan(1);
    for (const [keep, merged] of [
      [kept.contact, gone.contact],
      [gone.contact, kept.contact],
    ] as const)
      expect(mergeAndTakeBack(club, { keep, merge: merged })).toEqual([]);
    expect(club.engine().data.journal.verify().ok).toBe(true);
  });

  it("is offered on the card that stayed, for the last one that went", () => {
    const { club, gone, kept } = openTwins();
    const merged = (): unknown =>
      club.call("party.duplicates.merged", { contact: kept.contact });
    expect(merged()).toBeNull();
    merge(club, kept.contact, gone.contact);
    expect(merged()).toMatchObject({ id: gone.contact, name: "Can Er" });
    expect(
      club.call("party.duplicates.unmerge", { merge: gone.contact })
    ).toMatchObject({ id: gone.contact, school: "Cumhuriyet" });
    expect(merged()).toBeNull();
    expect(
      club.why("party.duplicates.unmerge", { merge: gone.contact })
    ).toContain("birleştirilmemiş");
  });

  it.each<[string, (club: Club, contact: string, group: Row) => void]>([
    [
      "a payment",
      (club, contact) => club.pay(club.accountOf(contact), 1_000, TODAY),
    ],
    [
      "a mark",
      (club, contact, group) =>
        void club.call("attendance.mark", {
          session: lesson(club, group, "2026-12-21T18:00"),
          contact,
          status: "present",
        }),
    ],
    [
      "a task",
      (club, contact) =>
        void club.call("messaging.task.add", { title: "Sor", contact }),
    ],
  ])(
    "is refused, with the reason, once %s was written for the card",
    (_, write) => {
      const { club, evening, gone, kept } = openTwins();
      merge(club, kept.contact, gone.contact);
      write(club, kept.contact, evening);
      expect(
        club.refusal("party.duplicates.unmerge", { merge: gone.contact })
      ).toBe("BLOCKED");
      expect(
        club.why("party.duplicates.unmerge", { merge: gone.contact })
      ).toContain("Birleştirmeden sonra");
      expect(club.refusal("party.contact:get", gone.contact)).toBe("NOT_FOUND");
    }
  );

  it("is not stopped by the night that burns rights and ends a freeze", () => {
    let now = Date.parse(`${TODAY}T09:00:00Z`);
    const club = openClub({ now: () => now });
    const service = club.add("catalog.service", {
      name: "10 giriş",
      kind: "entitlement_pack",
      price: 100_000,
      revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
      billing_period: "once",
      entitlement_unit: "entry",
      entitlement_amount: 10,
      duration_days: 30,
      freeze_allowance_days: 10,
    });
    const kept = club.person("Can Er");
    const { contact, enrollment } = club.call<Enrolled>(
      "enrollment.wizard.submit",
      { person: { name: "Can Er" }, service: service.id, startsOn: TODAY }
    );
    club.call("enrollment.freeze", {
      enrollment,
      startsOn: TODAY,
      endsOn: "2026-12-24",
      reason: "Tatil",
    });
    merge(club, kept.id, contact);
    now = Date.parse("2027-03-01T09:00:00Z");
    expect(club.call("enrollment.expire")).toMatchObject({
      freezes: 1,
      rights: 1,
    });
    club.call("party.duplicates.unmerge", { merge: contact });
    expect(
      club
        .page("enrollment.enrollment", { filters: { contact: [contact] } })
        .rows.map(({ id }) => id)
    ).toEqual([enrollment]);
  });
});

describe("the differences between two states of a file", () => {
  it("tells a row that changed, came or went, and not one that came and went again", () => {
    const club = openClub();
    const before = readState(club.read);
    expect(stateDifferences(before, readState(club.read))).toEqual([]);
    const ada = club.person("Ada Ak");
    const gone = club.add("catalog.revenue-item", { name: "Kitap" });
    club.call("catalog.revenue-item:remove", {
      id: gone.id,
      version: gone.version,
    });
    const came = readState(club.read);
    const told = stateDifferences(before, came);
    expect(told.some((line) => line.startsWith("party_contact: none → "))).toBe(
      true
    );
    expect(told.join()).not.toContain(gone.id);
    expect(stateDifferences(came, before)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^party_contact: .* → none$/),
      ])
    );
    club.change("party.contact", ada, { name: "Ada Er" });
    expect(stateDifferences(came, readState(club.read)).join()).toMatch(
      /Ada Ak.* → .*Ada Er/
    );
  });
});

import { MODULE_LIST } from "@handijitcom/engine-membership-courses-and-dues";
import { describe, expect, it } from "vitest";

import { openClub } from "../support/club";
import type { Club, Row } from "../support/club";

type Person = {
  readonly stay: string;
  readonly contact: string;
  readonly name: string;
  readonly isUp: boolean;
  readonly target: string | null;
  readonly why: string | null;
  readonly isMoved: boolean;
  readonly isPlaced: boolean;
  readonly kind: string;
  readonly service: string | null;
  readonly amount: number;
  readonly isPeriodic: boolean;
};
type Plan = {
  readonly unrolled: number;
  readonly groups: readonly {
    id: string;
    name: string;
    level: string | null;
    next: string | null;
    people: readonly Person[];
  }[];
  readonly targets: readonly {
    key: string;
    name: string;
    members: number;
    capacity: number | null;
    isNew: boolean;
  }[];
};
type Done = {
  readonly next: string | null;
  readonly up: number;
  readonly carried: number;
  readonly left: number;
};

const NEXT = { name: "Kış", startsOn: "2026-12-28", endsOn: "2027-03-31" };
const peopleOf = (plan: Plan): readonly Person[] =>
  plan.groups.flatMap(({ people }) => people);
const choices = (plan: Plan) =>
  peopleOf(plan).map(({ isUp, stay, target }) => ({ stay, isUp, target }));
const named = (plan: Plan, name: string): Person =>
  peopleOf(plan).find((person) => person.name === name) as Person;

const autumn = (club: Club): Row =>
  club.add("program.period", {
    name: "Güz",
    starts_on: "2026-09-14",
    ends_on: "2026-12-20",
  });
const service = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("catalog.service", {
    name: "İngilizce",
    kind: "term_course",
    price: 1_200_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "installments",
    ...values,
  });
const enrol = (
  club: Club,
  person: Record<string, unknown>,
  taken: Row,
  group: Row | null,
  given: Record<string, unknown> = {}
): { enrollment: string; contact: string; account: string } =>
  club.call("enrollment.wizard.submit", {
    person,
    service: taken.id,
    group: group?.id ?? null,
    startsOn: "2026-09-14",
    ...given,
  });
const preview = (club: Club, period: Row, next: unknown = NEXT): Plan =>
  club.call("term.close.preview", { period: period.id, next });
const run = (
  club: Club,
  period: Row,
  rows: unknown,
  next: unknown = NEXT
): Done => club.call("term.close.run", { period: period.id, next, rows });
const enrollmentsOf = (club: Club, contact: string): readonly Row[] =>
  club
    .page("enrollment.enrollment", { filters: { contact: [contact] } })
    .rows.toSorted((a, b) =>
      String(a["starts_on"]).localeCompare(String(b["starts_on"]))
    );

describe("the end of a period (S05)", () => {
  it("moves thirty of forty up a level, carries them on and locks the old one", () => {
    const club = openClub();
    const period = autumn(club);
    const [a1, a2] = [1, 2].map((order_no) =>
      club.add("program.level", {
        track: "İngilizce",
        order_no,
        name: `A${String(order_no)}`,
        pass_score: 60,
      })
    ) as [Row, Row];
    const course = service(club);
    const higher = service(club, {
      name: "A2 kuru",
      price: 1_500_000,
      level: a2.id,
    });
    const group = club.add("program.group", {
      name: "A1 Akşam",
      period: period.id,
      service: course.id,
      level: a1.id,
      capacity: 40,
    });
    const people = Array.from({ length: 40 }, (_, at) =>
      enrol(
        club,
        { name: `Öğrenci ${String(at + 1).padStart(2, "0")}` },
        course,
        group,
        {
          installments: 4,
          firstDueOn: "2026-09-14",
        }
      )
    );
    const card = club.add("assessment.template", {
      name: "Karne",
      criteria: [{ label: "Sınav" }],
      pass_pct2: 6000,
    });
    club.call("assessment.enter", {
      template: card.id,
      group: group.id,
      period: period.id,
      rows: people.map(({ contact }, at) => ({
        contact,
        scores: { k1: at < 30 ? 80 : 40 },
      })),
    });

    const plan = preview(club, period);
    expect(plan.groups).toMatchObject([
      { name: "A1 Akşam", level: "A1", next: "A2" },
    ]);
    expect(plan.targets).toEqual([
      {
        key: `same:${group.id}`,
        name: "A1 Akşam",
        capacity: 40,
        members: 0,
        isNew: true,
      },
      {
        key: `up:${group.id}`,
        name: "A2 Akşam",
        capacity: 40,
        members: 0,
        isNew: true,
      },
    ]);
    expect(peopleOf(plan).filter(({ isUp }) => isUp)).toHaveLength(30);
    expect(named(plan, "Öğrenci 01")).toMatchObject({
      target: `up:${group.id}`,
      kind: "renew",
      service: "A2 kuru",
      amount: 1_500_000,
      isPeriodic: false,
    });
    expect(named(plan, "Öğrenci 40")).toMatchObject({
      target: `same:${group.id}`,
      why: "Geçme notu 60",
      amount: 1_200_000,
    });
    // Two of them do not go on.
    const rows = choices(plan).map((row, at) =>
      at > 37 ? { ...row, target: null } : row
    );
    const done = run(club, period, rows);
    expect(done).toMatchObject({ up: 30, carried: 38, left: 2 });

    const opened = club.page("program.group", {
      filters: { period: [done.next] },
    }).rows;
    expect(
      opened.map(({ code, name, level_name: level, members }) => [
        code,
        name,
        level,
        members,
      ])
    ).toEqual([
      ["G001", "A1 Akşam", "A1", 0],
      ["G002", "A2 Akşam", "A2", 0],
    ]);
    const first = people[0] as { contact: string; account: string };
    const [old, renewed] = enrollmentsOf(club, first.contact) as [Row, Row];
    expect(old).toMatchObject({ ends_on: "2026-12-20" });
    expect(renewed).toMatchObject({
      service: higher.id,
      starts_on: "2026-12-28",
      ends_on: "2027-03-31",
      net_amount: 1_500_000,
    });
    // The plan of four instalments goes on as four.
    expect(club.get("party.account", first.account)).toMatchObject({
      balance: 2_700_000,
    });
    expect(
      enrollmentsOf(club, (people[39] as typeof first).contact)
    ).toHaveLength(1);

    expect(club.get("program.period", period.id)).toMatchObject({
      state: "closed",
    });
    expect(club.get("program.group", group.id)).toMatchObject({
      status: "closed",
    });
    const LOCKED = "Kapatılmış dönem değişmez.";
    expect(() =>
      club.change("program.group", club.get("program.group", group.id), {
        name: "Başka",
      })
    ).toThrow(LOCKED);
    expect(
      club.refusal("program.member.move", {
        contact: first.contact,
        from: group.id,
        on: "2026-12-10",
      })
    ).toBe("PERIOD_LOCKED");
    expect(() =>
      club.change(
        "enrollment.enrollment",
        club.get("enrollment.enrollment", old.id),
        { ends_on: "2026-12-25" }
      )
    ).toThrow(LOCKED);
    expect(club.refusal("term.close.preview", { period: period.id })).toBe(
      "PERIOD_LOCKED"
    );
  });
});

describe("the end of a nursery's year", () => {
  /** A year that ended in November, its monthly dues charged for December too. */
  const nursery = () => {
    const club = openClub({
      spec: {
        modules: MODULE_LIST.filter(
          (module) => !["assessment", "commission"].includes(module)
        ),
      },
    });
    const period = club.add("program.period", {
      name: "2026 güz",
      kind: "year",
      starts_on: "2026-09-01",
      ends_on: "2026-11-30",
    });
    const dues = service(club, {
      name: "Aylık aidat",
      kind: "membership",
      price: 310_000,
      billing_period: "monthly",
    });
    const group = club.add("program.group", {
      name: "Papatyalar",
      period: period.id,
      service: dues.id,
      capacity: 10,
    });
    return { club, period, dues, group };
  };
  const next = (club: Club): Row =>
    club.add("program.period", {
      name: "2026 kış",
      kind: "year",
      starts_on: "2026-12-05",
      ends_on: "2027-06-30",
    });

  it("ends the dues with the year and does not ask a charged month twice", () => {
    const { club, period, dues, group } = nursery();
    const winter = next(club);
    const mother = club.person("Ayşe");
    club.add("catalog.discount", {
      name: "Kardeş",
      rate_pct2: 1000,
      when: "sibling",
    });
    const [ada, can] = ["Ada", "Can"].map((name) =>
      enrol(club, { name }, dues, group, {
        guardian: { id: mother.id },
        startsOn: "2026-09-01",
        isFirstCharged: false,
      })
    ) as [ReturnType<typeof enrol>, ReturnType<typeof enrol>];
    const december = { month: "2026-12", dueOn: "2026-12-05" };
    for (const run of [december, { month: "2026-11", dueOn: "2026-11-05" }]) {
      const { token } = club.call<{ token: string }>("billing.run.preview", {
        month: run.month,
      });
      club.call("billing.run.post", { ...run, token });
    }
    const plan = preview(club, period, { id: winter.id });
    // Both go on together: each is the other's sibling.
    expect(named(plan, "Ada")).toMatchObject({
      kind: "renew",
      amount: 279_000,
      isPeriodic: true,
    });
    run(club, period, choices(plan), { id: winter.id });
    for (const { contact } of [ada, can])
      expect(enrollmentsOf(club, contact)).toMatchObject([
        { ends_on: "2026-12-31" },
        { starts_on: "2027-01-01", ends_on: null, net_amount: 279_000 },
      ]);
    const [group2] = club.page("program.group", {
      filters: { period: [winter.id] },
    }).rows as [Row];
    expect(
      club
        .call<{ from: string }[]>("program.group.members", {
          group: group2.id,
        })
        .map(({ from }) => from)
    ).toEqual(["2026-12-05", "2026-12-05"]);
    expect(
      club.call<{ lines: unknown[] }>("billing.run.preview", {
        month: "2026-12",
      }).lines
    ).toEqual([]);
    expect(
      club.call<{ lines: unknown[] }>("billing.run.preview", {
        month: "2027-01",
      }).lines
    ).toHaveLength(2);
  });

  it("reads who has a place, who goes on without a fee and who joins alone", () => {
    const { club, period, dues, group } = nursery();
    const winter = next(club);
    // The new year has the same class already, by its code.
    const twin = club.add("program.group", {
      code: group["code"],
      name: "Papatyalar",
      period: winter.id,
      service: dues.id,
    });
    const pack = service(club, {
      name: "Yüzme",
      kind: "membership",
      billing_period: "once",
      price: 90_000,
      duration_days: 200,
    });
    const placed = enrol(club, { name: "Ada" }, dues, group, {
      isFirstCharged: false,
    });
    const packed = enrol(club, { name: "Can" }, pack, group);
    const guest = club.person("Ece");
    club.call("program.member.move", {
      contact: guest.id,
      to: group.id,
      on: "2026-12-10",
    });
    club.call("program.member.move", {
      contact: placed.contact,
      to: twin.id,
      on: "2026-12-05",
    });
    const plan = preview(club, period, { id: winter.id });
    expect(plan.groups).toMatchObject([{ level: null, next: null }]);
    expect(plan.targets).toMatchObject([
      { key: twin.id, name: "Papatyalar", members: 1, isNew: false },
    ]);
    expect(named(plan, "Ada")).toMatchObject({
      isPlaced: true,
      target: null,
      kind: "renew",
      amount: 0,
    });
    expect(named(plan, "Can")).toMatchObject({
      target: twin.id,
      kind: "stay",
      amount: 0,
      service: "Yüzme",
    });
    expect(named(plan, "Ece")).toMatchObject({
      target: twin.id,
      kind: "join",
      service: null,
    });
    expect(run(club, period, choices(plan), { id: winter.id })).toEqual({
      next: winter.id,
      up: 0,
      carried: 2,
      left: 1,
    });
    // The pack goes on as it is, now of the new year: it can still be changed.
    expect(enrollmentsOf(club, packed.contact)).toMatchObject([
      { group: twin.id, group_name: "Papatyalar" },
    ]);
    const [row] = enrollmentsOf(club, packed.contact) as [Row];
    club.change(
      "enrollment.enrollment",
      club.get("enrollment.enrollment", row.id),
      {
        ends_on: "2027-05-01",
      }
    );
    expect(enrollmentsOf(club, placed.contact)).toMatchObject([
      { ends_on: "2026-11-30" },
    ]);
    // A stay that began after the year's end ends on its first day.
    expect(
      club
        .call<{ contact: string; from: string; to: string | null }[]>(
          "program.group.members",
          { group: group.id }
        )
        .find(({ contact }) => contact === guest.id)
    ).toMatchObject({ from: "2026-12-10", to: "2026-12-10" });
  });
});

describe("what keeps a period open", () => {
  it("waits for its last day, for its rolls and for a list that is not old", () => {
    const club = openClub();
    const running = club.add("program.period", {
      name: "Süren",
      starts_on: "2026-12-01",
      ends_on: "2026-12-31",
    });
    expect(
      club.why("term.close.run", { period: running.id, rows: [] })
    ).toContain("Dönem henüz bitmedi");
    const period = autumn(club);
    const course = service(club);
    const group = club.add("program.group", {
      name: "Akşam",
      period: period.id,
      service: course.id,
    });
    const ada = enrol(club, { name: "Ada" }, course, group);
    const { id: lesson } = club.call<{ id: string }>("schedule.session.save", {
      group: group.id,
      startsAt: "2026-12-01T18:00",
      duration: 90,
    });
    expect(
      club.call<{ waiting: unknown[] }>("dashboard.tiles").waiting[0]
    ).toMatchObject({
      text: "Güz bitti, kapatılmadı",
      detail: "Son günü 20.12.2026",
      period: period.id,
    });
    const plan = preview(club, period, null);
    expect(plan.unrolled).toBe(1);
    expect(named(plan, "Ada")).toMatchObject({ target: null, amount: 0 });
    const close = (rows: unknown, next: unknown = null): string =>
      club.why("term.close.run", { period: period.id, next, rows });
    expect(close(choices(plan))).toContain("1 dersin yoklaması alınmadı");
    expect(close([])).toContain("Gruplar ve kişileri değişti");
    expect(close([{ stay: "x", isUp: false, target: null }])).toContain(
      "Gruplar ve kişileri değişti"
    );
    expect(
      close(
        choices(plan).map((row) => ({ ...row, target: "same:x" })),
        NEXT
      )
    ).toContain("Yeni dönem için gruplar değişti");
    expect(close(choices(plan), { ...NEXT, startsOn: "2026-12-20" })).toContain(
      "Yeni dönem, Güz bittikten sonra başlar."
    );
    expect(close(choices(plan), { ...NEXT, endsOn: "2026-12-01" })).toContain(
      "Bitiş başlangıçtan önce olamaz."
    );
    expect(
      club.why("term.close.preview", {
        period: "0198f0a0-0000-7000-8000-000000000000",
      })
    ).toContain("Dönem bulunamadı");
    club.call("schedule.session.cancel", { session: lesson, reason: "Tatil" });
    expect(run(club, period, choices(plan), null)).toEqual({
      next: null,
      up: 0,
      carried: 0,
      left: 1,
    });
    expect(enrollmentsOf(club, ada.contact)).toHaveLength(1);
  });

  it("lets those who finished the last level go, and moves nobody twice", () => {
    const club = openClub();
    const period = autumn(club);
    const [a1, a2] = [1, 2].map((order_no) =>
      club.add("program.level", {
        track: "Almanca",
        order_no,
        name: order_no === 1 ? "Başlangıç" : "İleri",
      })
    ) as [Row, Row];
    const [first, last] = [a1, a2].map((level, at) =>
      club.add("program.group", {
        name: `Grup ${String(at + 1)}`,
        period: period.id,
        level: level.id,
      })
    ) as [Row, Row];
    const people = [first, last].map((group, at) => {
      const person = club.person(`Kişi ${String(at + 1)}`);
      club.call("program.member.move", {
        contact: person.id,
        to: group.id,
        on: "2026-09-14",
      });
      return person;
    }) as [Row, Row];
    club.call("assessment.levels.move", {
      group: first.id,
      period: period.id,
      contacts: [people[0].id],
    });
    const plan = preview(club, period);
    // The last level's group of the new period takes those who come up to it.
    expect(plan.targets.map(({ key }) => key)).toEqual([
      `same:${first.id}`,
      `same:${last.id}`,
    ]);
    expect(named(plan, "Kişi 1")).toMatchObject({
      isMoved: true,
      isUp: true,
      target: `same:${last.id}`,
    });
    expect(named(plan, "Kişi 2")).toMatchObject({ isUp: false, target: null });
    expect(run(club, period, choices(plan))).toMatchObject({
      up: 0,
      carried: 1,
      left: 1,
    });
  });

  it("opens the next level's group under its own name", () => {
    const club = openClub();
    const period = autumn(club);
    const [a1] = [1, 2].map((order_no) =>
      club.add("program.level", {
        track: "Fransızca",
        order_no,
        name: `F${String(order_no)}`,
      })
    ) as [Row, Row];
    club.add("program.group", {
      name: "Hafta sonu",
      period: period.id,
      level: a1.id,
    });
    expect(preview(club, period).targets.map(({ name }) => name)).toEqual([
      "Hafta sonu",
      "Hafta sonu · F2",
    ]);
  });
});

it("says nothing of a period that is over in a program that closes none", () => {
  const club = openClub({
    spec: { modules: MODULE_LIST.filter((module) => module !== "term") },
  });
  autumn(club);
  expect(club.call<{ waiting: unknown[] }>("dashboard.tiles").waiting).toEqual(
    []
  );
  expect(() => club.call("term.close.preview", {})).toThrow();
});

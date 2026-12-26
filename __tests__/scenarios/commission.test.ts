import { describe, expect, it } from "vitest";

import { openClub } from "../support/club";
import type { Club, Row } from "../support/club";

type Month = {
  readonly period: { readonly id: string; readonly version: number } | null;
  readonly entries: readonly {
    readonly name: string;
    readonly payableAmount: number;
    readonly sources: readonly { readonly reference: string }[];
  }[];
};
const MONTH = "2026-12";

/** A teacher, a group of a service, two people in it and three lessons, two of them closed. */
const school = (club: Club, values: Record<string, unknown> = {}) => {
  const skill = club.add("staff.skill", { name: "İngilizce" });
  const teacher = club.add("staff.employee", {
    name: "Deniz Ak",
    title: "Öğretmen",
  });
  const service = club.add("catalog.service", {
    name: "A1",
    kind: "term_course",
    price: 800_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "once",
    entitlement_unit: "session",
    entitlement_amount: 8,
    ...values,
  });
  const group = club.add("program.group", {
    name: "A1 Akşam",
    service: service.id,
    skill: skill.id,
    instructor: teacher.id,
  });
  const people = ["Ada Su", "Can Ak"].map(
    (name) =>
      club.call<{ contact: string }>("enrollment.wizard.submit", {
        person: { name },
        service: service.id,
        group: group.id,
        startsOn: "2026-12-01",
        isSure: true,
      }).contact
  );
  const lessons = ["2026-12-08", "2026-12-15", "2026-12-22"].map(
    (day) =>
      club.call<{ id: string }>("schedule.session.save", {
        group: group.id,
        startsAt: `${day}T10:00`,
        duration: 90,
      }).id
  ) as [string, string, string];
  const hold = (session: string, away: readonly string[] = []): void => {
    for (const contact of away)
      club.call("attendance.mark", { session, contact, status: "absent" });
    club.call("attendance.close", { session });
  };
  hold(lessons[0]);
  hold(lessons[1], [people[1] as string]);
  return { group, hold, lessons, service, skill, teacher };
};
const rule = (club: Club, values: Record<string, unknown>): Row =>
  club.add("commission.rule", { name: "Kural", ...values });
const compute = (club: Club): Month => {
  const { period } = club.call<Month>("commission.month", { month: MONTH });
  club.call(
    "commission.period.compute",
    period === null
      ? { startsOn: `${MONTH}-01`, endsOn: `${MONTH}-31` }
      : { id: period.id, version: period.version }
  );
  return club.call("commission.month", { month: MONTH });
};
const earned = (club: Club): number | undefined =>
  compute(club).entries[0]?.payableAmount;

describe("what a teacher earns", () => {
  it("is counted from the closed lessons by the rule that fits", () => {
    const club = openClub();
    const { group, skill } = school(club);
    expect(compute(club).entries).toEqual([]);
    const each = rule(club, {
      method: "per_session",
      amount: 50_000,
      rate: 10,
    });
    expect(each["rate"]).toBeNull();
    const month = compute(club);
    expect(month.entries).toMatchObject([
      { name: "Deniz Ak", payableAmount: 100_000 },
    ]);
    expect(month.entries[0]?.sources[0]?.reference).toContain(
      "A1 Akşam · 08.12 10:00"
    );
    // One and a half hours twice, three who came, and a fifth of 1.000 TL a head: the narrower rule wins.
    const narrow = rule(club, {
      method: "hourly",
      amount: 40_000,
      groups: [group.id],
      skills: [skill.id],
    });
    expect(earned(club)).toBe(120_000);
    const people = club.change("commission.rule", narrow, {
      method: "per_participant",
      amount: 10_000,
      min_participants: 2,
      floor_amount: 15_000,
    });
    expect(people).toMatchObject({ min_participants: 2 });
    expect(earned(club)).toBe(35_000);
    const share = club.change("commission.rule", people, {
      method: "percent",
      rate: 2_000,
    });
    expect(share).toMatchObject({ amount: null, min_participants: null });
    expect(earned(club)).toBe(60_000);
    expect(
      club.why("commission.rule:save", {
        id: null,
        version: null,
        name: "X",
        method: "percent",
      })
    ).toContain("Oranı yazın.");
    expect(
      club.why("commission.rule:save", {
        id: null,
        version: null,
        name: "X",
        method: "hourly",
      })
    ).toContain("Tutarı yazın.");
  });

  it.each([
    // A month's 900 TL over its three lessons, a quarter's over three months, a term's over its days.
    ["monthly", { billing_period: "monthly" }, 27_000],
    ["quarterly", { billing_period: "quarterly" }, 9_000],
    ["a term", { billing_period: "once", duration_days: 31 }, 27_000],
    ["without an end", { billing_period: "once" }, 27_000],
  ])("takes a part of the lesson's fee: %s", (_name, values, expected) => {
    const club = openClub();
    school(club, {
      price: 90_000,
      entitlement_unit: null,
      entitlement_amount: null,
      ...values,
    });
    rule(club, { method: "percent", rate: 3_000 });
    expect(earned(club)).toBe(expected);
  });

  it("is approved once, paid from the till and printed", () => {
    const club = openClub();
    const { group, hold, lessons } = school(club);
    rule(club, { method: "per_session", amount: 50_000 });
    // A guest without an enrolment sits in a lesson: it is paid, their part is nothing.
    const loose = club.call<{ id: string }>("schedule.session.save", {
      group: group.id,
      startsAt: "2026-12-10T10:00",
      duration: 60,
    }).id;
    const guest = club.person("Ece Su");
    club.call("schedule.book", { session: loose, contact: guest.id });
    hold(loose);
    const { period } = compute(club) as {
      period: { id: string; version: number };
    };
    club.call("commission.period.approve", period);
    hold(lessons[2]);
    const after = club.call<Month>("commission.month", { month: MONTH });
    expect(after.entries[0]?.payableAmount).toBe(150_000);
    const approved = after.period as { id: string; version: number };
    expect(
      club.refusal("commission.period.compute", {
        id: approved.id,
        version: approved.version,
      })
    ).toBe("PERIOD_LOCKED");
    club.pay(club.accountOf(guest.id), 500_000, "2026-12-22");
    club.call("commission.period.pay", {
      id: approved.id,
      version: approved.version,
      paidOn: "2026-12-22",
      method: "cash",
    });
    expect(club.page("treasury.expense").rows).toMatchObject([
      {
        amount: 150_000,
        category_name: "Maaş ve ücret",
        party_name: "Deniz Ak",
      },
    ]);
    const { html } = club.engine().outputs.render({
      output: "commission-statement",
      record: approved.id,
    }) as { html: string };
    expect(html).toContain("Hakediş dökümü");
    expect(html).not.toMatch(/prim\b/iu);
    const report = club.call<{ rows: readonly unknown[] }>(
      "dashboard.report.page",
      { id: "lessons-given" }
    );
    expect(report.rows.length).toBeGreaterThan(0);
  });

  it("is paid by the bank under the same heading, a guest's part of a lesson nothing", () => {
    const club = openClub();
    const { group, hold } = school(club);
    const bank = club.add("treasury.account", { name: "Banka", kind: "bank" });
    // The heading was given another name: it is opened again.
    const wages = club
      .page("treasury.category")
      .rows.find((row) => row["name"] === "Maaş ve ücret") as Row;
    club.change("treasury.category", wages, { name: "Ücretler" });
    const share = rule(club, { method: "percent", rate: 1_000 });
    // The way it is paid by stays when only the name is written.
    expect(
      club.change("commission.rule", share, { name: "Onda bir" })
    ).toMatchObject({ method: "percent", rate: 1_000, amount: null });
    const before = earned(club) as number;
    club.change("program.group", club.get("program.group", group.id), {
      skill: null,
    });
    const loose = club.call<{ id: string }>("schedule.session.save", {
      group: group.id,
      startsAt: "2026-12-10T10:00",
      duration: 60,
    }).id;
    const guest = club.person("Ece Su");
    club.call("schedule.book", { session: loose, contact: guest.id });
    hold(loose);
    // Its own two came too: a third lesson of the same fee, the guest adds none.
    expect(earned(club)).toBeGreaterThan(before);
    club.call("commission.period.compute", {
      startsOn: "2026-11-01",
      endsOn: "2026-11-30",
    });
    const november = club.call<Month>("commission.month", {
      month: "2026-11",
    });
    expect(
      club.why("outputs.render", {
        output: "commission-statement",
        record: november.period?.id,
      })
    ).toContain("Bu dönemde hakediş yok");
    const { period } = compute(club) as {
      period: { id: string; version: number };
    };
    club.call("commission.period.approve", period);
    const { id, version } = club.call<Month>("commission.month", {
      month: MONTH,
    }).period as { id: string; version: number };
    club.call("commission.period.pay", {
      id,
      version,
      paidOn: "2026-12-22",
      method: "transfer",
    });
    expect(club.page("treasury.expense").rows).toMatchObject([
      { account: bank.id, category_name: "Maaş ve ücret" },
    ]);
  });

  // Guard: a month was reckoned from every lesson's whole list, 50 seconds in a school of 5.000.
  it("takes a part of the fee of the enrolment the lesson's list names", () => {
    const club = openClub();
    const { group, hold, lessons, service, teacher } = school(club, {
      entitlement_unit: null,
      entitlement_amount: null,
      billing_period: "monthly",
      price: 90_000,
    });
    const item = club.page("catalog.revenue-item").rows[0]?.id;
    const other = club.add("catalog.service", {
      name: "Aile paketi",
      kind: "membership",
      price: 60_000,
      revenue_item: item,
      billing_period: "monthly",
    });
    const pack = club.add("catalog.service", {
      name: "Serbest paket",
      kind: "entitlement_pack",
      price: 100_000,
      revenue_item: item,
      billing_period: "once",
      entitlement_unit: "session",
      entitlement_amount: 10,
    });
    const enrol = (
      contact: string,
      of: Row,
      values: Record<string, unknown> = {}
    ): string =>
      club.call<{ enrollment: string }>("enrollment.wizard.submit", {
        person: { id: contact },
        service: of.id,
        startsOn: "2026-12-01",
        isSure: true,
        ...values,
      }).enrollment;
    const ece = club.person("Ece Su").id;
    const naz = club.person("Naz Er").id;
    const oya = club.person("Oya Ay").id;
    // One with rights for any group and the group's own; one with rights alone, one of another service.
    enrol(ece, pack);
    enrol(ece, service, { group: group.id });
    enrol(naz, pack);
    enrol(oya, other);
    // It ended before the last lesson.
    enrol(naz, service, { startsOn: "2026-12-01", endsOn: "2026-12-10" });
    for (const contact of [naz, oya])
      club.call("schedule.book", { session: lessons[2], contact });
    hold(lessons[2]);
    const emptyGroup = club.add("program.group", {
      name: "Boş",
      service: service.id,
      instructor: teacher.id,
    }).id;
    const listed = club
      .call<{
        people: readonly { enrollment: string | null; status: string }[];
      }>("attendance.list", { session: lessons[2] })
      .people.filter(({ status }) => status === "present")
      .map(({ enrollment }) => enrollment);
    expect(listed).toHaveLength(5);
    expect(listed.filter((enrollment) => enrollment === null)).toHaveLength(1);
    // Nobody came to another lesson of the day: it is given, and nothing is paid for it.
    const empty = club.call<{ id: string }>("schedule.session.save", {
      group: emptyGroup,
      startsAt: "2026-12-22T09:00",
      duration: 60,
      isSure: true,
    }).id;
    hold(empty);
    // 900 TL over three lessons for three, 1.000 TL over ten for one, nothing for the last.
    rule(club, { method: "percent", rate: 10_000 });
    const [entry] = compute(club).entries as unknown as readonly {
      sources: readonly { reference: string; baseAmount: number }[];
    }[];
    expect(
      entry?.sources.find(({ reference }) =>
        reference.includes("A1 Akşam · 22.12")
      )
    ).toMatchObject({ baseAmount: 3 * 30_000 + 10_000 });
  });
});

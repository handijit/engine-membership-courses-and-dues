import type { Rule } from "@handijitcom/domain-promotion";
import {
  chargedAccount,
  clashesOf,
  discountedPrice,
  distributePayment,
  freezeOf,
  gateDecision,
  groupMisfits,
  lateCompensation,
  paymentPlan,
  refundOf,
  rightsLeft,
  teachersNeeded,
  usesRight,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { GatePorts } from "@handijitcom/engine-membership-courses-and-dues";
import { describe, expect, it } from "vitest";

const discount = (
  name: string,
  pct2: number,
  more: Partial<Rule> = {}
): Rule =>
  ({
    id: name,
    version: 1,
    createdAt: "",
    updatedAt: "",
    code: name,
    name,
    note: "",
    active: true,
    mode: "automatic",
    condition: {
      validFrom: null,
      validTo: null,
      days: [],
      timeFrom: null,
      timeTo: null,
      items: [],
      groups: [],
      brands: [],
      excludeItems: [],
      excludeGroups: [],
      excludeFlags: [],
      minAmount: null,
      minQty: null,
      facts: [],
    },
    effect: { kind: "percent", pct2, target: "all" },
    combine: "sequential",
    order: 0,
    currency: "TRY",
    ...more,
  }) as unknown as Rule;

const net = (
  listPrice: number,
  rules: readonly Rule[],
  more: Partial<Parameters<typeof discountedPrice>[1]> = {}
): number =>
  discountedPrice(rules, {
    service: "019b4a00-0000-7000-8000-000000000001",
    listPrice,
    at: "2026-12-22T12:00",
    ...more,
  }).total;

describe("rule 1, the discounts", () => {
  it("takes each off what the one before left", () => {
    expect(
      net(1_000_000, [
        discount("sibling", 1_000),
        discount("early", 2_000, { order: 1 }),
      ])
    ).toBe(720_000);
  });

  it("prices the acceptance scenario S01", () => {
    const sibling = discount("sibling", 1_000);
    expect(net(1_001_000, [sibling])).toBe(900_900);
    const total = net(1_001_000, [
      sibling,
      discount("early", 500, { order: 1 }),
    ]);
    expect(total).toBe(855_855);
    expect(paymentPlan(total, 4, "2027-01-31")).toEqual([
      { dueOn: "2027-01-31", amount: 213_963 },
      { dueOn: "2027-02-28", amount: 213_964 },
      { dueOn: "2027-03-31", amount: 213_964 },
      { dueOn: "2027-04-30", amount: 213_964 },
    ]);
  });

  it("gives the better of the joined ones and the one that stands alone", () => {
    const joined = [
      discount("sibling", 1_000),
      discount("early", 1_000, { order: 1 }),
    ];
    const alone = (pct2: number): Rule =>
      discount("grant", pct2, { order: 2, combine: "best" });
    expect(net(1_000_000, [...joined, alone(5_000)])).toBe(500_000);
    expect(net(1_000_000, [...joined, alone(1_500)])).toBe(810_000);
  });

  it("gives one that asks for something only when it is so, or picked", () => {
    const sibling = discount("sibling", 1_000);
    const asked = {
      ...sibling,
      condition: { ...sibling.condition, facts: ["sibling"] },
    };
    const picked = discount("grant", 5_000, { mode: "optional" });
    expect(net(1_000, [asked, picked])).toBe(1_000);
    expect(net(1_000, [asked], { facts: { sibling: true } })).toBe(900);
    expect(net(1_000, [picked], { selected: ["grant"] })).toBe(500);
  });

  it("never goes below nothing", () => {
    expect(
      net(1_000, [
        discount("a", 10_000),
        discount("b", 10_000, { order: 1 }),
      ])
    ).toBe(0);
    expect(paymentPlan(0, 4, "2027-01-31")).toEqual([]);
  });
});

describe("rules 4, 5 and 12, the debts", () => {
  it("closes the oldest debt first and keeps the rest as an advance", () => {
    const debts = [
      ["b", "2027-02-01", 5_000],
      ["a", "2027-01-01", 3_000],
    ].map(([id, dueDate, openAmount]) => ({
      id,
      kind: "accrual",
      dueDate,
      date: dueDate,
      openAmount,
    })) as never;
    expect(distributePayment(4_000, debts)).toMatchObject({
      closed: [{ amount: 3_000 }, { amount: 1_000 }],
      advance: 0,
    });
    expect(distributePayment(10_000, debts).advance).toBe(2_000);
  });

  it("charges the Condominium Act's %5 a month by the day, never compounded", () => {
    // 1.000,00 × %5 × 45 ÷ 30
    expect(
      lateCompensation({ amount: 100_000, dueOn: "2026-10-01" }, "2026-11-15")
    ).toBe(7_500);
    expect(
      lateCompensation({ amount: 100_000, dueOn: "2026-12-22" }, "2026-12-22")
    ).toBe(0);
    expect(
      lateCompensation(
        {
          amount: 100_000,
          dueOn: "2026-10-01",
          payments: [{ date: "2026-10-31", amount: 100_000 }],
        },
        "2026-12-30"
      )
    ).toBe(5_000);
    expect(
      lateCompensation(
        { amount: 100_000, dueOn: "2026-10-01" },
        "2026-10-31",
        200
      )
    ).toBe(2_000);
  });

  it("charges whoever holds the flat that day", () => {
    const holdings = [
      { role: "owner", account: "old", from: "2020-01-01", to: "2026-06-30" },
      { role: "owner", account: "new", from: "2026-07-01", to: null },
      { role: "tenant", account: "tenant", from: "2026-08-01", to: null },
    ] as const;
    expect(chargedAccount(holdings, "2026-06-30", "owner")).toBe("old");
    expect(chargedAccount(holdings, "2026-07-01", "occupant")).toBe("new");
    expect(chargedAccount(holdings, "2026-08-01", "occupant")).toBe("tenant");
    expect(chargedAccount(holdings, "2026-08-01", "owner")).toBe("new");
    expect(chargedAccount([], "2026-08-01", "occupant")).toBeNull();
  });
});

describe("rules 6 and 7, the rights", () => {
  it("draws a right for who came and for who did not say so in time", () => {
    const uses = (status: Parameters<typeof usesRight>[0]["status"]) =>
      usesRight({ status });
    expect(
      (["present", "late", "absent", "cancelled_late"] as const).map(uses)
    ).toEqual([true, true, true, true]);
    expect(
      (["excused", "sick", "cancelled_on_time", "enrolled"] as const).map(uses)
    ).toEqual([false, false, false, false]);
    expect(usesRight({ status: "present", isMakeup: true })).toBe(false);
  });

  it("counts the acceptance scenario S02", () => {
    expect(
      rightsLeft(8, [
        ...Array.from({ length: 5 }, () => ({ status: "present" as const })),
        { status: "excused" },
        { status: "cancelled_late" },
        { status: "present", isMakeup: true },
      ])
    ).toBe(2);
  });

  it("puts the end off by the frozen days, within the quota", () => {
    const freeze = {
      startsOn: "2026-07-01",
      endsOn: "2026-07-15",
      allowance: { days: 30, count: 1 },
      used: { days: 0, count: 0 },
      membership: { startsOn: "2026-01-01", expiresOn: "2026-12-31" },
    };
    expect(freezeOf(freeze)).toEqual({
      days: 15,
      isOverQuota: false,
      expiresOn: "2027-01-15",
    });
    expect(
      freezeOf({ ...freeze, used: { days: 15, count: 1 } }).isOverQuota
    ).toBe(true);
    expect(
      freezeOf({
        ...freeze,
        membership: { startsOn: "2026-01-01", expiresOn: null },
      }).expiresOn
    ).toBeNull();
  });
});

describe("rule 8, the refund", () => {
  const course = {
    regime: "meb",
    contract: 1_600_000,
    paid: 1_600_000,
    used: 10,
    total: 16,
    leftOn: "2026-12-31",
  } as const;

  it("keeps a tenth and the lessons used of a course (S04)", () => {
    expect(refundOf(course)).toEqual({
      nonRefundable: 160_000,
      earned: 1_000_000,
      deduction: 0,
      kept: 1_160_000,
      refund: 440_000,
      owed: 0,
      payBy: "2027-01-31",
    });
  });

  it("keeps only the tenth of who leaves before the start", () => {
    expect(refundOf({ ...course, used: 0 }).refund).toBe(1_440_000);
  });

  it("gives nothing back below zero: the difference is owed", () => {
    expect(refundOf({ ...course, paid: 1_000_000 })).toMatchObject({
      refund: 0,
      owed: 160_000,
    });
    // Never more than the contract.
    expect(refundOf({ ...course, paid: 0, used: 16 }).owed).toBe(1_600_000);
  });

  it("gives a nursery's days after leaving back whole", () => {
    expect(
      refundOf({
        ...course,
        regime: "creche",
        contract: 3_000_000,
        paid: 3_000_000,
        used: 20,
        total: 30,
      })
    ).toMatchObject({ refund: 1_000_000, nonRefundable: 0, payBy: null });
  });

  it("takes back the lower of a commitment's discount and its months left", () => {
    const membership = {
      ...course,
      regime: "subscription",
      contract: 1_200_000,
      paid: 1_200_000,
      used: 90,
      total: 360,
    } as const;
    expect(refundOf(membership)).toMatchObject({
      refund: 900_000,
      payBy: "2027-01-15",
    });
    expect(
      refundOf({
        ...membership,
        commitment: { usedDiscount: 60_000, remainingFee: 900_000 },
      })
    ).toMatchObject({ deduction: 60_000, refund: 840_000 });
    expect(
      refundOf({
        ...course,
        commitment: { usedDiscount: 60_000, remainingFee: 900_000 },
      }).deduction
    ).toBe(0);
  });

  it("refuses a use past the whole", () => {
    expect(() => refundOf({ ...course, used: 17 })).toThrow(TypeError);
    expect(() => refundOf({ ...course, used: -1 })).toThrow(TypeError);
    expect(() => refundOf({ ...course, used: 0, total: 0 })).toThrow(TypeError);
  });
});

describe("rule 9, a clash", () => {
  it("finds the teacher and the room in two lessons at once", () => {
    const lesson = {
      id: "a",
      startsAt: "2026-12-22T10:00",
      endsAt: "2026-12-22T11:00",
      instructor: "ayse",
      room: "1",
    };
    const at = (id: string, startsAt: string, endsAt: string, more = {}) => ({
      ...lesson,
      id,
      startsAt,
      endsAt,
      ...more,
    });
    expect(
      clashesOf(lesson, [
        lesson,
        at("b", "2026-12-22T10:30", "2026-12-22T11:30"),
        at("c", "2026-12-22T11:00", "2026-12-22T12:00"),
        at("d", "2026-12-22T09:00", "2026-12-22T10:30", { room: "2" }),
      ])
    ).toEqual([
      { lesson: "b", over: "instructor" },
      { lesson: "b", over: "room" },
      { lesson: "d", over: "instructor" },
    ]);
    const nobody = { ...lesson, instructor: null, room: null };
    expect(clashesOf(nobody, [{ ...nobody, id: "e" }])).toEqual([]);
  });
});

describe("rule 10, the gate", () => {
  const scan = {
    at: "2026-12-22T07:00:00.000Z",
    local: { date: "2026-12-22", time: "10:00", weekday: 2 },
    direction: "in",
    source: "live",
    point: { id: "gate" },
    credential: { id: "card", active: true, inactiveReason: null },
    subject: { type: "party.contact", id: "member" },
    lastPassAt: null,
    insideSince: null,
  } as unknown as Parameters<typeof gateDecision>[0];
  const ports: GatePorts = {
    membershipOf: () => "active",
    windowsOf: () => [],
    entitlement: { check: () => null },
    debt: { of: () => null },
    repeatSec: 60,
  };
  const reason = (more: Partial<GatePorts>, facts = {}) =>
    gateDecision({ ...scan, ...facts }, { ...ports, ...more });

  it("lets a member in, a debtor with a warning", () => {
    expect(reason({})).toMatchObject({ decision: "allow", warnings: [] });
    const debt = { of: () => ({ amount: 50_000 }) };
    expect(reason({ debt })).toMatchObject({
      decision: "allow",
      warnings: [{ code: "debt" }],
    });
    expect(reason({ debt: { ...debt, blocks: true } })).toMatchObject({
      decision: "deny",
      reason: "debt",
    });
  });

  it("says the first reason that refuses, in the rule's order", () => {
    const everything: Partial<GatePorts> = {
      membershipOf: () => "frozen",
      windowsOf: () => [{ weekday: 2, from: "14:00", to: "18:00" }],
      entitlement: { check: () => ({ reason: "empty", message: "Hak yok." }) },
      debt: { of: () => ({ amount: 1 }), blocks: true },
    };
    const last = { lastPassAt: "2026-12-22T06:59:30.000Z" };
    const steps = [
      reason(everything, { ...last, credential: null, subject: null }),
      reason(everything, last),
      reason({ ...everything, membershipOf: () => "active" }, last),
      reason(
        { ...everything, membershipOf: () => "active", windowsOf: () => [] },
        last
      ),
      reason({ debt: everything.debt as GatePorts["debt"] }, last),
      reason({}, last),
    ];
    expect(steps.map((step) => step.reason)).toEqual([
      "unknown_credential",
      "membership_frozen",
      "outside_window",
      "empty",
      "debt",
      "repeat",
    ]);
  });

  it("opens within the membership's hours", () => {
    const windowsOf = () => [{ weekday: 2, from: "10:00", to: "12:00" }];
    expect(reason({ windowsOf }).decision).toBe("allow");
    const at = (time: string, weekday = 2) =>
      reason({ windowsOf }, { local: { date: "2026-12-22", time, weekday } })
        .decision;
    expect([at("12:00"), at("09:59"), at("10:00", 3)]).toEqual([
      "deny",
      "deny",
      "deny",
    ]);
  });
});

describe("the groups' rule", () => {
  const group = {
    birthYearFrom: 2015,
    birthYearTo: 2017,
    level: "a1",
    capacity: 10,
    members: 9,
  };

  it("takes the birth years, the level and the places", () => {
    expect(groupMisfits(group, { birthYear: 2016, level: "a1" })).toEqual([]);
    expect(groupMisfits(group, { birthYear: 2016, level: null })).toEqual([]);
    expect(
      groupMisfits({ ...group, members: 10 }, { birthYear: 2014, level: "b1" })
    ).toEqual(["birth_year", "level", "full"]);
    expect(groupMisfits(group, { birthYear: null, level: null })).toEqual([
      "birth_year",
    ]);
    expect(
      groupMisfits(
        { ...group, birthYearFrom: null, capacity: null, level: null },
        { birthYear: 2018, level: null }
      )
    ).toEqual(["birth_year"]);
    expect(
      groupMisfits(
        { ...group, birthYearTo: null },
        { birthYear: 2030, level: null }
      )
    ).toEqual([]);
    expect(
      groupMisfits(
        { ...group, birthYearFrom: null, birthYearTo: null },
        { birthYear: null, level: null }
      )
    ).toEqual([]);
  });

  it("counts the teachers", () => {
    expect(teachersNeeded(21, 10)).toBe(3);
  });
});

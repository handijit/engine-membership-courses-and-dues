import { describe, expect, it } from "vitest";

import { duesOf, periodIn, sharedDays } from "../../lib/shared/rules/dues";
import type { DuesQuestion } from "../../lib/shared/rules/dues";

const ask = (question: Partial<DuesQuestion>) =>
  duesOf({
    period: "monthly",
    amount: 310_000,
    startsOn: "2026-10-16",
    endsOn: null,
    month: "2026-12",
    ...question,
  });

describe("the dues of a month (rule 2)", () => {
  it("counts a longer period from the enrolment's own day", () => {
    const quarter = { period: "quarterly", startsOn: "2026-10-16" } as const;
    expect(periodIn({ ...quarter, month: "2027-01" })).toEqual({
      from: "2027-01-16",
      to: "2027-04-15",
    });
    expect(periodIn({ ...quarter, month: "2026-12" })).toBeNull();
    expect(periodIn({ ...quarter, month: "2026-07" })).toBeNull();
    expect(ask({ ...quarter, month: "2026-11" })).toBeNull();
    expect(ask({ period: "yearly", month: "2027-10" })?.from).toBe(
      "2027-10-16"
    );
  });

  it("asks for the days it lasted, and for nothing outside them", () => {
    expect(ask({ month: "2026-10" })).toMatchObject({
      usedDays: 16,
      amount: 160_000,
    });
    expect(ask({ endsOn: "2026-12-10" })).toMatchObject({
      to: "2026-12-10",
      amount: 100_000,
    });
    expect(ask({ endsOn: "2026-11-30" })).toBeNull();
    expect(ask({ month: "2026-09" })).toBeNull();
  });

  it("leaves out the frozen days that fall into it", () => {
    const frozen = [{ from: "2026-11-20", to: "2026-12-10" }];
    expect(ask({ frozen })).toMatchObject({ frozenDays: 10, amount: 210_000 });
    const [one, two] = [
      { from: "2026-12-05", to: "2026-12-09" },
      { from: "2026-12-01", to: "2026-12-06" },
    ] as const;
    expect([sharedDays(one, two), sharedDays(two, one)]).toEqual([2, 2]);
    expect(sharedDays(one, { from: "2026-12-10", to: "2026-12-20" })).toBe(0);
  });
});

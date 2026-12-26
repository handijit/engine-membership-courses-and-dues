import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";
import { SITE } from "../support/programs";

type Run = {
  readonly token: string;
  readonly lines: readonly {
    readonly enrollment: string;
    readonly unit: string;
    readonly total: number;
  }[];
};

/** An estate of two flats, each with its owner, and the dues they pay. */
const openSite = () => {
  const club = openClub({ program: SITE });
  const item = club.page("catalog.revenue-item").rows[0]?.id;
  const dues = club.add("catalog.service", {
    name: "Aylık aidat",
    kind: "dues",
    price: 120_000,
    revenue_item: item,
    billing_period: "monthly",
  });
  const flat = (name: string, owner: string): Row => {
    const unit = club.add("units.unit", { name, kind: "apartment" });
    club.call("units.owner.change", {
      unit: unit.id,
      role: "owner",
      contact: club.person(owner).id,
      on: "2026-01-01",
    });
    return unit;
  };
  return { club, dues, flats: [flat("1", "Ada"), flat("2", "Ece")] as const };
};
const month = "2027-01";
const preview = (club: Club): Run =>
  club.call<Run>("billing.run.preview", { month });

describe("the dues of an estate", () => {
  it("keeps a service without lessons, entries or freezes", () => {
    const { club, dues } = openSite();
    const changed = club.change("catalog.service", dues, { price: 130_000 });
    expect(changed).toMatchObject({ price: 130_000 });
    expect(
      club.read(
        `SELECT entitlement_kind_id AS kind, entitlement_amount AS amount, freeze_allowance_days AS days,
           freeze_allowance_count AS times, cancel_window_min AS minutes FROM membership_service WHERE id = ?`,
        dues.id
      )
    ).toEqual([
      { kind: null, amount: null, days: null, times: null, minutes: null },
    ]);
    expect(
      club.refusal("catalog.service:save", {
        id: null,
        version: null,
        values: {
          name: "On giriş",
          kind: "entitlement_pack",
          price: 1,
          revenue_item: dues["revenue_item"],
          billing_period: "once",
        },
      })
    ).toBeDefined();
  });

  // No freeze is needed for it: the flat is left out of the month's dues.
  it("lets one flat off for a month", () => {
    const { club, dues, flats } = openSite();
    club.call("enrollment.units.enroll", {
      service: dues.id,
      startsOn: TODAY,
      units: flats.map(({ id }) => id),
    });
    const { lines, token } = preview(club);
    expect(lines.map(({ unit, total }) => [unit, total])).toEqual([
      ["1", 120_000],
      ["2", 120_000],
    ]);
    club.call("billing.run.post", {
      month,
      token,
      dueOn: "2027-01-05",
      exclude: [lines[0]?.enrollment],
    });
    expect(preview(club).lines.map(({ unit }) => unit)).toEqual(["1"]);
    const owed = (search: string): unknown =>
      club.page("party.contact", { search }).rows[0]?.["owed"];
    expect([owed("Ada"), owed("Ece")]).toEqual([0, 120_000]);
  });

  describe("with a discount of a flat's own", () => {
    type Enrolled = { readonly added: readonly string[] };
    const start = (pct2: number | null) => {
      const site = openSite();
      const { club, dues, flats } = site;
      const { added } = club.call<Enrolled>("enrollment.units.enroll", {
        service: dues.id,
        startsOn: TODAY,
        discounts: pct2 === null ? [] : [{ unit: flats[0].id, pct2 }],
      });
      const [first] = club
        .page("enrollment.enrollment")
        .rows.filter(({ unit_name: name }) => name === "1");
      const set = (next: number | null) =>
        club.call<Row>("enrollment.units.discount", {
          enrollment: first?.id,
          pct2: next,
        });
      const write = (which: string): void => {
        const { token } = club.call<Run>("billing.run.preview", {
          month: which,
        });
        club.call("billing.run.post", {
          month: which,
          token,
          dueOn: `${which}-05`,
        });
      };
      const raise = (price: number): void => {
        const [row] = club
          .page("catalog.service")
          .rows.filter(({ id }) => id === dues.id);
        club.change("catalog.service", row as Row, { price });
      };
      return { ...site, added, first: first as Row, set, write, raise };
    };
    const totals = (club: Club, which = month) =>
      club
        .call<Run>("billing.run.preview", { month: which })
        .lines.map(({ unit, total }) => [unit, total]);
    const charged = (club: Club) =>
      club.read(
        `SELECT amount FROM billingschedule_accrual WHERE reversed_by IS NULL AND reversal_of IS NULL ORDER BY amount`
      );

    it("asks a half of one who pays a half", () => {
      const { club, added, dues } = start(5_000);
      expect(added).toHaveLength(2);
      expect(totals(club)).toEqual([
        ["1", 60_000],
        ["2", 120_000],
      ]);
      expect(
        club.call("enrollment.units.without", {
          service: dues.id,
          startsOn: TODAY,
        })
      ).toEqual([]);
    });

    it("writes nothing for one let off, says so, and does not start it again", () => {
      const { club, dues, first, write } = start(10_000);
      const shown = club.call<Run & { exempt: unknown }>(
        "billing.run.preview",
        { month }
      );
      expect(shown.lines.map(({ unit }) => unit)).toEqual(["2"]);
      expect(shown.exempt).toEqual([
        { enrollment: first.id, name: "Ada", unit: "1" },
      ]);
      write(month);
      expect(charged(club)).toEqual([{ amount: 120_000 }]);
      expect(
        club.call("enrollment.units.enroll", {
          service: dues.id,
          startsOn: TODAY,
        })
      ).toEqual({ added: [], skipped: 2 });
    });

    it("rounds to the kuruş, and follows a raise from the next dues on", () => {
      const { club, raise, write } = start(3_333);
      raise(100_001);
      // 1.000,01 less %33,33: 333,303333 comes off.
      expect(totals(club)).toEqual([
        ["1", 66_671],
        ["2", 100_001],
      ]);
      write(month);
      raise(200_000);
      expect(charged(club)).toEqual([{ amount: 66_671 }, { amount: 100_001 }]);
      expect(totals(club, "2027-02")).toEqual([
        ["1", 133_340],
        ["2", 200_000],
      ]);
    });

    it("stays let off after a raise", () => {
      const { club, raise } = start(10_000);
      raise(300_000);
      expect(totals(club)).toEqual([["2", 300_000]]);
    });

    it("is changed later: what is written stays", () => {
      const { club, first, set, write } = start(null);
      write(month);
      expect(set(2_500)).toMatchObject({
        list_price: 120_000,
        net_amount: 90_000,
        discount_pct2: 2_500,
      });
      expect(charged(club)).toEqual([{ amount: 120_000 }, { amount: 120_000 }]);
      expect(totals(club, "2027-02")).toEqual([
        ["1", 90_000],
        ["2", 120_000],
      ]);
      set(10_000);
      const given = () =>
        club
          .call<{ discounts: readonly { name: string; amount: number }[] }>(
            "enrollment.detail",
            { enrollment: first.id }
          )
          .discounts.map(({ name, amount }) => [name, amount]);
      expect(given()).toEqual([["Muaf", 120_000]]);
      expect(set(null)).toMatchObject({
        net_amount: 120_000,
        discount_pct2: null,
      });
      expect(given()).toEqual([]);
    });

    it("goes on with a renewed enrolment, and stands whatever became of the discount's own row", () => {
      const { club, first, set } = start(5_000);
      const [rule] = club
        .page("catalog.discount")
        .rows.filter(({ name }) => name === "Daire indirimi %50");
      club.change("catalog.discount", rule as Row, { rate_pct2: 1_000 });
      expect(totals(club)[0]).toEqual(["1", 60_000]);
      set(null);
      expect(set(5_000)).toMatchObject({ net_amount: 60_000 });
      const [again] = club
        .page("catalog.discount")
        .rows.filter(({ name }) => name === "Daire indirimi %50");
      club.call("catalog.discount:remove", {
        id: again?.id,
        version: again?.["version"],
      });
      set(null);
      expect(set(5_000)).toMatchObject({ net_amount: 60_000 });
      const [next] = club.call<readonly { enrollment: string }[]>(
        "enrollment.renew",
        { enrollments: [first.id], startsOn: "2027-06-01" }
      );
      expect(
        club.get("enrollment.enrollment", next?.enrollment as string)
      ).toMatchObject({ net_amount: 60_000, discount_pct2: 5_000 });
    });

    it("changes nothing when it is what it was", () => {
      const { club, dues, flats } = openSite();
      club.call("enrollment.units.enroll", {
        service: dues.id,
        startsOn: TODAY,
        discounts: [{ unit: flats[0].id, pct2: 5_000 }],
      });
      const all = () => club.page("enrollment.enrollment").rows;
      const before = all();
      const half = before.find(({ unit_name: name }) => name === "1");
      club.call("enrollment.units.discount", {
        enrollment: half?.id,
        pct2: 5_000,
      });
      expect(all()).toEqual(before);
    });

    it("is a flat's alone", () => {
      const { club, dues } = openSite();
      const { enrollment } = club.call<{ enrollment: string }>(
        "enrollment.wizard.submit",
        {
          person: { id: club.person("Yön").id },
          service: dues.id,
          startsOn: TODAY,
          isFirstCharged: false,
        }
      );
      expect(
        club.refusal("enrollment.units.discount", { enrollment, pct2: 100 })
      ).toBe("INVALID");
    });
  });
});

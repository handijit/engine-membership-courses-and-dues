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

  it("starts in the flats asked for alone, and never twice in one", () => {
    const { club, dues, flats } = openSite();
    const [one, two] = flats;
    const without = (): readonly unknown[] =>
      club
        .call<readonly { unit: string; contact: string; payer: string }[]>(
          "enrollment.units.without",
          { service: dues.id, startsOn: TODAY }
        )
        .map(({ unit, contact, payer }) => [unit, contact, payer]);
    const ada = club.page("party.contact", { search: "Ada" }).rows[0]?.id;
    const ece = club.page("party.contact", { search: "Ece" }).rows[0]?.id;
    expect(without()).toEqual([
      [one.id, ada, "Ada"],
      [two.id, ece, "Ece"],
    ]);
    const start = (...units: readonly string[]) =>
      club.call<{ added: readonly string[]; skipped: number }>(
        "enrollment.units.enroll",
        { service: dues.id, startsOn: TODAY, units }
      );
    expect(start(two.id).added).toHaveLength(1);
    expect(club.page("enrollment.enrollment").rows).toMatchObject([
      { unit_name: "2" },
    ]);
    expect(without()).toEqual([[one.id, ada, "Ada"]]);
    expect(start(two.id)).toEqual({ added: [], skipped: 1 });
    expect(start(one.id, two.id)).toMatchObject({ skipped: 1 });
    expect(club.page("enrollment.enrollment").total).toBe(2);
    expect(preview(club).lines.map(({ unit }) => unit)).toEqual(["1", "2"]);
  });

  it("names the flats no dues are kept of, and dues that leapt since last month", () => {
    const { club, dues, flats } = openSite();
    const [one] = flats;
    club.call("enrollment.units.enroll", {
      service: dues.id,
      startsOn: "2026-11-01",
      units: [one.id],
    });
    const run = (month: string) =>
      club.call<{
        token: string;
        unset: readonly string[];
        lines: readonly { amount: number; before: number | null }[];
      }>("billing.run.preview", { month });
    const december = run("2026-12");
    expect(december.unset).toEqual(["2"]);
    expect(december.lines[0]?.before).toBeNull();
    club.call("billing.run.post", {
      month: "2026-12",
      token: december.token,
      dueOn: TODAY,
      exclude: [],
    });
    const [line] = run("2027-01").lines;
    expect(line?.before).toBe(line?.amount);
  });

  it("takes back a wrong start though the month was written, taken back and written again", () => {
    const { club, dues } = openSite();
    const rule = club.add("catalog.late-rule", {
      name: "KMK 20",
      rate_pct2: 500,
      grace_days: 0,
    });
    club.change(
      "catalog.revenue-item",
      club.page("catalog.revenue-item").rows[0] as Row,
      { late_rule: rule.id }
    );
    const { added } = club.call<{ added: readonly string[] }>(
      "enrollment.units.enroll",
      { service: dues.id, startsOn: "2026-12-01" }
    );
    const write = (of: string): unknown =>
      club.call("billing.run.post", {
        month: of,
        token: club.call<Run>("billing.run.preview", { month: of }).token,
        dueOn: of === month ? "2027-01-05" : "2026-12-05",
      });
    for (const of of ["2026-12", month]) write(of);
    for (const of of ["2026-12", month])
      club.call("billing.run.reverse", { month: of, on: TODAY, reason: "" });
    for (const of of ["2026-12", month]) write(of);
    club.call("billing.late.apply", {
      on: TODAY,
      bases: club
        .call<readonly { base: string }[]>("billing.late.preview", {
          on: TODAY,
        })
        .map(({ base }) => base),
    });
    expect(club.why("enrollment.takeBack", { enrollments: added })).toBe("");
    expect(club.page("enrollment.enrollment").total).toBe(0);
  });

  it("prints no enrolment form of a flat's dues", () => {
    const { club, dues } = openSite();
    const { added } = club.call<{ added: readonly string[] }>(
      "enrollment.units.enroll",
      { service: dues.id, startsOn: TODAY }
    );
    expect(
      club.why("outputs.render", {
        output: "enrollment-form",
        record: added[0],
      })
    ).toContain("Bu programda kayıt formu basılmaz.");
  });

  describe("the month's collection", () => {
    const openMonth = () => {
      const site = openSite();
      const { club } = site;
      const ada = club.page("party.contact", { search: "Ada" }).rows[0]?.id;
      const account = club.accountOf(ada as string);
      const item = club.page("catalog.revenue-item").rows[0]?.id;
      return {
        ...site,
        account,
        charge: (amount: number): unknown =>
          club.call("billing.charge", {
            account,
            item,
            amount,
            dueOn: TODAY,
            description: "Aidat",
          }),
        pay: (amount: number): unknown =>
          club.call("billing.collect", { account, amount, method: "cash" }),
        collection: () =>
          club.call<{ collection: unknown }>("dashboard.tiles").collection,
      };
    };

    it("is what is paid of the month's own debts, not of an older one", () => {
      const { account, charge, club, collection, pay } = openMonth();
      expect(collection()).toEqual({ charged: 0, paid: 0 });
      club.call("party.openingDebt", {
        account,
        amount: 20_000,
        on: "2026-11-05",
      });
      charge(100_000);
      expect(collection()).toEqual({ charged: 100_000, paid: 0 });
      // The oldest is paid first: 200 lira of these are November's.
      pay(80_000);
      expect(collection()).toEqual({ charged: 100_000, paid: 60_000 });
    });

    it("counts no debt or payment that was taken back, nor what was let off", () => {
      const { account, charge, club, collection, pay } = openMonth();
      const wrong = charge(50_000) as { id: string };
      charge(100_000);
      const paid = pay(30_000) as { movement: string };
      club.call("billing.collect.reverse", {
        movement: paid.movement,
        reason: "Yanlış",
      });
      club.call("billing.charge.reverse", {
        accrual: wrong.id,
        reason: "Yanlış",
      });
      expect(collection()).toEqual({ charged: 100_000, paid: 0 });
      // Forty let off: sixty are left to collect.
      club.engine().services.party.ledger.post({
        accountId: account as never,
        date: TODAY,
        dueDate: null,
        kind: "return",
        side: "credit",
        amount: 40_000 as never,
        description: "Düşülen",
      });
      club.engine().services.party.ledger.autoAllocate(account as never);
      expect(collection()).toEqual({ charged: 60_000, paid: 0 });
      pay(60_000);
      expect(collection()).toEqual({ charged: 60_000, paid: 60_000 });
    });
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

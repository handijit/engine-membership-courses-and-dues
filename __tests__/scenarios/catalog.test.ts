import { describe, expect, it } from "vitest";

import { openClub } from "../support/club";
import type { Club, Row } from "../support/club";

const SERVICE = {
  name: "Aylık üyelik",
  kind: "membership",
  price: 100_000,
};

const itemOf = (club: Club, name = "Aidat"): Row =>
  club
    .page("catalog.revenue-item")
    .rows.find((row) => row["name"] === name) as Row;

describe("what is sold", () => {
  it("starts with the engine's income items, each put in once", () => {
    const club = openClub();
    const dues = itemOf(club);
    club.call("catalog.revenue-item:remove", {
      id: dues.id,
      version: dues.version,
    });
    club.restart();
    expect(
      club.page("catalog.revenue-item").rows.map(({ name }) => name)
    ).toEqual(["Gecikme", "Kayıt ücreti"]);
  });

  it("keeps a service with its hours and its rules", () => {
    const club = openClub();
    const windows = [
      { weekday: "1", starts_at: "09:00", ends_at: "12:00" },
      { weekday: "3", starts_at: "18:00", ends_at: "21:00" },
    ];
    const gym = club.add("catalog.service", {
      ...SERVICE,
      revenue_item: itemOf(club).id,
      entitlement_unit: "entry",
      entitlement_amount: 12,
      refund_regime: "subscription",
      absence_credit: 5_000,
      arrival_charge: 2_000,
      windows,
    });
    expect(gym).toMatchObject({
      code: "H001",
      entitlement_unit: "entry",
      refund_regime: "subscription",
      absence_credit: 5_000,
      arrival_charge: 2_000,
      windows,
      active: true,
    });
    const less = club.change("catalog.service", gym, {
      windows: windows.slice(1),
      absence_credit: null,
      arrival_charge: null,
      refund_regime: "meb",
    });
    expect(less).toMatchObject({
      windows: windows.slice(1),
      absence_credit: null,
      refund_regime: "meb",
    });
    expect(
      club.read(
        "SELECT basis, deduction_pct2 FROM membership_usage_rule WHERE deleted_at IS NULL"
      )
    ).toEqual([{ basis: "unused_sessions", deduction_pct2: 1000 }]);
    const fee = club.add("catalog.service", {
      ...SERVICE,
      code: "K-1",
      name: "Anaokulu",
      revenue_item: itemOf(club).id,
      entitlement_unit: "entry",
      refund_regime: "creche",
    });
    expect(fee["code"]).toBe("K-1");
    expect(
      club.page("catalog.service", {
        filters: { kind: ["membership"], active: true },
        sort: { field: "price", direction: "desc" },
      }).total
    ).toBe(2);
    club.call("catalog.service:remove", { id: fee.id, version: fee.version });
    expect(club.page("catalog.service").total).toBe(1);
  });

  it("says what a service lacks", () => {
    const club = openClub();
    const fields = (values: Record<string, unknown>): unknown[] => {
      const { fields: found } = club.answer<{ fields: { field: string }[] }>(
        "catalog.service:save",
        {
          ...SERVICE,
          revenue_item: itemOf(club).id,
          windows: [],
          ...values,
          id: null,
          version: null,
        }
      );
      return found.map(({ field }) => field);
    };
    // Ten lessons given once are not asked for again every month.
    expect(fields({ kind: "entitlement_pack" })).toEqual([
      "entitlement_amount",
      "billing_period",
      "entitlement_unit",
    ]);
    expect(
      fields({ kind: "entitlement_pack", billing_period: "installments" })
    ).toEqual(["entitlement_amount", "entitlement_unit"]);
    expect(fields({ entitlement_amount: 4 })).toEqual(["entitlement_unit"]);
    expect(
      fields({ valid_from: "2026-05-01", valid_to: "2026-04-01" })
    ).toEqual(["valid_to"]);
    expect(
      fields({
        windows: [{ weekday: "1", starts_at: "12:00", ends_at: "09:00" }],
      })
    ).toEqual(["windows"]);
  });

  it("keeps the income items and the late rules that something uses", () => {
    const club = openClub();
    const rule = club.add("catalog.late-rule", {
      name: "Aylık %5",
      rate_pct2: 500,
      grace_days: 3,
    });
    const item = club.change("catalog.revenue-item", itemOf(club), {
      late_rule: rule.id,
      vat_pct2: 2000,
    });
    expect(item).toMatchObject({ late_rule: rule.id, vat_pct2: 2000 });
    expect(club.add("catalog.revenue-item", { name: "Malzeme" })).toMatchObject(
      { name: "Malzeme", active: true }
    );
    const service = club.add("catalog.service", {
      ...SERVICE,
      revenue_item: item.id,
    });
    const remove = (record: string, { id, version }: Row) =>
      club.refusal(`${record}:remove`, { id, version });
    expect(remove("catalog.late-rule", rule)).toBe("CONFLICT");
    expect(remove("catalog.revenue-item", item)).toBe("CONFLICT");
    const discount = club.add("catalog.discount", {
      name: "Burs",
      rate_pct2: 5000,
      service: service.id,
    });
    expect(remove("catalog.service", service)).toBe("CONFLICT");
    const changed = club.change("catalog.discount", discount, {
      rate_pct2: 4000,
    });
    expect(changed).toMatchObject({ rate_pct2: 4000, service: service.id });
    expect(remove("catalog.discount", changed)).toBeUndefined();
    expect(remove("catalog.service", service)).toBeUndefined();
    const freed = club.change("catalog.revenue-item", item, {
      late_rule: null,
    });
    expect(
      remove(
        "catalog.late-rule",
        club.change("catalog.late-rule", rule, { name: "Aylık yüzde beş" })
      )
    ).toBeUndefined();
    expect(remove("catalog.revenue-item", freed)).toBeUndefined();
    expect(club.page("catalog.revenue-item", { search: "kayıt" }).total).toBe(
      1
    );
    expect(
      club
        .page("catalog.revenue-item", {
          filters: { active: true },
          sort: { field: "name", direction: "desc" },
        })
        .rows.map(({ name }) => name)
    ).toEqual(["Malzeme", "Kayıt ücreti", "Gecikme"]);
  });

  it("prices an enrolment: the discounts one after another, then the plan", () => {
    const club = openClub();
    const service = club.add("catalog.service", {
      ...SERVICE,
      kind: "term_course",
      price: 1_000_000,
      billing_period: "installments",
      max_installments: 3,
      revenue_item: itemOf(club).id,
    });
    const discount = (name: string, values: Record<string, unknown>): Row =>
      club.add("catalog.discount", { name, ...values });
    const sibling = discount("Kardeş", {
      rate_pct2: 1000,
      when: "sibling",
      order_no: 10,
    });
    const cash = discount("Peşin", {
      rate_pct2: 2000,
      when: "cash",
      order_no: 20,
    });
    const early = discount("Erken", {
      rate_pct2: 1000,
      when: "early",
      until: "2026-06-30",
      order_no: 30,
    });
    const grant = discount("Burs", {
      rate_pct2: 5000,
      joins: false,
      order_no: 40,
    });
    expect([sibling, cash, early, grant].map((row) => row["when"])).toEqual([
      "sibling",
      "cash",
      "early",
      "manual",
    ]);
    expect(
      club.refusal("catalog.discount:save", {
        id: null,
        version: null,
        name: "Erken",
        rate_pct2: 1000,
        when: "early",
      })
    ).toBe("INVALID");
    const [ada, ece, elif] = ["Ada", "Ece", "Elif"].map((name) =>
      club.person(name)
    ) as [Row, Row, Row];
    for (const child of [ada, ece])
      club.call("party.link", {
        contact: child.id,
        related: elif.id,
        kind: "guardian",
      });
    type Preview = {
      net: number;
      discounts: { name: string; amount: number }[];
      plan: { amount: number; dueOn: string }[];
    };
    const preview = (input: Record<string, unknown>): Preview =>
      club.call<Preview>("catalog.price.preview", {
        service: service.id,
        ...input,
      });
    expect(preview({ contact: ada.id, installments: 3 })).toMatchObject({
      net: 1_000_000,
      discounts: [],
    });
    const { data } = club.engine();
    data.db
      .prepare(
        `INSERT INTO membership_enrollment (id, version, created_at, updated_at, enrollment_no, contact_id,
           account_id, service_id, starts_on, status, list_price, net_amount, currency)
         VALUES (?, 1, '2026-12-01', '2026-12-01', 'K1', ?, ?, ?, '2026-12-01', 'active', 0, 0, 'TRY')`
      )
      .run(
        "0193a000-0000-7000-8000-000000000002",
        ece.id,
        club.accountOf(ece.id),
        service.id
      );
    expect(preview({ contact: ada.id })).toMatchObject({
      net: 720_000,
      discounts: [
        { name: "Kardeş", amount: 100_000 },
        { name: "Peşin", amount: 180_000 },
      ],
    });
    expect(
      preview({ contact: ada.id, installments: 3, firstDueOn: "2027-01-10" })
        .plan
    ).toHaveLength(3);
    expect(preview({ on: "2026-06-01", installments: 2 }).net).toBe(900_000);
    // The grant joins with none: alone it gives more.
    expect(preview({ contact: ada.id, discounts: [grant.id] }).net).toBe(
      500_000
    );
    const code = (input: Record<string, unknown>) =>
      club.refusal("catalog.price.preview", { service: service.id, ...input });
    expect(code({ installments: 4 })).toBe("INVALID");
    expect(code({ service: "yok" })).toBe("NOT_FOUND");
    const once = club.add("catalog.service", {
      ...SERVICE,
      name: "Bir kez",
      revenue_item: itemOf(club).id,
    });
    // One that takes no instalments is shown as it is paid, whatever was typed for another.
    expect(preview({ service: once.id, installments: 2 })).toMatchObject({
      most: 1,
      plan: once["billing_period"] === "once" ? [{}] : [],
    });
    expect(
      club.page("catalog.discount", {
        search: "peş",
        filters: { active: true },
      }).total
    ).toBe(1);
    expect(club.page("catalog.discount").total).toBe(4);
    club.call("catalog.discount:remove", {
      id: grant.id,
      version: grant.version,
    });
    club.engine().undo.undo();
    expect(club.page("catalog.discount").total).toBe(4);
    const gone = club.get("catalog.discount", grant.id);
    club.call("catalog.discount:remove", {
      id: gone.id,
      version: gone.version,
    });
    club.call("catalog.discount:restore", {
      id: gone.id,
      version: gone.version + 1,
    });
    expect(club.get("catalog.discount", grant.id)["name"]).toBe("Burs");
    expect(club.refusal("catalog.discount:get", ada.id)).toBe("NOT_FOUND");
    expect(club.refusal("catalog.late-rule:get", ada.id)).toBe("NOT_FOUND");
  });
});

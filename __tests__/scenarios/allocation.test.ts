import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Share = {
  readonly unit: string;
  readonly name: string;
  readonly payer: string | null;
  readonly account: string | null;
  readonly basis: string;
  readonly amount: number;
};
type Preview = {
  readonly token: string;
  readonly label: string;
  readonly total: number;
  readonly lines: readonly Share[];
};
type Posted = {
  readonly id: string;
  readonly label: string;
  readonly keyName: string;
  readonly total: number;
  readonly count: number;
  readonly open: number;
  readonly isTakenBack: boolean;
};
type Budget = {
  readonly items: readonly {
    readonly id: string;
    readonly name: string;
    readonly amount: number | null;
    readonly before: number;
    readonly key: string | null;
  }[];
  readonly decisionNo: string;
  readonly isWritten: boolean;
};

const NOWHERE = "0198f0a0-0000-7000-8000-000000000000";
const keyOf = (club: Club, name: string): string =>
  (
    club
      .page("allocation.key", { search: name })
      .rows.find((row) => row["name"] === name) as Row
  ).id;
const categoryOf = (club: Club, name: string): string =>
  (
    club
      .page("treasury.category")
      .rows.find((row) => row["name"] === name) as Row
  ).id;
const spend = (
  club: Club,
  amount: number,
  category = "Elektrik, su, doğal gaz",
  values: Record<string, unknown> = {}
): string =>
  club.add("treasury.expense", {
    date: TODAY,
    category: categoryOf(club, category),
    amount,
    account: club
      .engine()
      .services.treasury.accountFor({ method: "wire_transfer" }).id,
    ...values,
  }).id;
const debtOf = (club: Club, account: string | null): number =>
  club.call<{ balance: number }>("party.account.state", { account }).balance;
const print = (club: Club, output: string, record: string): string =>
  (club.engine().outputs.render({ output, record }) as { html: string }).html;

/** Two blocks: three flats of A with their owners, one of them let, and one of B. */
const building = () => {
  const club = openClub({ spec: { assembly: "share" } });
  const block = (name: string): string =>
    club.add("units.unit", { name, kind: "block" }).id;
  const a = block("A Blok");
  const b = block("B Blok");
  const flat = (
    name: string,
    parent: string,
    [land_share, m2, people_count]: readonly [number, number, number],
    owner: string | null
  ): string => {
    const { id } = club.add("units.unit", {
      name,
      parent,
      kind: "apartment",
      land_share,
      gross_m2: m2 * 10_000,
      people_count,
    });
    if (owner !== null)
      club.call("units.owner.change", {
        unit: id,
        role: "owner",
        contact: club.person(owner).id,
        on: "2026-01-01",
      });
    return id;
  };
  const flats = [
    flat("1", a, [10, 100, 2], "Ada"),
    flat("2", a, [20, 120, 3], "Bora"),
    flat("3", a, [30, 80, 1], "Cem"),
    flat("1", b, [40, 100, 0], "Derya"),
  ] as const;
  club.call("units.owner.change", {
    unit: flats[1],
    role: "tenant",
    contact: club.person("Kiracı Kemal").id,
    on: "2026-06-01",
  });
  return { club, a, b, flats };
};

describe("the keys expenses are shared by", () => {
  it("come ready, say how they share and add up to a hundred", () => {
    const { club, a, flats } = building();
    expect(
      club.page("allocation.key").rows.map((row) => [row["name"], row["parts"]])
    ).toEqual([
      ["Arsa payına göre", "arsa payı"],
      ["Brüt m²’ye göre", "brüt m²"],
      ["Eşit", "eşit"],
      ["Kişi sayısına göre", "kişi sayısı"],
      ["Merkezi ısıtma", "%70 ısı sayacı, %30 brüt m²"],
      ["Su sayacına göre", "su sayacı"],
    ]);
    const why = (values: Record<string, unknown>): string =>
      club.why("allocation.key:save", {
        id: null,
        version: null,
        name: "Asansör",
        ...values,
      });
    expect(why({ equal_share: 5000 })).toContain("toplamı %100");
    expect(why({ meter_part: 10_000 })).toContain("Hangi sayaca");
    expect(why({ equal_share: 10_000, block: flats[0] })).toContain(
      "Blok seçin"
    );
    expect(why({ equal_share: 10_000, block: NOWHERE })).toContain(
      "Blok seçin"
    );
    expect(why({ equal_share: 10_000, name: "eşit" })).toContain(
      "Bu adda bir anahtar var"
    );
    const lift = club.add("allocation.key", {
      name: "A Blok asansörü",
      equal_share: 5000,
      land_part: 5000,
      block: a,
    });
    expect(lift).toMatchObject({
      block: a,
      block_name: "A Blok",
      parts: "%50 eşit, %50 arsa payı · A Blok",
    });
    // The block a key shares in stays while the key does.
    expect(
      club.why("units.unit:remove", {
        id: a,
        version: club.get("units.unit", a).version,
      })
    ).toContain("dağıtım anahtarı");
    const whole = club.change("allocation.key", lift, {
      name: "Asansör",
      equal_share: 10_000,
      land_part: 0,
      block: null,
    });
    expect(whole).toMatchObject({ parts: "eşit", block: null });
    club.call("allocation.key:remove", {
      id: whole.id,
      version: whole.version,
    });
    expect(() => club.get("allocation.key", whole.id)).toThrow();
    expect(
      club.add("allocation.key", { name: "Asansör", equal_share: 10_000 }).id
    ).not.toBe(whole.id);
  });

  it("two names that fold to one code keep their own", () => {
    const { club } = building();
    const first = club.add("allocation.key", {
      name: "land_share",
      equal_share: 10_000,
    });
    expect(first["name"]).toBe("land_share");
  });
});

describe("S12: an expense is shared among the flats", () => {
  it("the ones not shared yet are read a page at a time", () => {
    const { club } = building();
    for (const description of ["Bir", "İki", "Üç"])
      spend(club, 10_000, undefined, { description });
    const page = (offset: number) =>
      club.call<{ rows: { id: string }[]; total: number }>(
        "allocation.expenses",
        { limit: 2, offset }
      );
    const [first, second] = [page(0), page(2)];
    expect([first.rows.length, second.rows.length]).toEqual([2, 1]);
    expect(second.total).toBe(3);
    expect(
      new Set([...first.rows, ...second.rows].map(({ id }) => id)).size
    ).toBe(3);
  });

  it("more expenses than one run holds are written as several, together or not at all", () => {
    const { club } = building();
    const expenses = Array.from({ length: 501 }, (_, index) =>
      spend(club, 1_000 + index)
    );
    const total = expenses.reduce((sum, _, index) => sum + 1_000 + index, 0);
    const asked = {
      expenses,
      key: keyOf(club, "Arsa payına göre"),
      payer: "occupant",
    };
    const seen = club.call<Preview & { runs: number }>(
      "allocation.run.preview",
      asked
    );
    expect(seen).toMatchObject({ runs: 2, total });
    expect(seen.lines.reduce((sum, { amount }) => sum + amount, 0)).toBe(total);
    const { runs, count } = club.call<{ runs: string[]; count: number }>(
      "allocation.run.post",
      { ...asked, token: seen.token, dueOn: "2027-01-10" }
    );
    expect([runs.length, count]).toEqual([2, 4]);
    expect(club.call<{ total: number }>("allocation.expenses", {}).total).toBe(
      0
    );
    const owed = (): number[] =>
      seen.lines.map(({ account }) => debtOf(club, account));
    expect(owed()).toEqual(seen.lines.map(({ amount }) => amount));
    // One of them cannot be taken back: neither is.
    expect(
      club.refusal("allocation.run.reverse", {
        runs: [...runs, "yok"],
        reason: "Yanlış",
      })
    ).not.toBeUndefined();
    expect(owed()).toEqual(seen.lines.map(({ amount }) => amount));
    club.call("allocation.run.reverse", { runs, reason: "Yanlış" });
    expect(owed()).toEqual([0, 0, 0, 0]);
    expect(club.call<{ total: number }>("allocation.expenses", {}).total).toBe(
      501
    );
  });

  it("by the owners' shares: the parts add up to it, the tenant pays his own", () => {
    const { club, flats } = building();
    const fuel = spend(club, 100_001, undefined, { description: "Yakıt" });
    expect(
      club.call<{ total: number }>("allocation.expenses", { search: "yakıt" })
        .total
    ).toBe(1);
    const asked = {
      expenses: [fuel],
      key: keyOf(club, "Arsa payına göre"),
      payer: "occupant",
    };
    const seen = club.call<Preview>("allocation.run.preview", asked);
    expect(seen.label).toBe("Yakıt · Aralık 2026");
    expect(
      seen.lines.map(({ amount, basis, name, payer }) => [
        name,
        payer,
        basis,
        amount,
      ])
    ).toEqual([
      ["A Blok / 1", "Ada", "arsa payı 10/100", 10_000],
      ["A Blok / 2", "Kiracı Kemal", "arsa payı 20/100", 20_000],
      ["A Blok / 3", "Cem", "arsa payı 30/100", 30_000],
      ["B Blok / 1", "Derya", "arsa payı 40/100", 40_001],
    ]);
    expect(seen.total).toBe(100_001);
    expect(
      club.why("allocation.run.post", {
        ...asked,
        payer: "owner",
        token: seen.token,
        dueOn: TODAY,
      })
    ).toContain("yeniden hesaplayın");
    const {
      runs: [run],
      count,
    } = club.call<{ runs: [string]; count: number }>("allocation.run.post", {
      ...asked,
      token: seen.token,
      dueOn: "2027-01-10",
    });
    expect(count).toBe(4);
    expect(seen.lines.map(({ account }) => debtOf(club, account))).toEqual([
      10_000, 20_000, 30_000, 40_001,
    ]);
    // It is shared once: it leaves the list, and stays in the till until the run is taken back.
    expect(club.call<{ total: number }>("allocation.expenses", {}).total).toBe(
      0
    );
    expect(club.why("allocation.run.preview", asked)).toContain("dağıtılmış");
    expect(
      club.why("treasury.expense.reverse", { expense: fuel, reason: "yanlış" })
    ).toContain("dağıtımı geri alın");
    const html = print(club, "allocation-basis", run);
    expect(html).toContain("arsa payı 20/100");
    expect(html).toContain("Kiracı Kemal");
    expect(html).toContain("1.000,01 TL");

    // Its key is what the category is shared by the next time.
    spend(club, 5000);
    expect(
      club.call<{ rows: readonly { key: string | null }[] }>(
        "allocation.expenses",
        {}
      ).rows[0]?.key
    ).toBe(asked.key);

    club.pay(seen.lines[0]?.account as string, 10_000, TODAY);
    expect(
      club.call<readonly Posted[]>("allocation.run.list", {})
    ).toMatchObject([
      {
        id: run,
        keyName: "Arsa payına göre",
        total: 100_001,
        count: 4,
        open: 90_001,
        isTakenBack: false,
      },
    ]);
    const line = club
      .engine()
      .data.db.prepare(
        "SELECT id FROM billingschedule_accrual WHERE source_id = ? LIMIT 1"
      )
      .get(run) as { id: string };
    expect(
      club.why("billing.charge.reverse", { accrual: line.id, reason: "yanlış" })
    ).toContain("dağıtımın tamamı");

    club.call("allocation.run.reverse", {
      runs: [run],
      reason: "Yanlış fatura",
    });
    // What was paid stays on the account as money ahead.
    expect(seen.lines.map(({ account }) => debtOf(club, account))).toEqual([
      -10_000, 0, 0, 0,
    ]);
    expect(
      club.call<readonly Posted[]>("allocation.run.list", {})[0]
    ).toMatchObject({ isTakenBack: true, open: 0 });
    expect(print(club, "allocation-basis", run)).toContain(
      "GERİ ALINDI: Yanlış fatura"
    );
    expect(club.call<{ total: number }>("allocation.expenses", {}).total).toBe(
      2
    );
    // Shared again by mistake: the expense and what the flats were asked for go together.
    const again = club.call<{ token: string }>("allocation.run.preview", asked);
    club.call("allocation.run.post", {
      ...asked,
      token: again.token,
      dueOn: "2027-01-10",
    });
    const shared = club.get("treasury.expense", fuel);
    expect(shared["is_shared"]).toBe(true);
    expect(
      club.why("treasury.expense:save", {
        id: shared.id,
        version: shared.version,
        amount: 1,
      })
    ).toContain("dağıtılmış");
    club.call("treasury.expense.reverse", {
      expense: fuel,
      reason: "yanlış",
      withShares: true,
    });
    expect(club.get("treasury.expense", fuel)).toMatchObject({
      is_shared: false,
      is_taken_back: true,
    });
    expect(club.get("units.unit", flats[0])["owed"]).toBe(-10_000);
  });

  it("several at once, in one block, by more than one measure", () => {
    const { club, a } = building();
    const expenses = [
      spend(club, 30_000, "Temizlik"),
      spend(club, 60_000, "Bakım ve onarım"),
    ];
    const key = club.add("allocation.key", {
      name: "A Blok",
      people_part: 5000,
      area_part: 5000,
      block: a,
    }).id;
    const seen = club.call<Preview>("allocation.run.preview", {
      expenses,
      key,
      payer: "owner",
    });
    expect(seen.label).toBe("Temizlik, Bakım ve onarım · Aralık 2026");
    expect(seen.lines.map(({ name }) => name)).toEqual([
      "A Blok / 1",
      "A Blok / 2",
      "A Blok / 3",
    ]);
    expect(seen.lines[1]?.payer).toBe("Bora");
    expect(seen.lines[1]?.basis).toBe("m² 120/300 + kişi 3/6");
    expect(seen.lines.reduce((sum, { amount }) => sum + amount, 0)).toBe(
      90_000
    );
    const third = spend(club, 100, "Kira");
    expect(
      club.call<Preview>("allocation.run.preview", {
        expenses: [...expenses, third],
        key,
        payer: "owner",
      }).label
    ).toBe("3 gider · Aralık 2026");
  });

  it("asks nothing of a flat of no part, and is not written while a share has nobody", () => {
    const { club, b } = building();
    const water = spend(club, 60_000);
    const how = {
      expenses: [water],
      key: keyOf(club, "Kişi sayısına göre"),
      payer: "occupant",
    };
    const seen = club.call<Preview>("allocation.run.preview", how);
    expect(seen.lines.at(-1)).toMatchObject({ payer: "Derya", amount: 0 });
    const post = (asked: Preview): string =>
      club.why("allocation.run.post", {
        ...how,
        token: asked.token,
        dueOn: TODAY,
      });
    for (const name of ["2", "3", "4", "5"])
      club.add("units.unit", {
        name,
        parent: b,
        kind: "apartment",
        people_count: 1,
      });
    expect(post(club.call<Preview>("allocation.run.preview", how))).toContain(
      "B Blok / 2, B Blok / 3, B Blok / 4 ve 1 daire daha"
    );
    // What a measure is missing on is named.
    expect(
      club.why("allocation.run.preview", {
        ...how,
        key: keyOf(club, "Arsa payına göre"),
      })
    ).toContain("B Blok / 2");
    expect(
      club.why("allocation.run.preview", { ...how, key: NOWHERE })
    ).toContain("Dağıtım anahtarı seçin");
    for (const { id, version } of club
      .page("units.unit", { filters: { kind: ["apartment"] } })
      .rows.filter((row) => row["owner"] === null)
      .slice(1))
      club.call("units.unit:remove", { id, version });
    expect(post(club.call<Preview>("allocation.run.preview", how))).toContain(
      "daire var: B Blok / 2. Payları"
    );
  });

  it("needs flats, and an invoice on a share is returned first", () => {
    const empty = openClub();
    const expense = spend(empty, 1000);
    expect(
      empty.why("allocation.run.preview", {
        expenses: [expense],
        key: keyOf(empty, "Eşit"),
        payer: "owner",
      })
    ).toContain("Önce yerler ekleyin");

    const { club } = building();
    const how = {
      expenses: [spend(club, 40_000)],
      key: keyOf(club, "Eşit"),
      payer: "owner",
    };
    const seen = club.call<Preview>("allocation.run.preview", how);
    expect(seen.lines[0]?.basis).toBe("eşit 1/4");
    const {
      runs: [run],
    } = club.call<{ runs: [string] }>("allocation.run.post", {
      ...how,
      token: seen.token,
      dueOn: TODAY,
    });
    const [charge] = club.call<readonly { accrual: string }[]>(
      "billing.invoice.lines",
      { account: seen.lines[0]?.account }
    );
    club.call("billing.invoice.draft", {
      account: seen.lines[0]?.account,
      accruals: [charge?.accrual],
    });
    expect(
      club.why("allocation.run.reverse", { runs: [run], reason: "yanlış" })
    ).toContain("önce o faturayı iptal edin");
  });
});

describe("meters", () => {
  type Sheet = readonly {
    unit: string;
    name: string;
    last: { on: string; value: number } | null;
  }[];

  it("are read flat by flat and share an expense by what each used", () => {
    const { club, flats } = building();
    const expense = spend(club, 100_000);
    const how = {
      expenses: [expense],
      key: keyOf(club, "Su sayacına göre"),
      payer: "owner",
    };
    expect(club.why("allocation.run.preview", how)).toContain("iki okuması");
    const read = (on: string, values: readonly number[]) =>
      club.call("allocation.meter.enter", {
        kind: "water",
        on,
        rows: values.map((value, index) => ({ unit: flats[index], value })),
      });
    read("2026-10-31", [100_000, 200_000, 300_000, 0]);
    read("2026-11-30", [110_000, 220_500, 300_000, 9500]);
    read("2026-12-22", [111_000, 230_500, 301_000, 9500]);
    expect(() => print(club, "allocation-basis", NOWHERE)).toThrow(
      "Dağıtım bulunamadı"
    );
    // The same day's again corrects it.
    read("2026-12-22", [112_000]);
    expect(
      club.call<Sheet>("allocation.meter.sheet", { kind: "water" })[0]
    ).toMatchObject({
      name: "A Blok / 1",
      last: { on: "2026-12-22", value: 112_000 },
    });
    expect(
      club.call<Sheet>("allocation.meter.sheet", { kind: "heat" })[0]?.last
    ).toBeNull();
    expect(club.call("allocation.meter.rounds", { kind: "water" })).toEqual([
      { to: "2026-12-22", from: "2026-12-01" },
      { to: "2026-11-30", from: "2026-11-01" },
    ]);
    const november = club.call<Preview>("allocation.run.preview", {
      ...how,
      round: "2026-11-30",
    });
    expect(november.lines.map(({ amount, basis }) => [basis, amount])).toEqual([
      ["sayaç 10/40", 25_000],
      ["sayaç 20,5/40", 51_250],
      ["sayaç 0/40", 0],
      ["sayaç 9,5/40", 23_750],
    ]);
    expect(
      club
        .call<Preview>("allocation.run.preview", how)
        .lines.map(({ basis }) => basis)
    ).toEqual(["sayaç 2/13", "sayaç 10/13", "sayaç 1/13", "sayaç 0/13"]);
    expect(
      club.why("allocation.run.preview", { ...how, round: "2026-12-01" })
    ).toContain("iki okuması");
    // A meter is no place: the list of places does not show it.
    expect(club.page("units.unit").total).toBe(6);
    const {
      runs: [run],
    } = club.call<{ runs: [string] }>("allocation.run.post", {
      ...how,
      round: "2026-11-30",
      token: november.token,
      dueOn: TODAY,
    });
    expect(print(club, "allocation-basis", run)).toContain(
      "Sayaç okuma dönemi: 01.11.2026 – 30.11.2026"
    );
  });

  it("refuse what cannot be, and one that was changed counts on both sides", () => {
    const { club, flats } = building();
    const enter = (on: string, value: number, unit: string = flats[0]) => ({
      kind: "water",
      on,
      rows: [{ unit, value }],
    });
    club.call("allocation.meter.enter", enter("2026-11-30", 900_000));
    expect(
      club.why("allocation.meter.enter", enter("2026-12-20", 5000))
    ).toContain("A Blok / 1: 5, önceki okumadan düşük");
    expect(
      club.why("allocation.meter.enter", enter("2026-10-30", 950_000))
    ).toContain("sonraki okumadan yüksek");
    expect(
      club.why("allocation.meter.enter", enter("2026-12-23", 950_000))
    ).toContain("bugünden sonra");
    expect(
      club.why("allocation.meter.enter", enter(TODAY, 1, NOWHERE))
    ).toContain("Daire bulunamadı");
    const change = { kind: "water", on: "2026-12-10", last: 903_000, first: 0 };
    expect(
      club.why("allocation.meter.replace", { ...change, unit: flats[1] })
    ).toContain("henüz okuması yok");
    club.call("allocation.meter.replace", { ...change, unit: flats[0] });
    club.call("allocation.meter.enter", enter("2026-12-20", 4000));
    // 3 before it was taken off, 4 after: 7 in all, though the figures went down.
    for (const [index, unit] of flats.slice(1).entries()) {
      club.call("allocation.meter.enter", enter("2026-11-30", 0, unit));
      club.call(
        "allocation.meter.enter",
        enter("2026-12-20", (index + 1) * 1000, unit)
      );
    }
    const key = club.add("allocation.key", {
      name: "Su, okuma",
      meter_part: 10_000,
      meter: "water",
    }).id;
    const { lines } = club.call<Preview>("allocation.run.preview", {
      expenses: [spend(club, 13_000)],
      key,
      payer: "owner",
      round: "2026-12-20",
    });
    expect(lines[0]?.basis).toBe("sayaç 7/13");
  });
});

describe("funds", () => {
  type View = {
    readonly asked: number;
    readonly collected: number;
    readonly spent: number;
    readonly levies: readonly Posted[];
    readonly expenses: readonly { readonly amount: number }[];
  };

  it("S12: ask the owners in months, and say what came and where it went", () => {
    const { club } = building();
    const roof = club.add("treasury.category", { name: "Çatı işleri" }).id;
    const fund = club.add("fund.fund", {
      name: "Çatı yenileme",
      target: 500_000,
      expense_items: [roof],
    });
    expect(fund).toMatchObject({
      expense_items: [roof],
      active: true,
      asked: 0,
      left: 0,
    });
    expect(print(club, "fund-report", fund.id)).toContain(
      "Henüz para istenmedi."
    );
    const why = (values: Record<string, unknown>): string =>
      club.why("fund.fund:save", { id: null, version: null, ...values });
    expect(why({ name: "çatı yenileme" })).toContain("Bu adda bir fon var");
    expect(why({ name: "Boya", expense_items: [roof] })).toContain(
      "“Çatı yenileme” fonunun"
    );
    const levy = {
      fund: fund.id,
      amount: 200_000,
      key: keyOf(club, "Arsa payına göre"),
      payer: "owner",
    };
    const seen = club.call<Preview>("fund.levy.preview", levy);
    expect(seen.label).toBe("Çatı yenileme · Aralık 2026");
    // The one who rents pays nothing for the roof.
    expect(seen.lines.map(({ payer }) => payer)).toEqual([
      "Ada",
      "Bora",
      "Cem",
      "Derya",
    ]);
    const {
      runs: [run],
      count,
    } = club.call<{ runs: [string]; count: number }>("fund.levy.post", {
      ...levy,
      token: seen.token,
      dueOn: "2026-12-31",
      months: 3,
    });
    expect(count).toBe(4);
    const ada = seen.lines[0]?.account as string;
    expect(
      club.call<{
        debts: readonly { open: number; dueOn: string; label: string }[];
      }>("party.account.state", { account: ada }).debts
    ).toMatchObject([
      { open: 6666, dueOn: "2026-12-31" },
      { open: 6667, dueOn: "2027-01-31" },
      { open: 6667, dueOn: "2027-02-28" },
    ]);
    club.pay(ada, 6666, TODAY);
    spend(club, 5000, "Çatı işleri", { description: "Keşif" });
    // What a fund pays for is not shared a second time.
    expect(club.call<{ total: number }>("allocation.expenses", {}).total).toBe(
      0
    );
    expect(club.call<readonly Posted[]>("allocation.run.list", {})).toEqual([]);
    const view = club.call<View>("fund.view", { fund: fund.id });
    expect(view).toMatchObject({
      asked: 200_000,
      collected: 6666,
      spent: 5000,
      levies: [{ id: run, count: 4, total: 200_000, open: 193_334 }],
      expenses: [{ amount: 5000 }],
    });
    expect(club.get("fund.fund", fund.id)["left"]).toBe(1666);
    const html = print(club, "fund-report", fund.id);
    expect(html).toContain("Hedef: 5.000,00 TL");
    expect(html).toContain("kalan 16,66 TL");
    expect(html).toContain("Keşif");
    expect(
      club.why("fund.fund:remove", {
        id: fund.id,
        version: club.get("fund.fund", fund.id).version,
      })
    ).toContain("Para istenmiş fon silinmez");

    // Asked again it is entered as the same item.
    const again = (): string => {
      // A kuruş each: two of the three months ask for nothing.
      const small = { ...levy, amount: 4, key: keyOf(club, "Eşit") };
      const { token } = club.call<Preview>("fund.levy.preview", small);
      return club.call<{ runs: [string] }>("fund.levy.post", {
        ...small,
        token,
        dueOn: TODAY,
        months: 3,
      }).runs[0];
    };
    const second = again();
    const items = () =>
      club
        .page("catalog.revenue-item")
        .rows.filter((row) => row["name"] === "Çatı yenileme");
    expect(items().length).toBe(1);
    club.call("allocation.run.reverse", { runs: [second], reason: "Fazla" });
    expect(print(club, "allocation-basis", second)).toContain("Derya");
    expect(print(club, "fund-report", fund.id)).not.toContain("0,04 TL");
    club.change("fund.fund", club.get("fund.fund", fund.id), {
      name: "Çatı",
      active: false,
    });
    expect(club.why("fund.levy.preview", levy)).toContain("kullanımda değil");
    const idle = club.add("fund.fund", { name: "Boya" });
    expect(print(club, "fund-report", idle.id)).not.toContain("Hedef");
    club.call("fund.fund:remove", { id: idle.id, version: idle.version });
    expect(club.why("fund.view", { fund: NOWHERE })).toContain(
      "Fon bulunamadı"
    );
  });
});

describe("the year's budget", () => {
  it("is written once, changed as a revision and held against what came of it", () => {
    const { club } = building();
    const fuel = categoryOf(club, "Elektrik, su, doğal gaz");
    const care = categoryOf(club, "Bakım ve onarım");
    const equal = keyOf(club, "Eşit");
    const rent = club.add("treasury.category", {
      name: "Baz istasyonu kirası",
      kind: "income",
    }).id;
    expect(
      club.why("allocation.budget.save", { year: "2026", items: [] })
    ).toContain("En az bir kaleme tutar yazın.");
    expect(() => print(club, "operating-plan", "2026")).toThrow(
      "bütçesi yazılmamış"
    );
    club.call("allocation.budget.save", {
      year: "2026",
      items: [
        { id: fuel, amount: 1_200_000 },
        { id: care, amount: 240_000, key: equal },
      ],
    });
    spend(club, 50_000);
    const wrong = spend(club, 7000);
    club.call("treasury.expense.reverse", { expense: wrong, reason: "yanlış" });
    const changed = club.call<Budget>("allocation.budget.save", {
      year: "2026",
      decisionNo: "2026/3",
      items: [
        { id: rent, amount: 144_000 },
        { id: care, amount: 240_000, key: equal },
      ],
    });
    expect(changed).toMatchObject({ isWritten: true, decisionNo: "2026/3" });
    expect(
      changed.items.flatMap(({ amount, name }) =>
        amount === null ? [] : [[name, amount]]
      )
    ).toEqual(
      expect.arrayContaining([
        ["Elektrik, su, doğal gaz", 1_200_000],
        ["Bakım ve onarım", 240_000],
        ["Baz istasyonu kirası", 144_000],
      ])
    );
    const report = club.call<{ rows: readonly Row[] }>(
      "dashboard.report.page",
      {
        id: "budget",
        request: {
          filters: { period: { from: "2026-01-01", to: "2026-12-31" } },
          grouping: "item",
        },
      }
    );
    expect(JSON.stringify(report.rows)).toContain("1150000");
    const next = club.call<Budget>("allocation.budget", { year: "2027" });
    expect(next.isWritten).toBe(false);
    expect(next.items.find(({ id }) => id === fuel)).toMatchObject({
      amount: null,
      before: 50_000,
    });
    expect(next.items.find(({ id }) => id === care)?.key).toBe(equal);
    // A category put away since keeps its place in the year it was written in.
    const gone = club.get("treasury.category", rent);
    club.call("treasury.category:remove", { id: rent, version: gone.version });
    expect(
      club
        .call<Budget>("allocation.budget", { year: "2026" })
        .items.some(({ id }) => id === rent)
    ).toBe(true);
    // KMK art. 20 and 37: fuel by the shares, care evenly, the rent taken off by the shares.
    const html = print(club, "operating-plan", "2026");
    expect(html).toContain("Genel kurul karar no: 2026/3");
    expect(html).toContain("daireler dışından beklenen gelir 1.440,00 TL");
    // Flat 1 of A: 10% of 12.000 + a quarter of 2.400 − 10% of 1.440.
    expect(html).toContain("1.656,00 TL");
    expect(html).toContain("138,00 TL");
    expect(html).toContain("12.960,00 TL");
    expect(html).not.toContain("tahmin edilmiştir");
  });

  it("guesses a metered item by the shares, and a key taken away is asked again", () => {
    const { a, b, club, flats } = building();
    const fuel = categoryOf(club, "Elektrik, su, doğal gaz");
    const heat = keyOf(club, "Merkezi ısıtma");
    club.call("allocation.budget.save", {
      year: "2027",
      items: [{ id: fuel, amount: 100_000, key: heat }],
    });
    const guessed = print(club, "operating-plan", "2027");
    expect(guessed).not.toContain("beklenen gelir");
    expect(guessed).toContain("400,00 TL");
    expect(guessed).toContain("tahmin edilmiştir");
    const of = (name: string): Row =>
      club.get("allocation.key", keyOf(club, name));
    club.call("allocation.key:remove", {
      id: heat,
      version: of("Merkezi ısıtma").version,
    });
    expect(
      club
        .call<Budget>("allocation.budget", { year: "2027" })
        .items.find(({ id }) => id === fuel)?.key
    ).toBeNull();
    // Without the shares' own key the first one left is taken.
    club.call("allocation.key:remove", {
      id: keyOf(club, "Arsa payına göre"),
      version: of("Arsa payına göre").version,
    });
    const area = print(club, "operating-plan", "2027");
    expect(area).toContain("250,00 TL");
    const water = keyOf(club, "Su sayacına göre");
    club.call("allocation.budget.save", {
      year: "2027",
      items: [{ id: fuel, amount: 100_000, key: water }],
    });
    expect(() => print(club, "operating-plan", "2027")).toThrow("iki okuması");
    // What one block alone pays for asks nothing of the other, where a flat has no owner yet.
    club.add("units.unit", { name: "9", parent: b, kind: "apartment" });
    club.call("allocation.budget.save", {
      year: "2027",
      items: [
        {
          id: fuel,
          amount: 90_000,
          key: club.add("allocation.key", {
            name: "A Blok",
            equal_share: 10_000,
            block: a,
          }).id,
        },
      ],
    });
    const blocks = print(club, "operating-plan", "2027");
    expect(blocks).toContain("300,00 TL");
    expect(blocks).toContain("0,00 TL");
    // One flat was never read: it is named.
    for (const [on, value] of [
      ["2026-11-30", 0],
      ["2026-12-20", 5000],
    ] as const)
      club.call("allocation.meter.enter", {
        kind: "water",
        on,
        rows: flats.slice(1).map((unit) => ({ unit, value })),
      });
    const expenses = [spend(club, 1000)];
    const unread = (): string =>
      club.why("allocation.run.preview", {
        expenses,
        key: water,
        payer: "owner",
      });
    expect(unread()).toContain("A Blok / 1");
    club.call("allocation.meter.enter", {
      kind: "water",
      on: "2026-12-20",
      rows: [{ unit: flats[0], value: 10 }],
    });
    expect(unread()).toContain("A Blok / 1");
  });
});

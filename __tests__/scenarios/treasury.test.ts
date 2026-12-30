import { createStore } from "@handijitcom/data/sqlite";
import { TREASURY_TABLES } from "@handijitcom/domain-treasury/sqlite";
import { RECEIPT_ROLL } from "@handijitcom/engine-membership-courses-and-dues";
import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Till = {
  readonly accountId: string;
  readonly summary: {
    readonly session: { readonly id: string };
    readonly expected: number;
  };
  readonly comparisons: readonly { label: string; expected: number }[];
};
type Line = {
  readonly id: string;
  readonly version: number;
  readonly amount: number;
  readonly status: string;
  readonly sender: string | null;
  readonly suggested: { account: string; name: string; isSure: boolean } | null;
};
type Lines = {
  readonly rows: readonly Line[];
  readonly total: number;
  readonly waiting: number;
};
type Read = {
  readonly count: number;
  readonly known: number;
  readonly from: string | null;
  readonly to: string | null;
  readonly mapping: Record<string, number | null>;
  readonly headers: readonly string[];
};
type Held = {
  readonly id: string;
  readonly remaining: number;
  readonly status: string;
  readonly events: readonly {
    id: string;
    kind: string;
    canTakeBack: boolean;
  }[];
};

const day = (club: Club): readonly Till[] =>
  club.call<{ tills: readonly Till[] }>("treasury.session.read", {}).tills;
const close = (
  club: Club,
  counted: number,
  comparisons: unknown[] = [],
  note: string | null = null
) =>
  club.call<{ id: string; difference: number }[]>("treasury.session.close", {
    counts: [
      {
        sessionId: day(club)[0]?.summary.session.id,
        counted,
        comparisons,
        note,
      },
    ],
  });
const till = (club: Club): Row => club.page("treasury.account").rows[0] as Row;
const bank = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("treasury.account", {
    name: "Ziraat",
    kind: "bank",
    opening_balance: 0,
    ...values,
  });
const category = (club: Club, name = "Kira"): Row =>
  club
    .page("treasury.category", { limit: 100 })
    .rows.find((row) => row["name"] === name) as Row;
const accountOf = (club: Club, name: string): string =>
  club.accountOf(club.person(name).id);
const balance = (club: Club, account: string): number =>
  club.call<{ balance: number }>("party.account.state", { account }).balance;
const collect = (
  club: Club,
  account: string,
  amount: number,
  method = "cash"
) =>
  club.call<{ movement: string }>("billing.collect", {
    account,
    amount,
    method,
  }).movement;
const paper = (club: Club, output: string, record: string): string =>
  club.call<{ html: string }>("outputs.render", { output, record }).html;

describe("tills, banks and expenses", () => {
  it("says why a till that holds money stays in use, in the program's own words", () => {
    const club = openClub();
    const held = bank(club, { opening_balance: 5_000 });
    const stop = () =>
      club.change("treasury.account", held, { is_active: false });
    expect(stop).toThrow(/“Ziraat” içinde hâlâ/u);
    expect(stop).not.toThrow(/hesab/u);
  });

  it("keeps the accounts, and a bank may hold more than the program knows", () => {
    const club = openClub();
    day(club);
    const ziraat = bank(club);
    const expense = club.add("treasury.expense", {
      date: TODAY,
      category: category(club).id,
      amount: 900_000,
      account: ziraat.id,
      vat_rate: 2000,
      party_name: "Ev sahibi",
    });
    expect(expense).toMatchObject({
      category_name: "Kira",
      account_name: "Ziraat",
      amount: 900_000,
      description: "Kira",
      is_taken_back: false,
    });
    expect(club.get("treasury.account", ziraat.id)["balance"]).toBe(-900_000);
    expect(
      club.refusal("treasury.expense:save", {
        id: null,
        version: null,
        date: TODAY,
        category: category(club).id,
        amount: 100,
        account: till(club).id,
      })
    ).not.toBe("");
    expect(
      club.page("treasury.expense", {
        filters: {
          date: { from: TODAY, to: TODAY },
          category: [category(club).id],
          account: [ziraat.id],
        },
      }).total
    ).toBe(1);
    expect(
      club.refusal("treasury.expense:remove", {
        id: expense.id,
        version: expense.version,
      })
    ).toBe("WRONG_STATUS");
    club.call("treasury.expense.reverse", {
      expense: expense.id,
      reason: "Yanlış",
    });
    expect(club.get("treasury.account", ziraat.id)["balance"]).toBe(0);
    expect(club.get("treasury.expense", expense.id)["is_taken_back"]).toBe(
      true
    );
    const passive = club.change(
      "treasury.account",
      club.get("treasury.account", ziraat.id),
      { is_active: false }
    );
    const given = {
      id: null,
      version: null,
      date: TODAY,
      category: category(club).id,
      amount: 100,
    };
    expect(
      club.why("treasury.category:get", "0198f0a0-0000-7000-8000-000000000000")
    ).toContain("Kayıt bulunamadı");
    expect(
      club.refusal("treasury.expense:save", { ...given, account: passive.id })
    ).toBe("WRONG_STATUS");
    expect(
      club.refusal("treasury.transfer", {
        from: "yok",
        to: passive.id,
        amount: 1,
        date: TODAY,
      })
    ).toBe("NOT_FOUND");
    expect(
      club.refusal("treasury.expense:save", {
        ...given,
        account: till(club).id,
        date: "2027-01-02",
      })
    ).toBe("INVALID");
  });

  it("writes an expense anew when it is put right", () => {
    const club = openClub();
    const ziraat = bank(club);
    const wrong = club.add("treasury.expense", {
      date: TODAY,
      category: category(club).id,
      amount: 50_000,
      account: ziraat.id,
      party_name: "Ev sahibi",
    });
    const right = club.change("treasury.expense", wrong, { amount: 5_000 });
    expect(right).toMatchObject({
      amount: 5_000,
      party_name: "Ev sahibi",
      is_taken_back: false,
    });
    expect(club.get("treasury.expense", wrong.id)["is_taken_back"]).toBe(true);
    expect(club.get("treasury.account", ziraat.id)["balance"]).toBe(-5_000);
    expect(
      club.why("treasury.expense:save", {
        id: wrong.id,
        version: wrong.version,
        amount: 1,
      })
    ).toContain("yeniden yazın");
  });

  it("puts money in a till by hand and takes it out, which is no income and no expense", () => {
    const club = openClub();
    day(club);
    const move = (values: Record<string, unknown>) => ({
      account: till(club).id,
      isIn: true,
      amount: 500_000,
      date: TODAY,
      ...values,
    });
    expect(club.why("treasury.move", move({ isIn: false }))).toContain(
      "Para girişi ya da çıkışı"
    );
    expect(club.why("treasury.move", move({ date: "2027-01-02" }))).toContain(
      "bugünden sonra"
    );
    club.call("treasury.move", move({ description: "Kasadaki para" }));
    club.call("treasury.move", move({}));
    const { id: out } = club.call<{ id: string }>(
      "treasury.move",
      move({ isIn: false, amount: 20_000 })
    );
    expect(till(club)["balance"]).toBe(980_000);
    club.call("treasury.expense.reverse", { expense: out, reason: "" });
    expect(till(club)["balance"]).toBe(1_000_000);
    const moves =
      club.call<
        { description: string; amount: number; isTakenBack: boolean }[]
      >("treasury.move.list");
    expect(moves).toHaveLength(3);
    expect(moves).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          description: "Kasadaki para",
          amount: 500_000,
          isTakenBack: false,
        }),
        expect.objectContaining({
          description: "Para çıkışı",
          amount: -20_000,
          isTakenBack: true,
        }),
        expect.objectContaining({ description: "Para girişi" }),
      ])
    );
    expect(club.page("treasury.expense").total).toBe(0);
  });

  it("keeps the kinds of expense: renamed, removed and brought back", () => {
    const club = openClub();
    const rent = category(club);
    expect(
      club.change("treasury.category", rent, { name: "Kira ve aidat" })["name"]
    ).toBe("Kira ve aidat");
    expect(
      club.refusal("treasury.category:save", {
        ...club.get("treasury.category", rent.id),
        kind: "income",
      })
    ).toBe("INVALID");
    const { version } = club.get("treasury.category", rent.id);
    club.call("treasury.category:remove", { id: rent.id, version });
    expect(category(club, "Kira ve aidat")).toBeUndefined();
    const back = club.add("treasury.category", {
      name: "kira ve aidat",
      kind: "expense",
    });
    expect(back.id).toBe(rent.id);
    expect(
      club.page("treasury.category", {
        search: "kira",
        filters: { kind: ["expense"] },
      }).total
    ).toBe(1);
    expect(
      club.page("treasury.category", { filters: { kind: ["income"] } }).total
    ).toBe(0);
    club.add("treasury.category", { name: "Kantin", kind: "income" });
    expect(club.page("treasury.category", { search: "kantin" }).total).toBe(1);
  });

  it("moves money between them", () => {
    const club = openClub();
    const ziraat = bank(club, { opening_balance: 100_000 });
    day(club);
    // A till opened since has no day yet: the money put in it opens one.
    const canteen = club.add("treasury.account", {
      name: "Kantin kasası",
      kind: "cash",
    });
    const { treasury } = club.engine().services;
    expect(treasury.currentSession(canteen.id as never)).toBeNull();
    for (const [from, to] of [
      [ziraat.id, canteen.id],
      [canteen.id, ziraat.id],
    ])
      club.call("treasury.transfer", {
        from,
        to,
        amount: 5_000,
        date: TODAY,
      });
    expect(treasury.currentSession(canteen.id as never)).not.toBeNull();
    club.call("treasury.transfer", {
      from: ziraat.id,
      to: till(club).id,
      amount: 40_000,
      date: TODAY,
    });
    expect(club.get("treasury.account", ziraat.id)["balance"]).toBe(60_000);
  });
});

describe("the day end", () => {
  it("counts the till, holds the card total against the POS and locks the day", () => {
    const club = openClub();
    const ada = accountOf(club, "Ada");
    const cash = collect(club, ada, 50_000);
    collect(club, ada, 30_000, "card");
    const [open] = day(club) as [Till];
    // Printed before it is closed, it is what the till holds so far.
    expect(paper(club, "cash-close", open.summary.session.id)).toContain(
      "500,00"
    );
    expect(open.comparisons).toEqual([{ label: "Kart", expected: 30_000 }]);
    const [closed] = close(
      club,
      49_000,
      [{ label: "Kart", expected: 30_000, reported: 30_000 }],
      "Bozuk para eksik"
    );
    expect(closed?.difference).toBe(-1_000);
    expect(paper(club, "cash-close", closed?.id as string)).toContain("490,00");
    expect(
      club.call<{ total?: number; rows?: unknown[] }>(
        "treasury.session.list",
        {}
      )
    ).toBeTruthy();
    // The guard: whoever writes, the closing stays as it was counted.
    const { data } = club.engine();
    expect(() => {
      createStore(data, TREASURY_TABLES.session as never).update(
        closed?.id as string,
        (
          data.db
            .prepare("SELECT version FROM treasury_session WHERE id = ?")
            .get(closed?.id as string) as { version: number }
        ).version,
        { counted: 1 }
      );
    }).toThrow("kapanmış gün değişmez");
    collect(club, ada, 50_000);
    // A payment of the closed day goes back with a row of its own day.
    club.call("billing.collect.reverse", { movement: cash, reason: "İade" });
    expect(
      data.db
        .prepare("SELECT counted AS n FROM treasury_session WHERE id = ?")
        .get(closed?.id as string)
    ).toEqual({ n: 49_000 });
  });
});

describe("a day end that was counted wrong", () => {
  it("is taken back while it is the last, and closed anew with a paper of its own", () => {
    const club = openClub();
    const ada = accountOf(club, "Ada");
    const money = collect(club, ada, 50_000);
    const [wrong] = close(club, 5_000, [], "Yanlış yazıldı");
    const first = wrong?.id as string;
    const old = paper(club, "cash-close", first);
    expect(old).toContain("Eksik 450,00");
    // The till holds less than the payment: a mistake is taken back all the same.
    club.call("billing.collect.reverse", { movement: money, reason: "" });
    expect(till(club)["balance"]).toBe(-45_000);
    club.call("treasury.session.reopen", { session: first });
    expect(till(club)["balance"]).toBe(0);
    collect(club, ada, 50_000);
    const [right] = close(club, 50_000);
    expect(right?.difference).toBe(0);
    expect(paper(club, "cash-close", right?.id as string)).not.toContain(
      "Eksik"
    );
    const second = close(club, 50_000)[0]?.id as string;
    const { rows } = club.call<{ rows: { id: string; isLast: boolean }[] }>(
      "treasury.session.list",
      {}
    );
    expect(rows.filter(({ isLast }) => isLast).map(({ id }) => id)).toEqual([
      second,
    ]);
    expect(
      club.why("treasury.session.reopen", { session: right?.id })
    ).toContain("SESSION_NOT_LAST");
  });
});

describe("money an account is owed", () => {
  it("is given back the way it came, or by hand; a low till asks first", () => {
    const club = openClub();
    const ada = accountOf(club, "Ada");
    collect(club, ada, 30_000);
    const owed = (): number =>
      -club.call<{ balance: number }>("party.account.state", { account: ada })
        .balance;
    const give = { account: ada, amount: 10_000 };
    const { movements } = club.call<{ movements: string[] }>(
      "billing.giveBack",
      give
    );
    expect(movements).toHaveLength(1);
    expect([owed(), till(club)["balance"]]).toEqual([20_000, 20_000]);
    expect(club.why("billing.giveBack", { ...give, amount: 20_001 })).toContain(
      "REFUND_TOO_MUCH"
    );
    // Taken out by the owner meanwhile: the till holds less than what is given.
    club.call("treasury.move", {
      account: till(club).id,
      isIn: false,
      amount: 15_000,
      date: TODAY,
    });
    const byHand = { ...give, method: "cash" };
    expect(club.why("billing.giveBack", byHand)).toContain(
      '"accept":"insufficient_balance"'
    );
    club.call("billing.giveBack", {
      ...byHand,
      accept: ["insufficient_balance"],
    });
    expect(owed()).toBe(10_000);
    // By card and whole: the payment itself is cancelled, with no receipt of a second one.
    const can = accountOf(club, "Can");
    collect(club, can, 5_000, "card");
    club.call("billing.giveBack", { account: can, amount: 5_000 });
    expect(club.call("party.account.state", { account: can })).toMatchObject({
      balance: 0,
    });
  });
});

describe("an expense a till does not hold", () => {
  it("is asked about, and written once it is said yes to; a change of it too", () => {
    const club = openClub();
    collect(club, accountOf(club, "Ada"), 1_000);
    const spent = (more: object, row?: Row): Record<string, unknown> => ({
      id: row?.id ?? null,
      version: row?.version ?? null,
      date: TODAY,
      category: club
        .page("treasury.category")
        .rows.find(({ kind }) => kind === "expense")?.id,
      amount: 10_000,
      account: till(club).id,
      ...more,
    });
    const yes = { accept: ["insufficient_balance"] };
    expect(club.why("treasury.expense:save", spent({}))).toContain(
      '"accept":"insufficient_balance"'
    );
    const made = club.call<Row>("treasury.expense:save", spent(yes));
    expect(till(club)["balance"]).toBe(-9_000);
    const more = { amount: 12_000 };
    expect(club.why("treasury.expense:save", spent(more, made))).toContain(
      "insufficient_balance"
    );
    // What was refused changed nothing.
    expect(till(club)["balance"]).toBe(-9_000);
    club.call("treasury.expense:save", spent({ ...more, ...yes }, made));
    expect(till(club)["balance"]).toBe(-11_000);
  });
});

describe("the day end of two tills", () => {
  it("keeps the money in the first till and closes both, each with its own difference", () => {
    const club = openClub();
    const ada = accountOf(club, "Ada");
    collect(club, ada, 20_000);
    // Its name sorts before the first one's; it takes nothing it is not given.
    const canteen = club.add("treasury.account", {
      name: "Akşam kasası",
      kind: "cash",
    });
    collect(club, ada, 30_000);
    collect(club, ada, 10_000, "card");
    const tills = day(club);
    expect(tills.map(({ summary }) => summary.expected)).toEqual([50_000, 0]);
    expect(tills.map(({ accountId }) => accountId === canteen.id)).toEqual([
      false,
      true,
    ]);
    expect(tills.map(({ comparisons }) => comparisons.length)).toEqual([1, 0]);
    const closed = club.call<{ id: string; difference: number }[]>(
      "treasury.session.close",
      {
        counts: tills.map(({ summary }, at) => ({
          sessionId: summary.session.id,
          counted: at === 0 ? 49_500 : 700,
          note: "Bozuk para",
        })),
      }
    );
    expect(closed.map(({ difference }) => difference)).toEqual([-500, 700]);
    expect(paper(club, "cash-close", closed[0]?.id as string)).toContain(
      "Eksik 5,00"
    );
    expect(paper(club, "cash-close", closed[1]?.id as string)).toContain(
      "Fazla 7,00"
    );
    // Counted on a page, printed again on the roll of a receipt printer: the same figures.
    club.call("core.settings.save", { key: RECEIPT_ROLL, value: true });
    const rolls = club.call<{ html: string; widthMm: number }>(
      "outputs.merge",
      {
        items: closed.map(({ id: record }) => ({
          output: "cash-close",
          record,
        })),
      }
    );
    expect(rolls.widthMm).toBe(80);
    expect(rolls.html).toMatch(/5,00[^]*7,00/u);
  });
});

/** Defects found in the till of the retail engine, asked of this one. */
describe("the day end of an unusual day", () => {
  const morning = (on: string): number => Date.parse(`${on}T07:00:00Z`);

  it("closes a day that only gave yesterday's money back", () => {
    let now = morning("2026-12-21");
    const club = openClub({ now: () => now });
    const ada = accountOf(club, "Ada");
    const cash = collect(club, ada, 50_000);
    const card = collect(club, ada, 30_000, "card");
    close(club, 50_000, [
      { label: "Kart", expected: 30_000, reported: 30_000 },
    ]);
    now = morning(TODAY);
    for (const movement of [cash, card])
      club.call("billing.collect.reverse", { movement, reason: "Vazgeçti" });
    // The POS's slip has no sales to hold the card's total against.
    const [open] = day(club) as [Till];
    expect(open.comparisons).toEqual([]);
    // A sale and a refund on one day are one sum, as the slip has them.
    collect(club, ada, 45_000, "card");
    expect(day(club)[0]?.comparisons).toEqual([
      { label: "Kart", expected: 15_000 },
    ]);
    expect(close(club, 0)[0]?.difference).toBe(0);
  });

  it("holds the card against the POS of all a till's day, though it went past midnight", () => {
    let now = morning("2026-12-20");
    const club = openClub({ now: () => now });
    const ada = accountOf(club, "Ada");
    // The first is paid by card, before any cash opened the till.
    collect(club, ada, 10_000, "card");
    collect(club, ada, 5_000);
    now = morning("2026-12-21");
    collect(club, ada, 20_000, "card");
    const [open] = day(club) as [Till];
    expect(open.comparisons).toEqual([{ label: "Kart", expected: 30_000 }]);
    close(club, 5_000);
    // What was closed is asked no more, on the same day either.
    now += 60_000;
    collect(club, ada, 7_000, "card");
    expect(day(club)[0]?.comparisons).toEqual([
      { label: "Kart", expected: 7_000 },
    ]);
    now = morning(TODAY);
    collect(club, ada, 1_000, "card");
    expect(day(club)[0]?.comparisons).toEqual([
      { label: "Kart", expected: 8_000 },
    ]);
    // The POS's money moved to the bank is no refund.
    const pos = club
      .page("treasury.account", { limit: 50 })
      .rows.find((row) => row["kind"] === "pos") as Row;
    club.call("treasury.transfer", {
      from: pos.id,
      to: bank(club).id,
      amount: 2_000,
      date: TODAY,
    });
    expect(day(club)[0]?.comparisons).toEqual([
      { label: "Kart", expected: 8_000 },
    ]);
  });
});

describe("deposits", () => {
  it("holds money that is no payment, gives it back in parts and takes either back", () => {
    const club = openClub();
    const ada = accountOf(club, "Ada");
    club.owe(ada, 100_000, TODAY);
    const { id, movement } = club.call<{ id: string; movement: string }>(
      "treasury.deposit.receive",
      { account: ada, amount: 60_000, method: "cash", note: "Dolap anahtarı" }
    );
    expect(balance(club, ada)).toBe(100_000);
    expect(paper(club, "payment", movement)).toContain("600,00");
    const refund = club.call<{ movement: string }>("treasury.deposit.refund", {
      deposit: id,
      amount: 20_000,
      method: "cash",
    });
    expect(paper(club, "payment", refund.movement)).toContain("200,00");
    const held = (): Held =>
      club.call<Held[]>("treasury.deposit.list", { account: ada })[0] as Held;
    expect(held()).toMatchObject({ remaining: 40_000, status: "open" });
    expect(held().events.map(({ canTakeBack }) => canTakeBack)).toEqual([
      false,
      true,
    ]);
    club.call("treasury.deposit.reverse", {
      event: held().events[1]?.id,
      reason: "Yanlış tutar",
    });
    expect(held().remaining).toBe(60_000);
    club.call("treasury.deposit.reverse", {
      event: held().events[0]?.id,
      reason: "Alınmadı",
    });
    expect(club.call("treasury.deposit.list", {})).toEqual([]);
    expect(
      club.refusal("treasury.deposit.receive", {
        account: "yok",
        amount: 1,
        method: "cash",
      })
    ).toBe("NOT_FOUND");
    const family = club.add("party.account", {
      kind: "family",
      name: "Kaya ailesi",
      contact: club.person("Ayşe Kaya").id,
    });
    club.call("treasury.deposit.receive", {
      account: family.id,
      amount: 5_000,
      method: "cash",
    });
    expect(club.call("treasury.deposit.list", {})).toMatchObject([
      { name: "Kaya ailesi" },
    ]);
  });
});

describe("the bank's statement", () => {
  const HEADERS = ["Tarih", "Açıklama", "Gönderen", "Tutar", "Bakiye"];
  const dated = (index: number): string =>
    `${String((index % 20) + 1).padStart(2, "0")}.12.2026`;

  it("S14: 60 lines, 50 known by their words, 10 by hand; the hand's are learned", () => {
    const club = openClub();
    const ziraat = bank(club);
    const names = Array.from({ length: 60 }, (_, index) =>
      index < 50
        ? `${["Ada", "Ece", "Can", "Mert", "Defne"][index % 5] as string} ${["Kaya", "Demir", "Şahin", "Çelik", "Yıldız", "Aydın", "Özkan", "Arslan", "Doğan", "Kılıç"][Math.floor(index / 5)] as string}`
        : `Gizli ${index}`
    );
    const accounts = names.map((name) => {
      const account = accountOf(club, name);
      club.owe(account, 100_000, "2026-11-01", "2026-11-05");
      club.owe(account, 100_000, "2026-12-01", "2026-12-05");
      return account;
    });
    const rows = [
      ["Ziraat Bankası", null, null, null, null],
      HEADERS,
      ...names.map((name, index) => [
        dated(index),
        index < 50 ? `EFT ${name.toLocaleUpperCase("tr")} aidat` : "HAVALE",
        index < 50 ? null : `Firma${index} Ticaret`,
        1000,
        (index + 1) * 1000,
      ]),
    ];
    const read = club.call<Read>("treasury.statement.read", {
      account: ziraat.id,
      rows,
    });
    expect(read).toMatchObject({
      count: 60,
      known: 0,
      isRemembered: false,
      headers: HEADERS,
      from: "2026-12-01",
      to: "2026-12-20",
    });
    const file = { account: ziraat.id, rows, fileName: "aralik.xlsx" };
    const added = club.call<{ id: string }>("treasury.statement.add", file);
    expect(added).toMatchObject({ added: 60, known: 0 });
    const page = (values = {}): Lines =>
      club.call("treasury.statement.lines", { account: ziraat.id, ...values });
    expect(club.call<{ waiting: unknown[] }>("dashboard.tiles")).toBeTruthy();
    const { rows: lines, waiting } = page({ statuses: ["waiting"] });
    expect(waiting).toBe(60);
    const sure = lines.filter(({ suggested }) => suggested !== null);
    expect(sure).toHaveLength(50);
    // One line is looked for by its sender, the others by what the bank wrote.
    expect(page({ search: "Firma55" })).toMatchObject({
      total: 1,
      rows: [{ sender: "Firma55 Ticaret" }],
    });
    expect(page({ search: "HAVALE" }).rows).toHaveLength(10);
    expect(page({ search: "Firma99" })).toMatchObject({ total: 0, rows: [] });
    expect(
      club.call("treasury.statement.match", {
        decisions: sure.map(({ id, suggested }) => ({
          line: id,
          account: suggested?.account,
        })),
      })
    ).toEqual({ count: 50 });
    // The oldest debt of each is closed, the money is in the bank.
    for (const account of accounts.slice(0, 50))
      expect(club.call("party.account.state", { account })).toMatchObject({
        balance: 100_000,
        debts: [{ dueOn: "2026-12-05", open: 100_000 }],
      });
    const left = page({ statuses: ["waiting"], statement: added.id });
    expect(left.rows).toHaveLength(10);
    club.call("treasury.statement.match", {
      decisions: left.rows.map(({ id, sender }) => ({
        line: id,
        account: accounts[Number((sender as string).slice(5, 7))],
      })),
    });
    expect(page()).toMatchObject({ total: 60, waiting: 0 });
    expect(club.get("treasury.account", ziraat.id)["balance"]).toBe(6_000_000);
    // The same file opens no line twice.
    expect(
      club.call<Read>("treasury.statement.read", { account: ziraat.id, rows })
    ).toMatchObject({ known: 60, isRemembered: true });
    expect(club.call("treasury.statement.add", file)).toEqual({
      id: null,
      added: 0,
      known: 60,
    });
    expect(club.get("treasury.account", ziraat.id)["balance"]).toBe(6_000_000);
    // Whose lines were said by hand are known in the next file, its columns too.
    club.call("treasury.statement.add", {
      account: ziraat.id,
      fileName: "aralik-2.xlsx",
      rows: [
        HEADERS,
        ["21.12.2026", "HAVALE", "Firma50 Ticaret", 250, 60_250],
        ["21.12.2026", "Hesap işletim ücreti", null, -40, 60_210],
      ],
    });
    const next = page({ statuses: ["waiting"] });
    expect(
      next.rows.find(({ amount }) => amount === 25_000)?.suggested
    ).toMatchObject({ account: accounts[50] });
    const fee = next.rows.find(({ amount }) => amount < 0) as Line;
    expect(fee.suggested).toBeNull();
    club.call("treasury.statement.match", {
      decisions: [
        { line: fee.id, category: category(club, "Banka masrafı").id },
      ],
    });
    expect(club.page("treasury.expense").rows[0]).toMatchObject({
      amount: 4_000,
      category_name: "Banka masrafı",
    });
    // Put right, it is still what the bank's line is of.
    club.change(
      "treasury.expense",
      club.page("treasury.expense").rows[0] as Row,
      {
        description: "Aralık",
      }
    );
    expect(
      page({ statuses: ["waiting"] }).rows.map(({ id }) => id)
    ).not.toContain(fee.id);
  });

  it("is sure of a payer whose other account owes nothing", () => {
    const club = openClub();
    const ziraat = bank(club);
    const ada = club.person("Ada Kaya");
    const family = club.add("party.account", {
      name: "Kaya Ailesi",
      contact: ada.id,
      members: [ada.id],
    });
    expect(club.accountOf(ada.id)).not.toBe(family.id);
    club.owe(family.id, 100_000, "2026-12-01", "2026-12-05");
    club.call("treasury.statement.add", {
      account: ziraat.id,
      fileName: "a.csv",
      rows: [
        ["Tarih", "Açıklama", "Tutar"],
        ["20.12.2026", "EFT ADA KAYA aidat", 1000],
      ],
    });
    expect(
      club.call<Lines>("treasury.statement.lines", {}).rows[0]?.suggested
    ).toMatchObject({ account: family.id, isSure: true });
  });

  it("takes a match back, leaves a line out and brings it in again", () => {
    const club = openClub();
    const ziraat = bank(club);
    const ada = accountOf(club, "Ada Kaya");
    club.owe(ada, 100_000, "2026-12-01", "2026-12-05");
    const rows = [
      ["Tarih", "Açıklama", "Alacak", "Borç"],
      ["01.12.2026", "ADA KAYA", 1000, null],
      // The bank writes tomorrow's date on a night's transfer.
      ["23.12.2026", "Bilinmeyen", 50, null],
      ["02.12.2026", "Masraf", null, 10],
    ];
    club.call("treasury.statement.add", {
      account: ziraat.id,
      rows,
      fileName: "a.xlsx",
    });
    const line = (amount: number): Line =>
      club
        .call<Lines>("treasury.statement.lines", {})
        .rows.find((row) => row.amount === amount) as Line;
    club.call("treasury.statement.match", {
      decisions: [
        { line: line(100_000).id, account: ada },
        { line: line(5_000).id, account: ada },
        { line: line(-1_000).id, category: category(club).id },
      ],
    });
    expect(balance(club, ada)).toBe(-5_000);
    club.call("treasury.statement.unmatch", {
      line: line(100_000).id,
      reason: "Başkasının",
    });
    club.call("treasury.statement.unmatch", {
      line: line(-1_000).id,
      reason: "Yanlış kalem",
    });
    expect(balance(club, ada)).toBe(95_000);
    expect(club.get("treasury.account", ziraat.id)["balance"]).toBe(5_000);
    const { id, version } = line(100_000);
    club.call("treasury.statement.ignore", {
      line: id,
      version,
      reason: "Kendi paramız",
    });
    expect(line(100_000).status).toBe("ignored");
    club.call("treasury.statement.restore", {
      line: id,
      version: line(100_000).version,
    });
    expect(line(100_000).status).toBe("waiting");
    expect(
      club.refusal("treasury.statement.match", { decisions: [{ line: id }] })
    ).toBe("INVALID");
  });

  it("asks for a bank's own account, and for the columns it cannot tell", () => {
    const club = openClub();
    const ziraat = bank(club);
    day(club);
    const rows = [
      ["A", "B", "C"],
      ["01.12.2026", "Ada", 10],
      ["yazı", "Ece", "yok"],
    ];
    expect(
      club.refusal("treasury.statement.read", { account: till(club).id, rows })
    ).toBe("INVALID");
    expect(
      club.call("treasury.statement.read", { account: ziraat.id, rows })
    ).toMatchObject({ count: 0, from: null });
    const file = { account: ziraat.id, rows, fileName: "b.csv" };
    expect(club.refusal("treasury.statement.add", file)).toBe("INVALID");
    const mapping = { date: 0, description: 1, amount: 2 };
    expect(
      club.call<{ count: number; issues: unknown[] }>(
        "treasury.statement.read",
        { account: ziraat.id, rows, mapping }
      )
    ).toMatchObject({ count: 1, from: "2026-12-01" });
    club.call("treasury.statement.add", { ...file, mapping });
    // The columns are remembered for this bank.
    expect(
      club.call<Read>("treasury.statement.read", { account: ziraat.id, rows })
        .mapping
    ).toMatchObject(mapping);
  });
});

it("offers the banks' own accounts for the papers, one with an IBAN alone", () => {
  const club = openClub();
  club.add("treasury.account", {
    name: "Ziraat",
    kind: "bank",
    iban: "TR330006100519786457841326",
  });
  club.add("treasury.account", { name: "Kart hesabı", kind: "bank" });
  const { "company.bank_accounts": accounts } = club.call<
    Record<string, { suggested: readonly object[] }>
  >("core.settings.get", { keys: ["company.bank_accounts"] });
  expect(accounts?.suggested).toMatchObject([
    { bank: "Ziraat", iban: "TR330006100519786457841326" },
  ]);
});

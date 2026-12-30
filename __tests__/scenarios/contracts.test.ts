import { MODULE_LIST } from "@handijitcom/engine-membership-courses-and-dues";
import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type View = {
  readonly account: string;
  readonly isPaidToUs: boolean;
  readonly left: number;
  readonly charges: readonly {
    readonly id: string;
    readonly dueOn: string;
    readonly amount: number;
    readonly open: number;
    readonly description: string;
  }[];
  readonly past: readonly {
    readonly startsOn: string;
    readonly endsOn: string;
    readonly amount: number | null;
  }[];
};

const firm = (club: Club, name = "Yıldız Un"): Row =>
  club.add("contracts.partner", { name, phone: "0212 555 00 11" });
const agree = (club: Club, partner: Row, values: object = {}): Row =>
  club.add("contracts.contract", {
    partner: partner["name"],
    subject: "Forma sponsorluğu",
    starts_on: "2026-01-01",
    ends_on: "2027-06-30",
    amount: 120_000_00,
    warn_days: 30,
    ...values,
  });
const viewOf = (club: Club, contract: Row): View =>
  club.call<View>("contracts.view", { contract: contract.id });
const statesOf = (club: Club, ...state: string[]): readonly unknown[] =>
  club
    .page("contracts.contract", { filters: { state } })
    .rows.map(({ subject }) => subject);

describe("the firms", () => {
  it("stand apart from the people, and stay while a contract names them", () => {
    const club = openClub();
    const partner = firm(club);
    club.person("Ada Şahin");
    expect(club.page("contracts.partner").rows.map(({ name }) => name)).toEqual(
      ["Yıldız Un"]
    );
    expect(club.page("party.contact").rows.map(({ name }) => name)).toEqual([
      "Ada Şahin",
    ]);
    agree(club, partner);
    expect(
      club.why("contracts.partner:remove", {
        id: partner.id,
        version: partner.version,
      })
    ).toContain("Sözleşmesi olan firma silinmez.");
    const spare = firm(club, "Boş Firma");
    club.call("contracts.partner:remove", {
      id: spare.id,
      version: spare.version,
    });
    expect(club.page("contracts.partner").total).toBe(1);
  });
});

describe("a contract", () => {
  it("is in force, ending, over or ended early", () => {
    const club = openClub();
    const partner = firm(club);
    agree(club, partner, { subject: "Uzun" });
    agree(club, partner, { subject: "Yakın", ends_on: TODAY });
    agree(club, partner, { subject: "Eski", ends_on: "2026-06-30" });
    const cut = agree(club, partner, { subject: "Kesilen" });
    club.call("contracts.terminate", {
      contract: cut.id,
      on: TODAY,
      reason: "Ödeme yapılmadı",
    });
    expect(statesOf(club, "active")).toEqual(["Uzun"]);
    expect(statesOf(club, "ending")).toEqual(["Yakın"]);
    expect(statesOf(club, "ended")).toEqual(["Eski"]);
    expect(statesOf(club, "terminated")).toEqual(["Kesilen"]);
    expect(club.call<readonly Row[]>("contracts.expiring", {}).length).toBe(1);
    expect(
      club.call<readonly Row[]>("contracts.expiring", { days: 365 }).length
    ).toBe(2);
    expect(
      club.page("contracts.contract", { search: "yıldız uzun" }).total
    ).toBe(1);
  });

  it("is refused with its days the wrong way round, and when it is not there", () => {
    const club = openClub();
    const partner = firm(club);
    expect(
      club.why("contracts.contract:save", {
        partner: partner["name"],
        subject: "Ters",
        starts_on: "2026-05-01",
        ends_on: "2026-04-01",
        warn_days: 30,
      })
    ).toContain("Bitiş, başlangıçtan önce olamaz.");
    expect(
      club.refusal("contracts.view", {
        contract: "00000000-0000-7000-8000-000000000000",
      })
    ).toBe("NOT_FOUND");
  });

  it("is not deleted once it was in force", () => {
    const club = openClub();
    const { id, version } = agree(club, firm(club));
    expect(club.refusal("contracts.contract:remove", { id, version })).toBe(
      "WRONG_STATUS"
    );
  });

  it("waits on Bugün when it is ending", () => {
    const club = openClub();
    const partner = firm(club);
    agree(club, partner, { ends_on: TODAY });
    const soon = agree(club, partner, {
      subject: "Pankart",
      ends_on: "2026-12-31",
      warn_days: 60,
    });
    const waiting = club
      .engine()
      .hooks.waiting.flatMap((read) => read())
      .filter(({ contract }) => contract !== undefined);
    expect(waiting[0]?.detail).toBe("Forma sponsorluğu · bugün");
    expect(waiting[1]).toMatchObject({
      contract: soon.id,
      text: "Yıldız Un: sözleşmesi bitiyor",
    });
    expect(waiting[1]?.detail).toMatch(/^Pankart · \d+ gün sonra$/u);
  });

  it("is renewed from the day after its end, and that is undone", () => {
    const club = openClub();
    const contract = agree(club, firm(club), { ends_on: "2026-12-31" });
    const ask = (endsOn: string) => ({
      contract: contract.id,
      endsOn,
      amount: 150_000_00,
    });
    expect(club.why("contracts.renew", ask("2026-12-31"))).toContain(
      "31.12.2026 gününden sonra"
    );
    club.call("contracts.renew", ask("2027-12-31"));
    club.call("contracts.renew", ask("2028-12-31"));
    expect(viewOf(club, contract).past).toEqual([
      { startsOn: "2027-01-01", endsOn: "2027-12-31", amount: 150_000_00 },
      { startsOn: "2026-01-01", endsOn: "2026-12-31", amount: 120_000_00 },
    ]);
    club.undo();
    club.undo();
    expect(viewOf(club, contract).past).toEqual([]);
    expect(club.get("contracts.contract", contract.id)).toMatchObject({
      ends_on: "2026-12-31",
      amount: 120_000_00,
    });
  });

  it("ends early on a day of its own term, once", () => {
    const club = openClub();
    const contract = agree(club, firm(club));
    const end = (on: string) => ({
      contract: contract.id,
      on,
      reason: "Anlaşarak",
    });
    expect(club.why("contracts.terminate", end("2028-01-01"))).toContain(
      "süresi içinde"
    );
    expect(club.refusal("contracts.terminate", end("2025-12-31"))).toBe(
      "INVALID"
    );
    club.call("contracts.terminate", end(TODAY));
    expect(club.refusal("contracts.terminate", end(TODAY))).toBe(
      "WRONG_STATUS"
    );
    expect(() =>
      club.change(
        "contracts.contract",
        club.get("contracts.contract", contract.id),
        { amount: 1 }
      )
    ).toThrow("Sonlandırılmış sözleşme değişmez.");
  });
});

describe("what a sponsor owes", () => {
  it("is the price in months, never more than it, and may be taken back", () => {
    const club = openClub();
    const contract = agree(club, firm(club), { amount: 100_000 });
    const ask = (amount: number, months = 1) => ({
      contract: contract.id,
      amount,
      dueOn: "2027-01-31",
      months,
    });
    expect(club.call("contracts.accrue", ask(90_000, 3))).toEqual({
      count: 3,
      total: 90_000,
    });
    const seen = viewOf(club, contract);
    expect(seen).toMatchObject({ isPaidToUs: true, left: 10_000 });
    expect(
      seen.charges.map(({ dueOn, open, description }) => [
        dueOn,
        open,
        description,
      ])
    ).toEqual([
      ["2027-01-31", 30_000, "Forma sponsorluğu · 1/3"],
      ["2027-02-28", 30_000, "Forma sponsorluğu · 2/3"],
      ["2027-03-31", 30_000, "Forma sponsorluğu · 3/3"],
    ]);
    expect(club.why("contracts.accrue", ask(20_000))).toContain(
      "100,00 TL kadarı"
    );
    club.call("contracts.accrue", ask(10_000));
    expect(club.why("contracts.accrue", ask(1))).toContain(
      "tamamı için borç yazılmış"
    );
    club.pay(seen.account, 30_000, TODAY);
    expect(viewOf(club, contract).charges[0]?.open).toBe(0);
    // One put off on the firm's account says its new day here too.
    const later = club
      .call<{
        debts: { movement: string; dueOn: string }[];
      }>("party.account.state", { account: seen.account })
      .debts.find(({ dueOn }) => dueOn === "2027-02-28");
    club.call("billing.setDue", {
      movement: later?.movement,
      dueOn: "2027-05-15",
    });
    expect(viewOf(club, contract).charges.map(({ dueOn }) => dueOn)).toContain(
      "2027-05-15"
    );
    club.call("billing.charge.reverse", {
      accrual: seen.charges[0]?.id,
      reason: "Yanlış",
    });
    expect(viewOf(club, contract).left).toBe(30_000);
    club.call("contracts.accrue", ask(30_000));
    expect(viewOf(club, contract).left).toBe(0);
  });

  it("holds the price and the firm, and starts anew with a new term", () => {
    const club = openClub();
    const partner = firm(club);
    const contract = agree(club, partner, {
      amount: 100_000,
      ends_on: "2026-12-31",
    });
    const accrue = {
      contract: contract.id,
      amount: 100_000,
      dueOn: TODAY,
    };
    club.call("contracts.accrue", accrue);
    const save = (values: object) =>
      club.why("contracts.contract:save", {
        id: contract.id,
        version: club.get("contracts.contract", contract.id).version,
        ...values,
      });
    expect(save({ amount: 50_000 })).toContain("bedeli bundan az olamaz");
    expect(save({ amount: null })).toContain("bedeli bundan az olamaz");
    expect(save({ partner: "Öteki" })).toContain(
      "kendi bilgilerinden düzeltilir"
    );
    club.change(
      "contracts.contract",
      club.get("contracts.contract", contract.id),
      { amount: 110_000 }
    );
    club.call("contracts.renew", {
      contract: contract.id,
      endsOn: "2027-12-31",
      amount: 200_000,
    });
    const { left, charges } = viewOf(club, contract);
    expect(left).toBe(200_000);
    expect(charges).toHaveLength(1);
  });

  it("asks for a price first", () => {
    const club = openClub();
    const contract = agree(club, firm(club), { amount: null });
    expect(
      club.why("contracts.accrue", {
        contract: contract.id,
        amount: 100,
        dueOn: TODAY,
      })
    ).toContain("Önce sözleşmenin bedelini yazın.");
  });
});

it("writes a firm the first time it is named, and finds it after", () => {
  const club = openClub();
  for (const partner of ["Deniz Kırtasiye", "DENİZ KIRTASİYE "])
    club.add("contracts.contract", {
      partner,
      subject: "Turnuva desteği",
      starts_on: TODAY,
      ends_on: "2027-12-31",
      warn_days: 30,
    });
  expect(club.page("contracts.partner").total).toBe(1);
  expect(club.page("contracts.contract").total).toBe(2);
});

it("a program without the module has nothing waiting", () => {
  const club = openClub({
    spec: { modules: MODULE_LIST.filter((module) => module !== "contracts") },
  });
  expect(club.engine().hooks.waiting.flatMap((read) => read())).toEqual([]);
});

it("a building pays its firm: no debt is written for it", () => {
  const club = openClub({ spec: { assembly: "share" } });
  const contract = agree(club, firm(club, "Yükseliş Asansör"));
  expect(viewOf(club, contract).isPaidToUs).toBe(false);
  expect(
    club.why("contracts.accrue", {
      contract: contract.id,
      amount: 100,
      dueOn: TODAY,
    })
  ).toContain("gider olarak yazın");
});

it("prints what was agreed, with the plan when there is one", () => {
  const club = openClub();
  const partner = club.add("contracts.partner", {
    name: "Yıldız Un",
    tax_office: "Kadıköy",
    address: "Moda Cad. 1",
    city: "İstanbul",
  });
  const contract = agree(club, partner, {
    scope: "Forma göğsünde logo\n\nSahada iki pankart",
  });
  const print = (record: string): string =>
    club.engine().outputs.render({ output: "partner-contract", record }).html;
  const full = (() => {
    club.call("contracts.accrue", {
      contract: contract.id,
      amount: 120_000_00,
      dueOn: "2027-01-31",
      months: 2,
    });
    return print(contract.id);
  })();
  for (const text of [
    "Moda Cad. 1, İstanbul",
    "120.000,00 TL (KDV dahil)",
    "2. Sahada iki pankart",
    "28.02.2027",
  ])
    expect(full).toContain(text);
  const bare = print(
    agree(club, firm(club, "Sade"), { amount: null, subject: "Destek" }).id
  );
  expect(bare).not.toContain("Ödeme planı");
  expect(bare).not.toContain("KDV dahil");
});

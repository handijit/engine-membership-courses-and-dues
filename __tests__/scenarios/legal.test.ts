import { expect, it } from "vitest";

import { openClub } from "../support/club";
import type { Club, Row } from "../support/club";

type Debt = { readonly movement: string; readonly open: number };

const debts = (club: Club, account: string): readonly Debt[] =>
  club.call<{ debts: readonly Debt[] }>("party.account.state", { account })
    .debts;
const files = (club: Club, filters: Record<string, unknown> = {}) =>
  club.page("billing.legal", { filters }).rows;

it("S11: pursues a flat's late debts in one file until they are paid", () => {
  const club = openClub({ spec: { assembly: "share" } });
  const account = club.accountOf(club.person("Tolga Er").id);
  club.owe(account, 240_000, "2026-10-01", "2026-10-10");
  club.owe(account, 240_000, "2026-11-01", "2026-11-10");
  club.owe(account, 240_000, "2026-12-20", "2027-01-10");
  const [october, november, january] = debts(club, account) as [
    Debt,
    Debt,
    Debt,
  ];
  const open = (movements: readonly Debt[], given = {}): string =>
    club.call<{ file: string }>("billing.legal.open", {
      account,
      movements: movements.map(({ movement }) => movement),
      ...given,
    }).file;

  expect(club.call("billing.legal.pursued", { account })).toEqual([]);
  // A debt whose day has not come is not pursued.
  expect(() => open([january])).toThrow("Yalnız gecikmiş ve ödenmemiş borç");
  const file = open([october], { reference: "2026/415", note: "Av. Ece Kaya" });
  expect(files(club)).toMatchObject([
    {
      id: file,
      account,
      account_name: "Tolga Er",
      reference: "2026/415",
      stage: "opened",
      opened_on: "2026-12-22",
      amount: 240_000,
      remaining: 240_000,
      is_open: true,
    },
  ]);
  // A debt taken in later joins the file that is open; one that is in it stays once.
  expect(open([october, november])).toBe(file);
  expect(club.get("billing.legal", file)).toMatchObject({ amount: 480_000 });
  expect(
    club.call<string[]>("billing.legal.pursued", { account }).toSorted()
  ).toEqual([october.movement, november.movement].toSorted());
  club.undo();
  expect(club.get("billing.legal", file)).toMatchObject({ amount: 240_000 });
  open([november]);

  club.pay(account, 300_000, "2026-12-22");
  expect(club.get("billing.legal", file)).toMatchObject({
    amount: 480_000,
    remaining: 180_000,
  });
  expect(files(club, { account: [account], open: true })).toHaveLength(1);
  expect(files(club, { stage: ["court"] })).toEqual([]);
  expect(club.page("billing.legal", { search: "2026/415" }).rows).toHaveLength(
    1
  );
});

it("moves a file on, closes it, takes it up again and removes it", () => {
  const club = openClub();
  const account = club.accountOf(club.person("Tolga Er").id);
  club.owe(account, 100_000, "2026-10-01", "2026-10-10");
  const movements = debts(club, account).map(({ movement }) => movement);
  const open = (): string =>
    club.call<{ file: string }>("billing.legal.open", { account, movements })
      .file;
  const file = open();
  const change = (values: Record<string, unknown>): Row =>
    club.change("billing.legal", club.get("billing.legal", file), values);
  expect(change({ reference: "2026/9", note: null })).toMatchObject({
    stage: "opened",
    reference: "2026/9",
  });
  expect(change({ reference: null, note: "Av. Kaya" })).toMatchObject({
    note: "Av. Kaya",
  });
  expect(change({ stage: "enforcement" })).toMatchObject({ is_open: true });
  expect(change({ stage: "dropped" })).toMatchObject({
    is_open: false,
    closed_on: "2026-12-22",
  });
  expect(change({ stage: "settled" })).toMatchObject({ stage: "settled" });
  expect(change({ stage: "court" })).toMatchObject({
    stage: "court",
    is_open: true,
  });
  change({ stage: "dropped" });
  // While another file is open for the account the closed one stays closed.
  const second = open();
  expect(second).not.toBe(file);
  expect(() => change({ stage: "court" })).toThrow(
    "süren başka bir takip dosyası var"
  );
  const { version } = club.get("billing.legal", second);
  club.call("billing.legal:remove", { id: second, version });
  expect(files(club)).toMatchObject([{ id: file }]);
  expect(club.why("billing.legal:save", { stage: "opened" })).toContain(
    "ödeyenin sayfasından başlatılır"
  );
  expect(
    club.why("billing.legal.open", {
      account: "0198f0a0-0000-7000-8000-000000000000",
      movements,
    })
  ).toContain("Borçlu bulunamadı");
});

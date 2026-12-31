// The ledger's own names of a movement's kind ("installment", "due_difference") are for the code: on
// a statement, its paper and a report the user reads them in Turkish.
import { addDays } from "@handijitcom/date";
import { membershipReports } from "@handijitcom/engine-membership-courses-and-dues";
import { initialValues } from "@handijitcom/report";
import { expect, it } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import { openClub, TODAY } from "../support/club";

/** A word of the code: small letters without Turkish, joined by an underline or standing alone in a cell. */
const CODE = /^[a-z]+(?:[_.-][a-z]+)*$/u;

it.each(["course", "site"])(
  "no kind is said by its name in the code: %s",
  (kind) => {
    const club = openClub({ program: PROGRAM, sector: { sample: SAMPLE } });
    club.call("core.setup.apply", { kind });
    club.call("sample.load");
    const accounts = club.page("party.account", { limit: 500 }).rows;
    const types = new Set<string>();
    for (const { id } of accounts) {
      const { rows } = club.call<{ rows: { type: string }[] }>(
        "party.account.statement",
        { account: id }
      );
      for (const { type } of rows) types.add(type);
    }
    expect(types.size).toBeGreaterThan(1);
    expect([...types].filter((type) => CODE.test(type))).toEqual([]);
    const coded = membershipReports({
      face: PROGRAM.forKind(kind),
      today: () => TODAY,
      settlePlans: () => 0,
      journalEvent: "''",
      journalPacked: () => "[]",
    }).flatMap(({ id }) =>
      club
        .call<{ rows: Record<string, unknown>[] }>("dashboard.report.page", {
          id,
          request: { limit: 500, grouping: null, filters: {} },
        })
        .rows.flatMap((row) =>
          Object.entries(row)
            .filter(
              ([key, value]) =>
                !/(?:^|_)(?:id|key|sort|search)$/u.test(key) &&
                typeof value === "string" &&
                CODE.test(value)
            )
            .map(([key, value]) => `${id}.${key}: ${String(value)}`)
        )
    );
    expect([...new Set(coded)]).toEqual([]);
  }
);

it.each([
  ["course", "empty"],
  ["course", "the sample"],
  ["site", "empty"],
  ["site", "the sample"],
])(
  "every report opens grouped, plain and by each grouping: %s, %s",
  (kind, on) => {
    const club = openClub({ program: PROGRAM, sector: { sample: SAMPLE } });
    club.call("core.setup.apply", { kind });
    if (on !== "empty") club.call("sample.load");
    const reports = membershipReports({
      face: PROGRAM.forKind(kind),
      today: () => TODAY,
      settlePlans: () => 0,
      journalEvent: "''",
      journalPacked: () => "[]",
    });
    const listed = club
      .call<{ reports: { id: string }[] }[]>("dashboard.report.list")
      .flatMap((group) => group.reports.map(({ id }) => id));
    expect(reports.map(({ id }) => id)).toEqual(expect.arrayContaining(listed));
    const fallen = reports.flatMap(({ filters = [], groupings = [], id }) =>
      [null, ...groupings.map(({ key }) => key)].flatMap((grouping) =>
        // As it opens, and with every row it has.
        [initialValues({ filters } as never, TODAY), {}].flatMap((given) => {
          try {
            club.call("dashboard.report.page", {
              id,
              request: { limit: 500, grouping, filters: given },
            });
            return [];
          } catch (error) {
            return [`${id}, ${String(grouping)}: ${(error as Error).message}`];
          }
        })
      )
    );
    expect(fallen).toEqual([]);
  }
);

it("no money that goes back, late charge or older debt is said by its name in the code", () => {
  const club = openClub();
  const account = club.accountOf(club.person("Ada").id);
  const [item] = club.page("catalog.revenue-item").rows;
  const rule = club.add("catalog.late-rule", {
    name: "KMK 20",
    rate_pct2: 500,
    grace_days: 0,
  });
  club.change("catalog.revenue-item", item!, { late_rule: rule.id });
  club.call("party.openingDebt", { account, amount: 5_000, on: "2026-10-01" });
  // Those with no words of their own are said by their kind.
  for (const kind of ["accrual", "installment"])
    club.engine().services.party.ledger.post({
      accountId: account as never,
      date: "2026-11-01",
      kind,
      side: "debit",
      amount: 1_000 as never,
      reference: "",
      description: "",
    });
  club.call("billing.charge", {
    account,
    item: item!.id,
    amount: 120_000,
    dueOn: addDays(TODAY, -45),
    description: "Aidat",
  });
  const [late] = club.call<{ base: string }[]>("billing.late.preview", {
    on: TODAY,
  });
  club.call("billing.late.apply", { on: TODAY, bases: [late?.base] });
  const pay = (amount: number): string =>
    club.call<{ movement: string }>("billing.collect", {
      account,
      amount,
      method: "cash",
    }).movement;
  club.call("billing.collect.reverse", {
    movement: pay(3_000),
    reason: "Yanlış",
  });
  pay(200_000);
  club.call("billing.giveBack", { account, amount: 10_000, method: "cash" });
  const { rows } = club.call<{ rows: { type: string; label: string }[] }>(
    "party.account.statement",
    { account }
  );
  expect(new Set(rows.map(({ type }) => type)).size).toBeGreaterThan(4);
  expect(
    rows
      .flatMap(({ label, type }) => [label, type])
      .filter((it) => CODE.test(it))
  ).toEqual([]);
  const { html } = club.call<{ html: string }>("outputs.render", {
    output: "account-statement",
    record: account,
  });
  expect(
    [...html.matchAll(/<td[^>]*>([^<]*)<\/td>/gu)]
      .map(([, cell = ""]) => cell)
      .filter((cell) => CODE.test(cell))
  ).toEqual([]);
});

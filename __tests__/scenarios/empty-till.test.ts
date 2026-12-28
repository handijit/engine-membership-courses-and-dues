import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";
import { sources } from "../support/sources";

const AMOUNT = 10_000;
const ASKED = '"accept":"insufficient_balance"';

/** The till of the first day, made when it is first asked for. */
const till = (club: Club): Row => {
  club.call("treasury.session.read", {});
  return club
    .page("treasury.account")
    .rows.find((row) => row["kind"] === "cash") as Row;
};
/** Whether an account went below what it holds. */
const isShort = (club: Club): boolean =>
  club
    .page("treasury.account")
    .rows.some((row) => (row["balance"] as number) < 0);
const held = (club: Club): number => till(club)["balance"] as number;
const accountOf = (club: Club): string =>
  club.accountOf(club.person("Ada Su").id);
/** The owner takes whatever the till holds. */
const empty = (club: Club): void => {
  if (held(club) > 0)
    club.call("treasury.move", {
      account: till(club).id,
      isIn: false,
      amount: held(club),
      date: TODAY,
    });
};
const expense = (club: Club): string =>
  club.add("treasury.category", { name: "Yol", kind: "expense" }).id;
const paid = (club: Club, account = accountOf(club)): string =>
  club.call<{ movement: string }>("billing.collect", {
    account,
    amount: AMOUNT,
    method: "cash",
  }).movement;
const deposit = (club: Club): string =>
  club.call<{ id: string }>("treasury.deposit.receive", {
    account: accountOf(club),
    amount: AMOUNT,
    method: "cash",
  }).id;
/** A line of the card device's paper: a bank may hold more than it is known to, the device may not. */
const line = (club: Club, amount: number): { id: string; device: string } => {
  const device = club.add("treasury.account", {
    name: "Kart cihazı",
    kind: "pos",
    opening_balance: 0,
  }).id;
  club.call("treasury.statement.add", {
    account: device,
    fileName: "aralik.xlsx",
    rows: [
      ["Tarih", "Açıklama", "Tutar", "Bakiye"],
      ["21.12.2026", "HAVALE", amount / 100, 0],
    ],
  });
  const { rows } = club.call<{ rows: { id: string }[] }>(
    "treasury.statement.lines",
    { account: device }
  );
  return { id: (rows[0] as { id: string }).id, device };
};
const enrolled = (club: Club): string => {
  const { enrollment, account } = club.call<{
    enrollment: string;
    account: string;
  }>("enrollment.wizard.submit", {
    person: { name: "Can Ak" },
    service: club.add("catalog.service", {
      name: "Yüzme",
      kind: "term_course",
      price: AMOUNT,
      billing_period: "once",
      duration_days: 30,
      revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    }).id,
    startsOn: TODAY,
    isSure: true,
  });
  paid(club, account);
  return enrollment;
};
/** A teacher's month, computed and approved: one lesson held. */
const earned = (club: Club): { id: string; version: number } => {
  const group = club.add("program.group", {
    name: "A1",
    instructor: club.add("staff.employee", {
      name: "Deniz Ak",
      title: "Öğretmen",
    }).id,
  }).id;
  const session = club.call<{ id: string }>("schedule.session.save", {
    group,
    startsAt: `${TODAY}T08:00`,
    duration: 60,
  }).id;
  club.call("schedule.book", { session, contact: club.person("Ece Su").id });
  club.call("attendance.close", { session });
  club.add("commission.rule", {
    name: "Ders",
    method: "per_session",
    amount: AMOUNT,
  });
  const month = TODAY.slice(0, 7);
  club.call("commission.period.compute", {
    startsOn: `${month}-01`,
    endsOn: `${month}-31`,
  });
  const shown = (): { id: string; version: number } =>
    club.call<{ period: { id: string; version: number } }>("commission.month", {
      month,
    }).period;
  club.call("commission.period.approve", shown());
  const { id, version } = shown();
  return { id, version };
};
const cancelled = (club: Club) => ({
  enrollment: enrolled(club),
  on: TODAY,
  payout: "cash",
  usedAmount: 0,
});

/** Every operation money leaves a till or a bank by: what is ready before the till is emptied. */
const OUT: Readonly<Record<string, (club: Club) => object>> = {
  "treasury.move": (club) => ({
    account: till(club).id,
    isIn: false,
    amount: AMOUNT,
    date: TODAY,
  }),
  "treasury.transfer": (club) => ({
    from: till(club).id,
    to: club.add("treasury.account", { name: "Ziraat", kind: "bank" }).id,
    amount: AMOUNT,
    date: TODAY,
  }),
  "treasury.expense:save": (club) => ({
    id: null,
    version: null,
    account: till(club).id,
    category: expense(club),
    amount: AMOUNT,
    date: TODAY,
  }),
  "treasury.deposit.refund": (club) => ({
    deposit: deposit(club),
    amount: AMOUNT,
    method: "cash",
  }),
  "treasury.statement.match": (club) => ({
    decisions: [{ line: line(club, -AMOUNT).id, category: expense(club) }],
  }),
  "match.expense.add": (club) => ({
    match: club.add("match.match", {
      group: club.add("program.group", { name: "U12" }).id,
      opponent: "Kartal SK",
      date: TODAY,
      time: "15:00",
    }).id,
    category: expense(club),
    amount: AMOUNT,
    account: till(club).id,
  }),
  "commission.period.pay": (club) => ({
    ...earned(club),
    paidOn: TODAY,
    method: "cash",
  }),
  "billing.giveBack": (club) => {
    const account = accountOf(club);
    paid(club, account);
    return { account, amount: AMOUNT, method: "cash" };
  },
  "enrollment.cancel": cancelled,
};

/** What was written wrong is put right though the till is empty: the money never was there. */
const TAKEN_BACK: Readonly<Record<string, (club: Club) => object>> = {
  "billing.collect.reverse": (club) => ({ movement: paid(club) }),
  "treasury.deposit.reverse": (club) => {
    deposit(club);
    const [first] = club.call<{ events: { id: string }[] }[]>(
      "treasury.deposit.list",
      {}
    );
    return { event: first?.events[0]?.id };
  },
  "treasury.statement.unmatch": (club) => {
    const { id, device } = line(club, AMOUNT);
    club.call("treasury.statement.match", {
      decisions: [{ line: id, account: accountOf(club) }],
    });
    club.call("treasury.transfer", {
      from: device,
      to: till(club).id,
      amount: AMOUNT,
      date: TODAY,
    });
    return { line: id };
  },
};

describe("a till that holds less than leaves it", () => {
  it.each(Object.keys(OUT))("is asked about, then written: %s", (channel) => {
    const club = openClub();
    const input = (OUT[channel] as (club: Club) => object)(club);
    empty(club);
    const before = club.page("treasury.account").rows;
    expect(club.why(channel, input)).toContain(ASKED);
    // What was refused changed nothing.
    expect(club.page("treasury.account").rows).toEqual(before);
    club.call(channel, { ...input, accept: ["insufficient_balance"] });
    expect(isShort(club)).toBe(true);
  });

  it.each(Object.keys(TAKEN_BACK))(
    "does not hold a mistake put right: %s",
    (channel) => {
      const club = openClub();
      const input = (TAKEN_BACK[channel] as (club: Club) => object)(club);
      empty(club);
      expect(club.why(channel, input)).toBe("");
      expect(isShort(club)).toBe(true);
    }
  );

  it("is told of by every call money leaves by", () => {
    const silent = Object.entries(sources()).flatMap(([path, source]) =>
      [
        ...source.matchAll(
          /\.(?:recordMovement|transfer|refundDeposit|refundParty|ledger\.pay)\(/gu
        ),
      ]
        // The call's own text: up to the bracket that closes it.
        .map(({ index }) => source.slice(index).split(/\n\s*\}\);/u)[0] ?? "")
        .filter((call) => !/\baccept\b/u.test(call))
        .map((call) => `${path}: ${call.slice(0, 40)}`)
    );
    expect(silent).toEqual([]);
  });
});

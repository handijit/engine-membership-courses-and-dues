// A debt written by hand is opened by every row it left on the statement, and only the last change
// of it is taken back.
import { addDays } from "@handijitcom/date";
import { describe, expect, it } from "vitest";

import { openClub } from "../support/club";

type Terms = { readonly amount: number; readonly dueOn: string };
type Debt = Terms & {
  readonly movement: string;
  readonly accrual: string | null;
  readonly label: string;
  readonly open: number;
  readonly isOpenWhole: boolean;
};
type Line = {
  readonly id: string;
  readonly isDebt: boolean;
  readonly payment: string | null;
  readonly debit: number;
  readonly credit: number;
};

const FIRST = "2026-12-22";
const DUE = "2026-12-28";
const BOOK: Terms = { amount: 7_000, dueOn: DUE };

/** Ada owes a book, on a computer whose day the test turns. */
const openBook = () => {
  let now = Date.parse(`${FIRST}T09:00:00Z`);
  const club = openClub({ now: () => now });
  const ada = club.person("Ada");
  const account = club.accountOf(ada.id);
  const { id: book } = club.call<{ id: string }>("billing.charge", {
    account,
    item: club.page("catalog.revenue-item").rows[0]?.id,
    ...BOOK,
    description: "Kitap",
  });
  return {
    account,
    book,
    club,
    next: (): void => {
      now += 86_400_000;
    },
    lines: (): readonly Line[] =>
      club.call<{ rows: readonly Line[] }>("party.account.statement", {
        account,
      }).rows,
    now: (debt = book): Debt | null =>
      club.call("billing.charge.get", { debt }),
    balance: (): number =>
      club.call<{ balance: number }>("party.account.state", { account })
        .balance,
  };
};

describe("a debt written by hand", () => {
  it("is opened by the row it was, the row that took it off and the row it is", () => {
    const { club, book, lines, next, now } = openBook();
    next();
    club.call("billing.charge.change", { accrual: book, amount: 6_000 });
    next();
    club.call("billing.charge.change", {
      accrual: now()?.accrual,
      amount: 5_000,
    });
    const rows = lines();
    expect(rows).toHaveLength(5);
    expect(rows.every(({ isDebt }) => isDebt)).toBe(true);
    const found = rows.map(({ id }) => now(id));
    expect(new Set(found.map((each) => each?.movement)).size).toBe(1);
    expect(found[0]).toMatchObject({
      label: "Kitap",
      amount: 5_000,
      open: 5_000,
      dueOn: DUE,
      isOpenWhole: true,
    });
  });

  it("is opened by none of them once it is deleted, and by all when it is back", () => {
    const { balance, book, club, lines, next, now } = openBook();
    club.call("billing.setDue", {
      movement: now()?.movement,
      dueOn: "2027-01-15",
    });
    next();
    expect(
      club.call("billing.charge.reverse", { accrual: book, reason: "Yanlış" })
    ).toEqual({ isFinal: false });
    expect(lines().map(({ isDebt }) => isDebt)).toEqual([false, false]);
    expect(now()).toBeNull();
    const before = { amount: 7_000, dueOn: "2027-01-15" };
    club.call("billing.charge.undo", { debt: book, left: null, before });
    expect(now()).toMatchObject({ ...before, label: "Kitap" });
    expect(balance()).toBe(7_000);
    expect(lines().every(({ isDebt }) => isDebt)).toBe(true);
    // Once more: it is there already.
    expect(
      club.refusal("billing.charge.undo", { debt: book, left: null, before })
    ).toBe("CONFLICT");
  });

  it("goes back to what it was before its last change", () => {
    const { balance, book, club, now } = openBook();
    const cheap = { amount: 6_000, dueOn: DUE };
    club.call("billing.charge.change", { accrual: book, amount: 6_000 });
    club.call("billing.charge.undo", { debt: book, left: cheap, before: BOOK });
    expect(now()).toMatchObject(BOOK);
    const later = { amount: 7_000, dueOn: "2027-02-01" };
    club.call("billing.setDue", {
      movement: now()?.movement,
      dueOn: later.dueOn,
    });
    club.call("billing.charge.undo", { debt: book, left: later, before: BOOK });
    expect(now()).toMatchObject(BOOK);
    club.call("billing.charge.undo", { debt: book, left: BOOK, before: null });
    expect(now()).toBeNull();
    expect(balance()).toBe(0);
  });

  it.each([
    ["another amount", { amount: 6_000 }],
    ["another day", { dueOn: "2027-02-01" }],
  ])("is not taken back once it has %s, and that is said", (_what, change) => {
    const { book, club, now } = openBook();
    if ("amount" in change)
      club.call("billing.charge.change", { accrual: book, ...change });
    else club.call("billing.setDue", { movement: now()?.movement, ...change });
    expect(
      club.why("billing.charge.undo", { debt: book, left: BOOK, before: null })
    ).toContain("sonradan değişti");
    expect(now()).toMatchObject({ ...BOOK, ...change });
  });

  it("is told from what an enrolment wrote, a payment and what was owed before", () => {
    const { account, club, lines } = openBook();
    club.call("party.openingDebt", {
      account,
      amount: 5_000,
      on: addDays(FIRST, -30),
    });
    club.pay(account, 1_000, FIRST);
    expect(
      lines()
        .filter(({ isDebt }) => isDebt)
        .map(({ debit }) => debit)
    ).toEqual([7_000]);
    // What was owed before the program has no charge behind it.
    const opening = lines().find(({ debit }) => debit === 5_000);
    expect(
      club.call("billing.charge.get", { debt: opening?.id })
    ).toMatchObject({ accrual: null, amount: 5_000, isOpenWhole: false });
    expect(club.refusal("billing.charge.get", { debt: "yok" })).toBe(
      "NOT_FOUND"
    );
  });
});

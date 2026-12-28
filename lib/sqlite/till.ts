import { TREASURY_TABLES } from "@handijitcom/domain-treasury/sqlite";
import { uniqueKey } from "@handijitcom/data";
import type { Kurus, Pct2 } from "@handijitcom/decimal";
import type {
  AccountKind,
  Category,
  CategoryId,
  CategoryKind,
  Movement,
  TreasuryAccountId,
} from "@handijitcom/domain-treasury";
import { accountRecord } from "@handijitcom/domain-treasury/sqlite";
import { fieldOf } from "@handijitcom/engine-kit/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  membershipError,
  MONEY_ACCOUNT_KINDS,
} from "@handijitcom/engine-membership-courses-and-dues";

import { inClause } from "@handijitcom/engine-kit/sqlite";
import { tableView, rangeClause } from "@handijitcom/engine-kit/sqlite";
import { MOVEMENT_TYPE } from "./allocation";
import type { Accepted } from "./input";
import type { MembershipWorld } from "./world";

const KINDS = MONEY_ACCOUNT_KINDS.map(({ value }) => value) as AccountKind[];

type SpentOn = {
  readonly account: string;
  readonly category: string;
  readonly amount: number;
  readonly date: string;
  readonly vatRate?: number | null;
  readonly partyName?: string | null;
  readonly documentRef?: string | null;
  readonly description?: string | null;
  readonly statementLine?: string;
  /** The questions the user said yes to. */
  readonly accept?: readonly Accepted[] | undefined;
};

/** Money put in a till or a bank by hand, or taken out of it: neither income nor an expense. */
type HandMove = {
  readonly id: string;
  readonly date: string;
  /** Below zero when it went out. */
  readonly amount: number;
  readonly account: string;
  readonly description: string;
  readonly isTakenBack: boolean;
};

type Till = {
  readonly accounts: RecordService;
  readonly categories: RecordService;
  readonly expenses: RecordService;
  /** An account money is about to move in or out of; a till's day is opened when it is closed. */
  readonly open: (account: string) => TreasuryAccountId;
  /** Money that left, by what it was for; an income category brings it in. */
  readonly spend: (spent: SpentOn) => Movement;
  readonly move: (moved: {
    readonly account: string;
    readonly isIn: boolean;
    readonly amount: number;
    readonly date: string;
    readonly description: string;
  }) => { readonly id: string };
  readonly moves: () => readonly HandMove[];
  /** The runs that share an expense among the flats. */
  readonly sharedBy: (expense: string) => readonly string[];
  /** Reverses a written expense: its money is back where it left. */
  readonly takeBack: (expense: string, why: string) => void;
  /** The expense group of a name, made when the business has none. */
  readonly expenseOf: (name: string) => string;
  /** The tills with what each should hold, their days opened. */
  readonly day: () => {
    readonly tills: readonly {
      readonly accountId: string;
      readonly summary: ReturnType<
        MembershipWorld["services"]["treasury"]["sessionSummary"]
      >;
      readonly comparisons: readonly {
        readonly label: string;
        readonly expected: Kurus;
      }[];
    }[];
  };
};

/** Whether a movement (`t`) was taken back, on its own day or after it was closed, as SQL. */
const TAKEN_BACK = `(t.reversed_by IS NOT NULL OR EXISTS (SELECT 1 FROM treasury_movement k WHERE k.kind = 'adjustment'
  AND k.document_ref_type = '${MOVEMENT_TYPE}' AND k.document_ref_id = t.id))`;
/** The lines of the runs in force that share an expense. */
const SHARES = `costallocation_run r, json_each(r.lines) l
  WHERE r.kind = 'actual' AND r.reversed_by IS NULL AND r.reverses_id IS NULL
    AND json_extract(l.value, '$.source.type') = '${MOVEMENT_TYPE}'`;
/** Whether a run in force shares an expense (`t`) among the flats, as SQL. */
const SHARED = `EXISTS (SELECT 1 FROM ${SHARES} AND json_extract(l.value, '$.source.id') = t.id)`;

const createTill = ({
  clock,
  data,
  services: { treasury },
}: Pick<MembershipWorld, "clock" | "data" | "services">): Till => {
  const base = accountRecord(treasury, { kinds: KINDS, today: clock.today });
  const accounts = {
    ...base,
    save: (given: Parameters<typeof base.save>[0], previous: never) =>
      base.save(
        {
          ...given,
          // The program sees only what is written into it: a bank may hold more than it knows.
          values:
            previous === null && given.values["kind"] === "bank"
              ? { allow_negative: true, ...given.values }
              : given.values,
        },
        previous
      ),
  } as unknown as RecordService;

  const open: Till["open"] = (id) => {
    const account = treasury
      .listAccounts({ includeInactive: true })
      .find((each) => each.id === id);
    if (account === undefined)
      throw membershipError(
        "NOT_FOUND",
        "Kasa ya da banka bulunamadı.",
        "account"
      );
    if (!account.isActive)
      throw membershipError(
        "WRONG_STATUS",
        `${account.name} kullanımda değil.`,
        "account"
      );
    if (account.kind === "cash" && treasury.currentSession(account.id) === null)
      treasury.openSession({ accountId: account.id, date: clock.today() });
    return account.id;
  };

  const categoryRow = (category: Category) => ({
    id: category.id as string,
    version: category.version,
    created_at: category.createdAt,
    updated_at: category.updatedAt,
    deleted_at: null,
    name: category.name,
    kind: category.kind,
  });
  const categories: RecordService = {
    list: ({ filters, limit, offset, search }) => {
      const wanted = uniqueKey(search);
      const kinds = (filters["kind"] ?? []) as readonly string[];
      const rows = treasury
        .listCategories()
        .filter(
          ({ kind, name }) =>
            uniqueKey(name).includes(wanted) &&
            (kinds.length === 0 || kinds.includes(kind))
        );
      return {
        rows: rows.slice(offset, offset + limit).map(categoryRow),
        total: rows.length,
      };
    },
    get: (id) => {
      const found = treasury.listCategories().find((each) => each.id === id);
      return found === undefined ? null : categoryRow(found);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const kind = value("kind") as CategoryKind;
      const name = (value("name") as string).trim();
      if (id !== null) {
        if (previous?.["kind"] !== kind)
          throw membershipError(
            "INVALID",
            "Gelir ya da gider olduğu sonradan değişmez.",
            "kind"
          );
        return treasury.updateCategory(id as CategoryId, version as number, {
          name,
        }).id;
      }
      // One removed before comes back with the movements it had.
      const gone = treasury
        .listCategories({ includeInactive: true })
        .find(
          (each) =>
            !each.isActive &&
            each.kind === kind &&
            uniqueKey(each.name) === uniqueKey(name)
        );
      return gone === undefined
        ? treasury.createCategory({ kind, name }).id
        : treasury.updateCategory(gone.id, gone.version, {
            name,
            isActive: true,
          }).id;
    },
    // Its movements keep its name: it only stops being offered.
    remove: ({ id, version }) => {
      treasury.updateCategory(id as CategoryId, version, { isActive: false });
    },
  };

  const notAhead = (date: string): void => {
    if (date > clock.today())
      throw membershipError("INVALID", "Gün bugünden sonra olamaz.", "date");
  };
  const sharedBy: Till["sharedBy"] = (expense) =>
    data.db
      .prepare(
        `SELECT DISTINCT r.id FROM ${SHARES} AND json_extract(l.value, '$.source.id') = ?`
      )
      .all(expense)
      .map((row) => (row as { id: string }).id);

  const spend: Till["spend"] = ({
    account,
    category,
    amount,
    date,
    vatRate = null,
    partyName = null,
    documentRef = null,
    description = null,
    statementLine,
    accept = [],
  }) => {
    notAhead(date);
    const known = treasury.listCategories().find(({ id }) => id === category);
    if (known === undefined)
      throw membershipError("INVALID", "Bir kalem seçin.", "category");
    return treasury.recordMovement({
      accountId: open(account),
      kind: known.kind,
      amount: amount as Kurus,
      date,
      categoryId: known.id,
      vatRate: vatRate as Pct2 | null,
      partyName,
      documentRef,
      description: description ?? known.name,
      accept,
      ...(statementLine === undefined
        ? {}
        : { statementLineId: statementLine }),
    });
  };

  const takeBack: Till["takeBack"] = (expense, why) => {
    if (sharedBy(expense).length > 0)
      throw membershipError(
        "BLOCKED",
        "Bu gider dairelere dağıtılmış; önce Dağıtılan sekmesinden dağıtımı geri alın."
      );
    treasury.takeBack(expense as never, { reason: why });
  };

  /** Takes an expense back to be written anew; answers the bank's line it was of. */
  const replaced = (id: string, previous: unknown): string | null => {
    if ((previous as { is_taken_back: boolean }).is_taken_back)
      throw membershipError(
        "WRONG_STATUS",
        "Geri alınmış gider değişmez; yeniden yazın."
      );
    if (
      data.db
        .prepare(
          "SELECT 1 FROM membership_match_expense WHERE treasury_movement_id = ? AND deleted_at IS NULL"
        )
        .get(id) !== undefined
    )
      throw membershipError(
        "WRONG_STATUS",
        "Bu gider bir maçın masrafı; geri alıp maçın sayfasından yeniden yazın."
      );
    const { statementLineId } = treasury.getMovement(id as never);
    takeBack(id, "Gider düzeltildi");
    return statementLineId;
  };

  const { list, get } = tableView(data, {
    table: TREASURY_TABLES.movement,
    select: `t.date AS date, t.category_id AS category, ABS(t.amount) AS amount, t.account_id AS account,
      t.vat_rate AS vat_rate, t.party_name AS party_name, t.document_ref AS document_ref,
      t.description AS description, g.name AS category_name, a.name AS account_name,
      ${SHARED} AS is_shared,
      ${TAKEN_BACK} AS is_taken_back`,
    joins:
      "JOIN treasury_account a ON a.id = t.account_id LEFT JOIN treasury_category g ON g.id = t.category_id",
    // Every expense has a category (`spend`), and few movements do: asked for, only they are read.
    where:
      "t.category_id IS NOT NULL AND t.kind = 'expense' AND t.reversal_of IS NULL",
    booleans: ["is_taken_back", "is_shared"],
    sorts: { date: "t.date", amount: "ABS(t.amount)" },
    filters: {
      date: (value) => rangeClause("t.date", value),
      category: (value) => inClause("t.category_id", value),
      account: (value) => inClause("t.account_id", value),
    },
    name: "t.created_at DESC",
  });
  const expenses: RecordService = {
    list,
    get,
    // A written one is taken back and written again: the till's paper stays true.
    asks: { insufficient_balance: "kasada yeterli para yok" },
    save: ({ id, values, accept }, previous) => {
      const value = fieldOf(values, previous);
      const line = id === null ? null : replaced(id, previous);
      return spend({
        account: value("account") as string,
        category: value("category") as string,
        amount: value("amount") as number,
        date: value("date") as string,
        vatRate: value("vat_rate") as number | null,
        partyName: value("party_name") as string | null,
        documentRef: value("document_ref") as string | null,
        description: value("description") as string | null,
        ...(line === null ? {} : { statementLine: line }),
        ...(accept === undefined
          ? {}
          : { accept: accept as readonly Accepted[] }),
      }).id;
    },
    remove: () => {
      throw membershipError(
        "WRONG_STATUS",
        "Yazılmış gider silinmez; geri alın."
      );
    },
    undoInsert: ({ id }) => {
      takeBack(id, "İçe aktarma geri alındı");
    },
  };

  /**
   * What came by card since a till was last closed, the POS's own slip to be held against it: the
   * till's day, not the calendar's, for a till may be left open overnight. A payment of an earlier
   * day written later was on another slip, and a day that only gave money back has none. What was
   * written after the close is of its eve at the earliest: the days before are not read.
   */
  const card = (account: string): number => {
    const { closed, eve } = data.db
      .prepare(
        `SELECT COALESCE(MAX(closed_at), '') AS closed, date(MAX(closed_at), '+3 hours', '-1 day') AS eve
         FROM treasury_session WHERE account_id = ? AND status = 'closed' AND deleted_at IS NULL`
      )
      .get(account) as { closed: string; eve: string | null };
    // The POS first (CROSS JOIN keeps the order): by the day alone every till's rows would be read.
    const { sum } = data.db
      .prepare(
        `SELECT COALESCE(SUM(m.amount), 0) AS sum FROM treasury_account a CROSS JOIN treasury_movement m
         WHERE a.kind = 'pos' AND m.account_id = a.id AND m.kind IN ('collection', 'payment') AND m.date >= ? AND m.created_at > ?
           AND (m.date >= substr(m.created_at, 1, 10) OR m.date >= date(m.created_at, '+3 hours', '-1 day'))`
      )
      .get(eve ?? "", closed) as { sum: number };
    return sum;
  };

  return {
    accounts,
    categories,
    expenseOf: (name) =>
      treasury
        .listCategories()
        .find((each) => each.kind === "expense" && each.name === name)?.id ??
      categories.save(
        { id: null, version: null, values: { kind: "expense", name } },
        null
      ),
    expenses,
    open,
    move: ({ account, isIn, amount, date, description }) => {
      notAhead(date);
      return treasury.recordMovement({
        accountId: open(account),
        kind: isIn ? "income" : "expense",
        amount: amount as Kurus,
        date,
        description:
          description === ""
            ? isIn
              ? "Para girişi"
              : "Para çıkışı"
            : description,
      });
    },
    moves: () =>
      (
        data.db
          .prepare(
            `SELECT t.id, t.date, t.amount, a.name AS account, COALESCE(t.description, '') AS description, ${TAKEN_BACK} AS isTakenBack
             FROM treasury_movement t JOIN treasury_account a ON a.id = t.account_id
             WHERE t.kind IN ('income', 'expense') AND t.category_id IS NULL AND t.reversal_of IS NULL AND t.deleted_at IS NULL
             ORDER BY t.date DESC, t.created_at DESC`
          )
          .all() as (Omit<HandMove, "isTakenBack"> & {
          isTakenBack: number;
        })[]
      ).map((row) => ({ ...row, isTakenBack: row.isTakenBack === 1 })),
    sharedBy,
    spend,
    takeBack,
    day: () => {
      // There is a till from the first day on.
      treasury.accountFor({ method: "cash" });
      return {
        tills: treasury
          .dayTills({ date: clock.today() })
          .map(({ account: { id }, session }, index) => {
            // Read once: a till that was never closed has all its years in it.
            const byCard = index > 0 ? 0 : card(id);
            return {
              accountId: id,
              summary: treasury.sessionSummary(session.id),
              comparisons:
                byCard <= 0
                  ? []
                  : [{ label: "Kart", expected: byCard as Kurus }],
            };
          }),
      };
    },
  };
};

export type { HandMove, SpentOn, Till };
export { createTill };

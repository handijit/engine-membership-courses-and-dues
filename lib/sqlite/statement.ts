import { createImportProfiles } from "@handijitcom/data/sqlite";
import {
  carryMapping,
  detectHeaderRow,
  headersOf,
  suggestMapping,
  toHeaderMapping,
} from "@handijitcom/data";
import type { ColumnMapping, WireCell } from "@handijitcom/data";
import type { Account, AccountId, Contact } from "@handijitcom/domain-party";
import type { MovementId } from "@handijitcom/domain-treasury";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";
import { readStatement, statementFields } from "@handijitcom/matching";
import type {
  LineSuggestion,
  MatchTarget,
  StatementLine,
  StatementLineStatus,
} from "@handijitcom/matching";

import type { Accounts } from "./account";
import type { Billing } from "./billing";
import type { Till } from "./till";
import type { MembershipWorld } from "./world";

type Cells = readonly (readonly WireCell[])[];
type StatementFile = {
  /** The bank account the file is of. */
  readonly account: string;
  readonly rows: Cells;
  /** Left out: the one used last for this bank, else what the headers say. */
  readonly mapping?: ColumnMapping | undefined;
};

/** What a file would bring in. */
type StatementRead = {
  readonly headers: readonly string[];
  readonly fields: readonly {
    readonly key: string;
    readonly label: string;
    readonly isRequired: boolean;
  }[];
  readonly mapping: ColumnMapping;
  /** The bank's own columns of last time fit this file: nothing is left to ask. */
  readonly isRemembered: boolean;
  readonly count: number;
  /** Lines the bank's earlier files brought already. */
  readonly known: number;
  readonly from: string | null;
  readonly to: string | null;
  readonly issues: readonly {
    readonly row: number;
    readonly message: string;
  }[];
};

/** A line of the bank with whose payment it looks like. */
type BankLine = Pick<
  StatementLine,
  "id" | "version" | "date" | "amount" | "remaining" | "description" | "status"
> & {
  readonly sender: string | null;
  readonly suggested: {
    readonly account: string;
    readonly name: string;
    /** Enough to be confirmed with the others, without a look at each. */
    readonly isSure: boolean;
  } | null;
};

type Decision = {
  readonly line: string;
  /** The account that paid; or what the money was for. */
  readonly account?: string | undefined;
  readonly category?: string | undefined;
};

type Statements = {
  readonly read: (file: StatementFile) => StatementRead;
  readonly add: (file: StatementFile & { readonly fileName: string }) => {
    readonly id: string | null;
    readonly added: number;
    readonly known: number;
  };
  readonly lines: (query: {
    readonly account?: string | undefined;
    readonly statement?: string | undefined;
    readonly statuses?: readonly StatementLineStatus[] | undefined;
    readonly offset: number;
    readonly limit: number;
  }) => {
    readonly rows: readonly BankLine[];
    readonly total: number;
    readonly waiting: number;
  };
  readonly match: (decisions: readonly Decision[]) => {
    readonly count: number;
  };
  /** Takes a line's payment or expense back: it waits again. */
  readonly unmatch: (line: string, reason: string) => void;
};

const PROFILE = "bank-statement";
/** A payer's name with the very amount owed: what the user confirms together, seeing the list. */
const SURE_SCORE = 60;
/** Rows looked at for the headers: a bank writes the account's name and dates above them. */
const SAMPLE_ROWS = 40;

/** Whether the columns say enough to read a line: its day and its money. */
const isMapped = (mapping: ColumnMapping): boolean =>
  typeof mapping["date"] === "number" &&
  ["amount", "credit", "debit"].some(
    (field) => typeof mapping[field] === "number"
  );

type Words = {
  readonly aliases: string[];
  readonly references: string[];
};

const createStatements = (
  world: MembershipWorld,
  {
    accounts,
    billing,
    till,
  }: {
    readonly accounts: Accounts;
    readonly billing: Billing;
    readonly till: Till;
  }
): Statements => {
  const {
    clock,
    data,
    hooks,
    services: { matching, party, treasury },
  } = world;
  const profiles = createImportProfiles(data);
  const fields = statementFields();
  const profileOf = (account: string) =>
    profiles.list(PROFILE).find(({ name }) => name === account);
  const needBank = (account: string): void => {
    const found = treasury.listAccounts().find(({ id }) => id === account);
    if (found === undefined || found.kind === "cash")
      throw membershipError(
        "INVALID",
        "Ekstrenin banka hesabını seçin.",
        "account"
      );
  };

  const parse = ({ account, rows, mapping: given }: StatementFile) => {
    needBank(account);
    const sample = rows
      .slice(0, SAMPLE_ROWS)
      .map((row) => row.map((cell) => (cell === null ? "" : String(cell))));
    const header = detectHeaderRow(sample, fields);
    const headers = headersOf(sample, header);
    const kept = profileOf(account)?.settings.mapping;
    const mapping =
      given ??
      (kept === undefined
        ? suggestMapping(headers, fields)
        : carryMapping(kept, headers, fields));
    const { lines, issues } = isMapped(mapping)
      ? readStatement(rows.slice(header + 1), mapping, {
          firstRow: header + 2,
        })
      : { lines: [], issues: [] };
    return {
      headers,
      mapping,
      isRemembered:
        given === undefined && kept !== undefined && isMapped(mapping),
      lines,
      issues,
    };
  };

  /** Who may have sent money: every account with what it owes, the people in it and its flats. */
  const targets = (): MatchTarget[] => {
    const words = new Map<string, Words>();
    for (const { account, names, codes, numbers } of data.db
      .prepare(
        `SELECT a.id AS account,
           (SELECT json_group_array(p.name) FROM party_account_member m JOIN party_contact p ON p.id = m.contact_id
            WHERE m.account_id = a.id AND m.deleted_at IS NULL) AS names,
           (SELECT json_group_array(o.code) FROM asset_ownership w JOIN asset_object o ON o.id = w.object_id
            WHERE w.party_id = a.id AND w.deleted_at IS NULL AND o.deleted_at IS NULL) AS codes,
           (SELECT json_group_array(e.enrollment_no) FROM membership_enrollment e
            WHERE e.account_id = a.id AND e.deleted_at IS NULL) AS numbers
         FROM party_account a WHERE a.deleted_at IS NULL`
      )
      .all() as {
      account: string;
      names: string;
      codes: string;
      numbers: string;
    }[])
      words.set(account, {
        aliases: JSON.parse(names) as string[],
        references: [
          ...(JSON.parse(codes) as string[]),
          ...(JSON.parse(numbers) as string[]),
        ],
      });
    // A flat's holder has an account of their own too: the one that owes is meant, not the empty one.
    return (
      data.db
        .prepare(
          `SELECT COALESCE(i.movement_id, 'account:' || a.id) AS id, a.id AS party, c.name, i.open_amount AS amount,
             m.due_date AS date
           FROM party_account a JOIN party_contact c ON c.id = a.contact_id
             LEFT JOIN party_open_item i ON i.account_id = a.id
               AND EXISTS (SELECT 1 FROM party_movement d WHERE d.id = i.movement_id AND d.side = 'debit')
             LEFT JOIN party_movement m ON m.id = i.movement_id
           WHERE a.deleted_at IS NULL AND a.status = 'active' AND (i.movement_id IS NOT NULL OR NOT EXISTS (
             SELECT 1 FROM party_account o JOIN party_open_item w ON w.account_id = o.id
               JOIN party_movement d ON d.id = w.movement_id AND d.side = 'debit'
             WHERE o.contact_id = a.contact_id AND o.id <> a.id AND o.deleted_at IS NULL AND o.status = 'active'))
           ORDER BY m.due_date, i.movement_id`
        )
        .all() as {
        id: string;
        party: string;
        name: string;
        amount: number | null;
        date: string | null;
      }[]
    ).map(({ id, party: account, name, amount, date }) => ({
      id,
      party: account,
      name,
      amount: amount as never,
      date,
      ...(words.get(account) as Words),
    }));
  };
  const nameOf = (account: string): string => {
    const { contactId } = party.accounts.get(account as AccountId) as Account;
    return (party.contacts.get(contactId) as Contact).name;
  };

  // What the bank brought and nobody said whose it is.
  hooks.waiting.push(() => {
    const { waiting, partial } = matching.lines.list({ limit: 1 }).counts;
    const count = waiting + partial;
    return count === 0
      ? []
      : [
          {
            id: "statement",
            text: `${count} banka satırı eşleşmedi`,
            detail: "Banka ekstresi",
            contact: null,
          },
        ];
  });

  return {
    read: (file) => {
      const { headers, mapping, isRemembered, lines, issues } = parse(file);
      const shown =
        lines.length === 0
          ? null
          : matching.statements.preview({
              accountId: file.account,
              fileName: "-",
              lines,
            });
      return {
        headers,
        fields: fields.map(({ key, label, required }) => ({
          key,
          // The bank's own column, told apart from what anyone owes.
          label: key === "balance" ? "Bankadaki bakiye" : label,
          isRequired: required === true,
        })),
        mapping,
        isRemembered,
        count: lines.length,
        known: shown?.duplicates.length ?? 0,
        from: shown?.periodFrom ?? null,
        to: shown?.periodTo ?? null,
        issues: issues.map(({ row, message }) => ({ row, message })),
      };
    },
    add: ({ fileName, ...file }) => {
      const { headers, mapping, lines } = parse(file);
      if (lines.length === 0)
        throw membershipError(
          "INVALID",
          "Dosyada okunan satır yok; sütunları eşleştirin.",
          "mapping"
        );
      const { statement, lineIds, duplicates } = matching.statements.add({
        accountId: file.account,
        fileName,
        lines,
      });
      const known = profileOf(file.account);
      const settings = {
        format: "sheet" as const,
        sheet: null,
        headerRow: null,
        delimiter: null,
        fixedWidth: null,
        mapping: toHeaderMapping(mapping, headers),
      };
      if (known === undefined)
        profiles.save({ kind: PROFILE, name: file.account, settings });
      else profiles.update(known.id, known.version, { settings });
      return {
        id: statement?.id ?? null,
        added: lineIds.length,
        known: duplicates.length,
      };
    },
    lines: ({ account, statement, statuses, offset, limit }) => {
      const page = matching.lines.list({
        ...(account === undefined ? {} : { accountId: account }),
        ...(statement === undefined ? {} : { importId: statement }),
        ...(statuses === undefined ? {} : { statuses }),
        offset,
        limit,
      });
      const open = page.rows.filter(
        ({ amount, status }) =>
          amount > 0 && (status === "waiting" || status === "partial")
      );
      const suggestions = new Map<string, LineSuggestion>(
        (open.length === 0
          ? []
          : matching.lines.suggest(
              { lineIds: open.map(({ id }) => id) },
              {
                targets: targets(),
                options: { autoConfirm: { minScore: SURE_SCORE } },
              }
            )
        ).map((suggestion) => [suggestion.lineId, suggestion])
      );
      return {
        total: page.total,
        waiting: page.counts.waiting + page.counts.partial,
        rows: page.rows.map((line) => {
          const found = suggestions.get(line.id);
          const payer = found?.party ?? null;
          return {
            id: line.id,
            version: line.version,
            date: line.date,
            amount: line.amount,
            remaining: line.remaining,
            description: line.description,
            sender: line.counterpartyName,
            status: line.status,
            suggested:
              payer === null
                ? null
                : {
                    account: payer,
                    name: nameOf(payer),
                    isSure:
                      found?.isSure === true || found?.isPartySure === true,
                  },
          };
        }),
      };
    },
    match: (decisions) => {
      for (const { account, category } of decisions)
        if ((account === undefined) === (category === undefined))
          throw membershipError(
            "INVALID",
            "Satırın kimin ödemesi olduğunu ya da kalemini seçin."
          );
      const byLine = new Map(decisions.map((each) => [each.line, each]));
      const { matches } = matching.lines.match(
        decisions.map(({ line, account }) => ({
          lineId: line,
          ...(account === undefined
            ? { action: "expense" }
            : { party: account, learnSender: true }),
        })),
        {
          apply: (applied) => {
            for (const { line } of applied) {
              const { account, category } = byLine.get(line.id) as Decision;
              const day = line.date > clock.today() ? clock.today() : line.date;
              if (account === undefined)
                till.spend({
                  account: line.accountId,
                  category: category as string,
                  amount: Math.abs(line.remaining),
                  date: day,
                  description: line.description,
                  statementLine: line.id,
                });
              else
                billing.collect({
                  account,
                  amount: line.remaining,
                  method: "wire_transfer",
                  on: day,
                  into: line.accountId,
                  statementLine: line.id,
                  description: line.description,
                });
            }
          },
        }
      );
      return { count: matches.length };
    },
    unmatch: (lineId, reason) => {
      matching.lines.unmatch(lineId, {
        apply: (line) => {
          const movements = data.db
            .prepare(
              `SELECT id, party_account_id AS account FROM treasury_movement WHERE statement_line_id = ?
                 AND reversed_by IS NULL AND reversal_of IS NULL AND deleted_at IS NULL`
            )
            .all(line.id) as { id: MovementId; account: string | null }[];
          for (const { id, account } of movements) {
            treasury.reverseMovement(id, { reason });
            if (account !== null) accounts.settle(account);
          }
        },
      });
    },
  };
};

export type { BankLine, Decision, StatementRead, Statements };
export { createStatements };

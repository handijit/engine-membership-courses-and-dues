import { CASE_FILE_TABLES } from "@handijitcom/domain-case-file/sqlite";
import { createStore } from "@handijitcom/data/sqlite";
import type { AccountId } from "@handijitcom/domain-party";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  fieldOf,
  flagClause,
  inClause,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import {
  LEGAL_STAGES,
  membershipError,
} from "@handijitcom/engine-membership-courses-and-dues";

import type { Accounts } from "./account";
import { MEMBERSHIP_TABLE } from "./schema";
import { ACCOUNT_TYPE } from "./services";
import type { MembershipWorld } from "./world";

/** A pursuit's kind of file; its stages are `LEGAL_STAGES`. */
const LEGAL_FILE = "membership_legal";
const isClosing = (stage: string): boolean =>
  ["settled", "dropped"].includes(stage);

type Legal = {
  readonly record: RecordService;
  /** Pursues an account's debts: in the file that is open for it, else in a new one. */
  readonly open: (given: {
    readonly account: string;
    readonly movements: readonly string[];
    readonly reference: string;
    readonly note: string;
  }) => string;
  /** The debts of an account pursued in an open file. */
  readonly pursued: (account: string) => readonly string[];
};

const createLegal = (
  { data, services: { caseFiles, party } }: MembershipWorld,
  accounts: Accounts
): Legal => {
  const { files, fileTypes } = caseFiles;
  const debts = createStore(data, MEMBERSHIP_TABLE.legal_debt);
  if (fileTypes.get(LEGAL_FILE) === null)
    fileTypes.define(LEGAL_FILE, {
      label: "Hukuki takip",
      stages: LEGAL_STAGES.map(({ value, label }) => ({
        key: value,
        label,
        ...(value === "settled"
          ? { state: "done" as const }
          : value === "dropped"
            ? { state: "cancelled" as const }
            : {}),
      })),
    });

  const heldBy = (file: string): readonly string[] =>
    debts
      .list({ where: "file_id = ?", params: [file] })
      .map((row) => row["movement_id"] as string);
  const { list, get } = tableView(data, {
    table: CASE_FILE_TABLES.file,
    joins: `JOIN casefile_type y ON y.id = t.type_id AND y.code = '${LEGAL_FILE}'
      JOIN party_account a ON a.id = t.party_id`,
    select: `a.id AS account, a.name AS account_name, t.stage AS stage, t.reference AS reference, t.note AS note,
      t.opened_on AS opened_on, t.actual_date AS closed_on, (t.state = 'open') AS is_open,
      (SELECT COALESCE(SUM(d.amount), 0) FROM membership_legal_debt d WHERE d.file_id = t.id AND d.deleted_at IS NULL) AS amount`,
    // What was paid since is no longer pursued.
    read: (row) => {
      const held = new Set(heldBy(row.id));
      return {
        ...row,
        is_open: row["is_open"] === 1,
        remaining: accounts
          .openDebts(row["account"] as string)
          .filter(({ movement }) => held.has(movement))
          .reduce((sum, { open }) => sum + open, 0),
      };
    },
    search: "(t.search || ' ' || a.search)",
    sorts: { opened_on: "t.opened_on" },
    filters: {
      stage: "t.stage",
      account: (value) => inClause("t.party_id", value),
      open: (value) => flagClause("(t.state = 'open')", value),
    },
    name: "t.opened_on DESC, t.id DESC",
  });
  const openFile = (account: string): string | null =>
    (
      data.db
        .prepare(
          `SELECT t.id FROM casefile_file t JOIN casefile_type y ON y.id = t.type_id AND y.code = '${LEGAL_FILE}'
           WHERE t.party_type = '${ACCOUNT_TYPE}' AND t.party_id = ? AND t.state = 'open' AND t.deleted_at IS NULL`
        )
        .get(account) as { id: string } | undefined
    )?.id ?? null;
  const pursued: Legal["pursued"] = (account) => {
    const file = openFile(account);
    return file === null ? [] : heldBy(file);
  };

  return {
    record: {
      list,
      get,
      save: ({ version, values }, previous) => {
        if (previous === null)
          throw membershipError(
            "INVALID",
            "Hukuki takip, ödeyenin hesap sayfasından başlatılır."
          );
        const file = previous.id;
        const value = fieldOf(values, previous);
        const saved = files.save({
          id: file,
          version: version as number,
          reference: String(value("reference") ?? ""),
          note: String(value("note") ?? ""),
        });
        const stage = value("stage") as string;
        const before = previous["stage"] as string;
        if (stage === before) return file;
        // A closed file is taken up again first, whatever it goes on to.
        if (isClosing(before)) {
          if (openFile(previous["account"] as string) !== null)
            throw membershipError(
              "CONFLICT",
              "Bu hesabın süren başka bir takip dosyası var."
            );
          files.reopen(file, {
            reason: "Takip yeniden açıldı",
            version: saved.version,
            stage: isClosing(stage) ? "opened" : stage,
          });
          if (!isClosing(stage)) return file;
        }
        files.move(file, stage);
        return file;
      },
      remove: ({ id, version }) => {
        for (const row of debts.list({ where: "file_id = ?", params: [id] }))
          debts.remove(row["id"] as string, row["version"] as number);
        files.remove(id, version);
      },
    },
    pursued,
    open: ({ account: id, movements, reference, note }) => {
      const account = party.accounts.get(id as AccountId);
      if (account === null)
        throw membershipError("NOT_FOUND", "Hesap bulunamadı.");
      const due = new Map(
        accounts
          .openDebts(id)
          .filter(({ isOverdue }) => isOverdue)
          .map((debt) => [debt.movement, debt])
      );
      if (movements.some((movement) => !due.has(movement)))
        throw membershipError(
          "CONFLICT",
          "Yalnız gecikmiş ve ödenmemiş borç takibe alınır; listeyi yeniden açın."
        );
      const there = openFile(id);
      const held = new Set(there === null ? [] : heldBy(there));
      const file =
        there ??
        files.save({
          type: LEGAL_FILE,
          title: account.name,
          party: { type: ACCOUNT_TYPE, id, name: account.name },
          reference,
          note,
        }).id;
      for (const movement of new Set(movements))
        if (!held.has(movement))
          debts.insert({
            file_id: file,
            movement_id: movement,
            amount: (due.get(movement) as { open: number }).open,
          });
      return file;
    },
  };
};

export type { Legal };
export { createLegal };

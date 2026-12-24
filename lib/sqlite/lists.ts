import { uniqueKey } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  DEFAULT_WARN_DAYS,
  membershipError,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  ValueListCode,
  ValueSeed,
} from "@handijitcom/engine-membership-courses-and-dues";
import { sortKeyTr } from "@handijitcom/tr";

import { MEMBERSHIP_TABLE } from "./schema";
import { tableRecord } from "@handijitcom/engine-kit/sqlite";

/** The columns that keep a list's codes: an entry one of them names is not removed. */
const USES: Readonly<Record<ValueListCode, string>> = {
  document_kind:
    "SELECT 1 FROM attachment_document WHERE deleted_at IS NULL AND category = ?",
  fault_kind:
    "SELECT 1 FROM workorder_work_order WHERE deleted_at IS NULL AND complaint_category = ?",
};

type ValueItem = {
  readonly id: string;
  readonly code: string;
  readonly label: string;
  readonly required: boolean;
  readonly warnDays: number;
  readonly withoutFile: boolean;
  readonly active: boolean;
};

/** The value lists of one open file (`membership_value`). */
type Lists = {
  /** Adds the entries a program starts with that the list does not have. */
  readonly install: (list: ValueListCode, seeds: readonly ValueSeed[]) => void;
  /** The record service of a list's entries. */
  readonly record: (list: ValueListCode) => RecordService;
  /** Every entry of a list in its order, those out of use too. */
  readonly items: (list: ValueListCode) => readonly ValueItem[];
};

const createLists = (data: DataContext): Lists => {
  const store = createStore(data, MEMBERSHIP_TABLE.value);
  const hasCode = (list: ValueListCode, code: string): boolean =>
    store.count({
      where: "list_code = ? AND code_key = ?",
      params: [list, uniqueKey(code)],
    }) > 0;
  const add = (
    list: ValueListCode,
    {
      code,
      label,
      required = false,
      warnDays = DEFAULT_WARN_DAYS,
      withoutFile = false,
    }: ValueSeed
  ) => ({
    list_code: list,
    code,
    code_key: uniqueKey(code),
    label,
    label_sort: sortKeyTr(label),
    sort_order: store.count({ where: "list_code = ?", params: [list] }),
    active: true,
    attributes_json: { required, warnDays, withoutFile },
  });

  /** A new entry's code: its label folded, with a number when another entry has it. */
  const newCode = (list: ValueListCode, label: string): string => {
    const base = uniqueKey(label).toLowerCase();
    let code = base;
    for (let next = 2; hasCode(list, code); next += 1) code = `${base} ${next}`;
    return code;
  };

  return {
    install: (list, seeds) => {
      for (const seed of seeds)
        if (!hasCode(list, seed.code)) store.insert(add(list, seed));
    },
    items: (list) =>
      (
        data.db
          .prepare(
            `SELECT id, code, label, active,
               json_extract(attributes_json, '$.required') AS required,
               json_extract(attributes_json, '$.warnDays') AS warnDays,
               json_extract(attributes_json, '$.withoutFile') AS withoutFile
             FROM membership_value WHERE list_code = ? AND deleted_at IS NULL
             ORDER BY sort_order, label_sort`
          )
          .all(list) as (Omit<
          ValueItem,
          "active" | "required" | "withoutFile"
        > & {
          active: number;
          required: number;
          withoutFile: number | null;
        })[]
      ).map((row) => ({
        ...row,
        active: row.active === 1,
        required: row.required === 1,
        withoutFile: row.withoutFile === 1,
      })),
    record: (list) =>
      tableRecord(data, {
        table: MEMBERSHIP_TABLE.value,
        select: `t.label AS label, t.active AS active, t.code AS code,
          json_extract(t.attributes_json, '$.required') AS required,
          COALESCE(json_extract(t.attributes_json, '$.withoutFile'), 0) AS without_file,
          json_extract(t.attributes_json, '$.warnDays') AS warn_days`,
        where: `t.list_code = '${list}'`,
        booleans: ["active", "required", "without_file"],
        filters: { active: "t.active" },
        name: "t.label_sort",
        write: ({ value, previous }) => {
          const label = value("label") as string;
          // "Vize" and "vize" are one name to who picks from the list.
          const isTaken = store
            .list({ where: "list_code = ?", params: [list] })
            .some(
              (item) =>
                item["id"] !== previous?.id &&
                uniqueKey(item["label"] as string) === uniqueKey(label)
            );
          if (isTaken)
            throw membershipError("CONFLICT", "Listede bu ad var.", "label");
          const entry = add(list, {
            code:
              previous === null
                ? newCode(list, label)
                : (previous["code"] as string),
            label,
            required: value("required") === true,
            withoutFile: value("without_file") === true,
            warnDays: (value("warn_days") ?? DEFAULT_WARN_DAYS) as number,
          });
          return previous === null
            ? { ...entry, active: value("active") }
            : {
                label,
                label_sort: entry.label_sort,
                active: value("active"),
                attributes_json: entry.attributes_json,
              };
        },
        canRemove: (row) => {
          if (
            data.db.prepare(USES[list]).get(row["code"] as string) !== undefined
          )
            throw membershipError(
              "CONFLICT",
              "Bu değer kullanılıyor; listeden kaldırmak için “Kullanımda” işaretini kaldırın."
            );
        },
      }),
  };
};

export type { Lists, ValueItem };
export { createLists };

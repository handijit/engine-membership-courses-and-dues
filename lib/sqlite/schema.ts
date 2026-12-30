import { defineTable } from "@handijitcom/data";
import type { ColumnSpec, TableDefinition } from "@handijitcom/data";
import {
  COMMON_COLUMNS_SQL,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import { settingTable } from "@handijitcom/engine-kit/sqlite";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({ name: "membership", prefix: "membership_" });

const SETTING = settingTable(ENGINE.prefix);

/**
 * One column written once: its SQL (`$` stands for its name) and its declaration for the store.
 * The table's SQL and its `defineTable` declaration are both made from it, so they never differ.
 */
type Column = { readonly sql: string; readonly spec: ColumnSpec };

const text: Column = {
  sql: "TEXT NOT NULL DEFAULT ''",
  spec: { type: "text" },
};
const required: Column = {
  sql: "TEXT NOT NULL CHECK ($ <> '')",
  spec: { type: "text" },
};
const optionalText: Column = {
  sql: "TEXT",
  spec: { type: "text", nullable: true },
};
const optionalInstant: Column = {
  sql: "TEXT",
  spec: { type: "instant", nullable: true },
};
const day: Column = {
  sql: "TEXT NOT NULL CHECK (length($) = 10)",
  spec: { type: "date" },
};
const optionalDay: Column = {
  sql: "TEXT CHECK (length($) = 10)",
  spec: { type: "date", nullable: true },
};
const list: Column = {
  sql: "TEXT NOT NULL DEFAULT '[]'",
  spec: { type: "json" },
};
/** What a ledger row or a final document may still have written once. */
const bond = (type: ColumnSpec["type"]): Column => ({
  sql: "TEXT",
  spec: { type, nullable: true, link: true },
});
const reversedBy = bond("id");

/** The folded key of a text column, unique among live rows (its index is in `unique`). */
const key = (of: string): Column => ({
  sql: "TEXT NOT NULL",
  spec: { type: "text", businessKey: of },
});
/** The Turkish sort key of a name (`sortKeyTr`). */
const sortText: Column = { sql: "TEXT NOT NULL", spec: { type: "text" } };
const flag = (isOn = false): Column => ({
  sql: `INTEGER NOT NULL DEFAULT ${isOn ? 1 : 0} CHECK ($ IN (0,1))`,
  spec: { type: "boolean" },
});
const whole = (check = "$ >= 0", initial?: number): Column => ({
  sql: `INTEGER NOT NULL${initial === undefined ? "" : ` DEFAULT ${initial}`} CHECK (${check})`,
  spec: { type: "integer" },
});
const optionalWhole = (check = "$ >= 0"): Column => ({
  sql: `INTEGER CHECK (${check})`,
  spec: { type: "integer", nullable: true },
});
const optionalScaled = (scale: NonNullable<ColumnSpec["scale"]>): Column => ({
  sql: "INTEGER CHECK ($ >= 0)",
  spec: { type: "integer", scale, nullable: true },
});
/** An amount that is something: an expense. */
const amount: Column = {
  sql: "INTEGER NOT NULL CHECK ($ > 0)",
  spec: { type: "integer", scale: "kurus" },
};
const ref = (table: string, cascade = ""): Column => ({
  sql: `TEXT NOT NULL REFERENCES ${table} (id)${cascade}`,
  spec: { type: "id", references: table },
});
const childOf = (table: string): Column => ref(table, " ON DELETE CASCADE");
const optionalRef = (table: string): Column => ({
  sql: `TEXT REFERENCES ${table} (id)`,
  spec: { type: "id", references: table, nullable: true },
});
const optionalPct2 = optionalScaled("pct2");
const optionalKurus = optionalScaled("kurus");
/** Kuruş the calculation may leave at nothing; `free` may be below it. */
const kurus: Column = {
  sql: "INTEGER NOT NULL CHECK ($ >= 0)",
  spec: { type: "integer", scale: "kurus" },
};
const freeKurus: Column = {
  sql: "INTEGER NOT NULL",
  spec: { type: "integer", scale: "kurus" },
};
/** A wall time, `YYYY-MM-DDTHH:MM`. */
const wallTime: Column = {
  sql: "TEXT NOT NULL CHECK (length($) = 16)",
  spec: { type: "wall-time" },
};
/** A clock time, `HH:MM`. */
const clockTime: Column = {
  sql: "TEXT NOT NULL CHECK (length($) = 5)",
  spec: { type: "text" },
};
const optionalClockTime: Column = {
  sql: "TEXT CHECK (length($) = 5)",
  spec: { type: "text", nullable: true },
};
const json = (empty: "[]" | "{}"): Column => ({
  sql: `TEXT NOT NULL DEFAULT '${empty}'`,
  spec: { type: "json" },
});
/** The service writes TRY: a program of the engine keeps no other currency. */
const currency: Column = {
  sql: "TEXT NOT NULL DEFAULT 'TRY'",
  spec: { type: "text" },
};
const plainId: Column = { sql: "TEXT NOT NULL", spec: { type: "id" } };
const optionalId: Column = {
  sql: "TEXT",
  spec: { type: "id", nullable: true },
};

type Table = {
  readonly class?: "main" | "ledger" | "document";
  /** A document's column that makes it final. */
  readonly final?: string;
  readonly columns: Readonly<Record<string, Column>>;
  readonly search?: readonly string[];
  /** Unique among live rows; in a ledger among those that are not reversed. */
  readonly unique?: readonly string[];
  /** Plain indexes: the columns, and the rows they hold when it is not all of them. */
  readonly index?: readonly (string | readonly [on: string, where: string])[];
  readonly checks?: readonly string[];
};

/** Section 3.2's tables in its order, by the module that writes them. */
const TABLES = {
  // core
  value: {
    columns: {
      list_code: required,
      code: required,
      code_key: key("code"),
      label: required,
      label_sort: sortText,
      sort_order: whole("$ >= 0", 0),
      active: flag(true),
      attributes_json: json("{}"),
    },
    search: ["label"],
    unique: ["list_code, code_key"],
  },
  // party
  person: {
    columns: {
      contact_id: ref("party_contact"),
      photo_consent: flag(),
      fields_json: json("{}"),
    },
    unique: ["contact_id"],
  },
  // catalog
  level: {
    columns: {
      track: required,
      track_key: key("track"),
      order_no: whole("$ >= 1"),
      name: required,
      name_sort: sortText,
      pass_score: optionalWhole("$ BETWEEN 0 AND 100"),
      min_attendance_pct2: optionalPct2,
    },
    search: ["track", "name"],
    unique: ["track_key, order_no"],
  },
  service: {
    columns: {
      code: required,
      code_key: key("code"),
      name: required,
      name_sort: sortText,
      kind: required,
      price: kurus,
      currency,
      vat_pct2: optionalPct2,
      exemption_code: optionalText,
      revenue_item_id: ref("billingschedule_revenue_item"),
      billing_period: required,
      duration_days: optionalWhole("$ > 0"),
      entitlement_kind_id: optionalRef("entitlement_kind"),
      entitlement_unit: optionalText,
      entitlement_amount: optionalWhole("$ > 0"),
      expires_after_days: optionalWhole("$ > 0"),
      freeze_allowance_days: optionalWhole(),
      freeze_allowance_count: optionalWhole(),
      cancel_window_min: optionalWhole(),
      unit_type_code: optionalText,
      level_id: optionalRef("membership_level"),
      max_installments: optionalWhole("$ BETWEEN 1 AND 60"),
      active: flag(true),
      valid_from: optionalDay,
      valid_to: optionalDay,
    },
    search: ["code", "name"],
    unique: ["code_key"],
    index: ["kind, active"],
    checks: [
      "valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from",
    ],
  },
  service_window: {
    columns: {
      service_id: childOf("membership_service"),
      weekday: whole("$ BETWEEN 1 AND 7"),
      starts_at: clockTime,
      ends_at: clockTime,
    },
    index: ["service_id, weekday"],
    checks: ["ends_at > starts_at"],
  },
  usage_rule: {
    columns: {
      service_id: childOf("membership_service"),
      kind: required,
      basis: required,
      revenue_item_id: optionalRef("billingschedule_revenue_item"),
      unit_amount: optionalKurus,
      currency,
      refund_regime: optionalText,
      deduction_pct2: optionalPct2,
      refundable_item_ids: list,
      statuses: list,
      active: flag(true),
    },
    index: ["service_id"],
    checks: ["kind <> 'refund' OR refund_regime IS NOT NULL"],
  },
  // program
  period: {
    columns: {
      name: required,
      name_key: key("name"),
      name_sort: sortText,
      kind: required,
      starts_on: day,
      ends_on: day,
      closed_at: optionalInstant,
      closed_note: optionalText,
    },
    search: ["name"],
    unique: ["name_key"],
    index: ["starts_on"],
    checks: ["ends_on >= starts_on"],
  },
  group: {
    columns: {
      code: required,
      code_key: key("code"),
      name: required,
      name_sort: sortText,
      kind: required,
      period_id: optionalRef("membership_period"),
      service_id: optionalRef("membership_service"),
      level_id: optionalRef("membership_level"),
      instructor_id: optionalRef("employee_staff"),
      room_object_id: optionalRef("asset_object"),
      capacity: optionalWhole("$ > 0"),
      staff_ratio: optionalWhole("$ > 0"),
      birth_year_from: optionalWhole("$ BETWEEN 1900 AND 2200"),
      birth_year_to: optionalWhole("$ BETWEEN 1900 AND 2200"),
      scope_value: optionalText,
      arrives_at: optionalClockTime,
      series_id: optionalRef("scheduling_series"),
      status: required,
    },
    search: ["code", "name"],
    // A group without a period is one of the period "none".
    unique: ["coalesce(period_id, ''), code_key"],
    index: ["level_id", "instructor_id"],
    checks: [
      "birth_year_to IS NULL OR birth_year_from IS NULL OR birth_year_to >= birth_year_from",
    ],
  },
  group_member: {
    columns: {
      group_id: ref("membership_group"),
      contact_id: ref("party_contact"),
      enrollment_id: optionalRef("membership_enrollment"),
      starts_on: day,
      ends_on: optionalDay,
      reason: optionalText,
      makeup: flag(),
    },
    index: ["group_id, contact_id, starts_on", "contact_id"],
    checks: ["ends_on IS NULL OR ends_on >= starts_on"],
  },
  // enrollment
  enrollment: {
    columns: {
      enrollment_no: required,
      contact_id: ref("party_contact"),
      account_id: ref("party_account"),
      service_id: ref("membership_service"),
      group_id: optionalRef("membership_group"),
      unit_object_id: optionalRef("asset_object"),
      period_id: optionalRef("membership_period"),
      starts_on: day,
      ends_on: optionalDay,
      status: required,
      list_price: kurus,
      net_amount: kurus,
      /** What a flat's dues are lowered by; its fee follows the price of its dues. */
      discount_pct2: optionalPct2,
      currency,
      contract_no: optionalText,
      billing_plan_id: optionalRef("billingschedule_plan"),
      entitlement_package_id: optionalRef("entitlement_package"),
      source_type: optionalText,
      source_id: optionalId,
      end_reason: optionalText,
      /** What it was before each change of its last day, person, group or freeze: `[{ at, what, was }]`. */
      past_json: json("[]"),
    },
    search: ["enrollment_no", "contract_no"],
    unique: ["enrollment_no"],
    index: [
      "contact_id, status",
      "account_id",
      "group_id",
      ["unit_object_id", "status IN ('active','frozen')"],
    ],
    checks: ["ends_on IS NULL OR ends_on >= starts_on"],
  },
  member_event: {
    class: "ledger",
    columns: {
      contact_id: ref("party_contact"),
      enrollment_id: optionalRef("membership_enrollment"),
      kind: required,
      occurred_on: day,
      category_code: optionalText,
      days: optionalWhole("$ > 0"),
      reason: optionalText,
      reversed_by: reversedBy,
    },
    index: ["contact_id, occurred_on", "enrollment_id"],
    checks: ["kind <> 'leave' OR coalesce(reason, '') <> ''"],
  },
  refund: {
    class: "ledger",
    columns: {
      enrollment_id: ref("membership_enrollment"),
      refund_on: day,
      basis: required,
      net_amount: kurus,
      non_refundable: kurus,
      earned: kurus,
      deduction: kurus,
      kept: kurus,
      paid: kurus,
      refund_amount: freeKurus,
      currency,
      used: whole(),
      total: whole("$ > 0"),
      payout: required,
      treasury_movement_id: optionalRef("treasury_movement"),
      // The stays in groups it ended, as they were: its reversal puts them back.
      stays: list,
      // The credits of the meals not eaten it wrote: its reversal takes them back.
      absences: list,
      reason: required,
      reversed_by: reversedBy,
    },
    unique: ["enrollment_id"],
    checks: ["used <= total"],
  },
  level_move: {
    class: "ledger",
    columns: {
      contact_id: ref("party_contact"),
      enrollment_id: optionalRef("membership_enrollment"),
      from_level_id: optionalRef("membership_level"),
      to_level_id: ref("membership_level"),
      period_id: optionalRef("membership_period"),
      decided_on: day,
      basis: required,
      score: optionalWhole(),
      reversed_by: reversedBy,
    },
    index: ["contact_id, decided_on"],
  },
  // leads
  queue_entry: {
    columns: {
      contact_id: ref("party_contact"),
      service_id: optionalRef("membership_service"),
      group_id: optionalRef("membership_group"),
      requested_on: day,
      priority: whole("$ >= 0", 0),
      status: required,
      offer_expires_at: optionalInstant,
    },
    index: ["service_id, status, requested_on"],
    checks: ["service_id IS NOT NULL OR group_id IS NOT NULL"],
  },
  // assessment
  certificate: {
    class: "document",
    final: "issued_at",
    columns: {
      contact_id: ref("party_contact"),
      enrollment_id: optionalRef("membership_enrollment"),
      kind: required,
      no: required,
      verify_code: required,
      issued_at: optionalInstant,
      cancelled_at: bond("instant"),
      cancel_reason: bond("text"),
    },
    unique: ["kind, no", "verify_code"],
  },
  // handover
  pickup: {
    columns: {
      contact_id: ref("party_contact"),
      on_date: day,
      expected_at: optionalClockTime,
      arrived_at: optionalClockTime,
      picked_up_at: optionalClockTime,
      picked_by_contact_id: optionalRef("party_contact"),
      unlisted_name: optionalText,
      parent_approval: optionalText,
      status: required,
      /** What each arrival found and the lesson's mark it wrote, the last one at the end: "Geri al" puts them back. */
      arrivals_json: json("[]"),
    },
    unique: ["contact_id, on_date"],
    index: ["on_date"],
    checks: [
      "coalesce(unlisted_name, '') = '' OR coalesce(parent_approval, '') <> ''",
    ],
  },
  // logbook
  log_entry: {
    class: "ledger",
    columns: {
      contact_id: ref("party_contact"),
      group_id: optionalRef("membership_group"),
      on_date: day,
      kind: required,
      value_json: json("{}"),
      note: optionalText,
      summary_at: bond("instant"),
      reversed_by: reversedBy,
    },
    index: ["on_date, group_id", "contact_id, on_date"],
  },
  // equipment
  issue: {
    class: "ledger",
    columns: {
      contact_id: ref("party_contact"),
      variant_id: ref("product_variant"),
      size: optionalText,
      qty: whole("$ > 0"),
      issued_on: day,
      returned_on: bond("date"),
      stock_movement_id: optionalRef("stock_movement"),
      reversed_by: reversedBy,
    },
    index: [["contact_id", "returned_on IS NULL"]],
  },
  // messaging
  invitation: {
    columns: {
      subject_type: required,
      subject_id: plainId,
      contact_id: ref("party_contact"),
      invited_at: optionalInstant,
      answer: optionalText,
      answered_at: optionalInstant,
    },
    unique: ["subject_type, subject_id, contact_id"],
    index: ["contact_id"],
  },
  // match
  match: {
    columns: {
      group_id: optionalRef("membership_group"),
      opponent: required,
      starts_at_local: wallTime,
      venue: optionalText,
      away: flag(),
      budget: optionalKurus,
      currency,
      status: required,
      result: optionalText,
    },
    search: ["opponent", "venue"],
    index: ["starts_at_local"],
  },
  match_player: {
    columns: {
      match_id: childOf("membership_match"),
      contact_id: ref("party_contact"),
      role: required,
      invitation_id: optionalRef("membership_invitation"),
      travels: flag(),
    },
    unique: ["match_id, contact_id"],
    index: ["contact_id"],
  },
  match_expense: {
    class: "ledger",
    columns: {
      match_id: ref("membership_match"),
      item: required,
      amount,
      currency,
      treasury_movement_id: optionalRef("treasury_movement"),
      reversed_by: reversedBy,
    },
    index: ["match_id"],
  },
  // board
  meeting: {
    columns: {
      body: required,
      kind: required,
      starts_at_local: wallTime,
      place: optionalText,
      second_on: optionalDay,
      first_meeting_id: optionalRef("membership_meeting"),
      qualified: flag(),
      agenda_json: json("[]"),
      quorum_basis: required,
      round: whole("$ >= 1", 1),
      status: required,
    },
    index: ["starts_at_local"],
  },
  // billing: the debts a legal file pursues, each with what was unpaid when it was taken in
  legal_debt: {
    columns: {
      file_id: ref("casefile_file"),
      movement_id: ref("party_movement"),
      amount: kurus,
    },
    unique: ["file_id, movement_id"],
    index: ["movement_id"],
  },
  meeting_attendee: {
    columns: {
      meeting_id: childOf("membership_meeting"),
      contact_id: optionalRef("party_contact"),
      unit_object_id: optionalRef("asset_object"),
      land_share: optionalWhole(),
      present: flag(),
      proxy_name: optionalText,
      eligible: flag(true),
    },
    unique: [
      "meeting_id, coalesce(contact_id, ''), coalesce(unit_object_id, '')",
    ],
    index: ["contact_id"],
  },
  resolution: {
    class: "document",
    final: "finalized_at",
    columns: {
      meeting_id: ref("membership_meeting"),
      body: required,
      no: text,
      text: required,
      votes_for: whole("$ >= 0", 0),
      votes_against: whole("$ >= 0", 0),
      votes_abstain: whole("$ >= 0", 0),
      follow_up_on: bond("date"),
      follow_up_status: bond("text"),
      finalized_at: optionalInstant,
      cancelled_at: bond("instant"),
      cancel_reason: bond("text"),
    },
    search: ["no", "text"],
    index: ["meeting_id", "follow_up_status, follow_up_on"],
  },
  // facility
  fault: {
    columns: {
      work_order_id: ref("workorder_work_order"),
      contact_id: optionalRef("party_contact"),
      staff_id: optionalRef("employee_staff"),
      vendor: optionalText,
    },
    unique: ["work_order_id"],
    index: ["contact_id", "staff_id"],
  },
  // fund
  fund: {
    columns: {
      code: required,
      code_key: key("code"),
      name: required,
      name_sort: sortText,
      target: optionalKurus,
      currency,
      revenue_item_ids: list,
      expense_item_ids: list,
      active: flag(true),
    },
    search: ["code", "name"],
    unique: ["code_key"],
  },
} satisfies Readonly<Record<string, Table>>;

/** A table of the engine by its name without the prefix. */
type MembershipTableName = "setting" | keyof typeof TABLES;

/** A column as it is declared, its own name in its checks. */
const columnSql = (column: string, { sql }: Column): string =>
  `${column} ${sql.replaceAll("$", column)}`;

/** A table's `CREATE TABLE` with its indexes. */
const sqlOf = (short: string, table: Table): string => {
  const name = `${ENGINE.prefix}${short}`;
  const lines = [
    COMMON_COLUMNS_SQL,
    ...Object.entries(table.columns).map(([name, column]) =>
      columnSql(name, column)
    ),
    ...(table.search === undefined ? [] : [SEARCH_COLUMN_SQL]),
    ...(table.checks ?? []).map((check) => `CHECK (${check})`),
  ];
  const live =
    "reversed_by" in table.columns
      ? "deleted_at IS NULL AND reversed_by IS NULL"
      : "deleted_at IS NULL";
  // `_u1`, `_u2` for the unique ones, `_i1` for the rest: a name of its columns gets too long.
  return [
    `CREATE TABLE ${name} (\n  ${lines.join(",\n  ")}\n)`,
    ...(table.unique ?? []).map(
      (on, position) =>
        `CREATE UNIQUE INDEX ${name}_u${position + 1}_idx ON ${name} (${on}) WHERE ${live}`
    ),
    ...(table.index ?? []).map((entry, position) => {
      const [on, where] = typeof entry === "string" ? [entry] : entry;
      return `CREATE INDEX ${name}_i${position + 1}_idx ON ${name} (${on})${where === undefined ? "" : ` WHERE ${where}`}`;
    }),
  ]
    .map((statement) => `${statement};`)
    .join("\n");
};

type Columns = Readonly<Record<string, Readonly<Record<string, Column>>>>;

/**
 * The columns of the later steps, by their table: a file of an earlier version gets them empty, and
 * a step stays as it was shipped.
 */
const ADDED_IN_V2: Columns = {
  enrollment: {
    /** How a month begun in its middle is asked for (`FirstMonth`); empty: by the days left of it. */
    first_month: optionalText,
  },
};
const ADDED_IN_V3: Columns = {
  enrollment: {
    /** What the discount given after it was written comes to; `net_amount` is less by it. */
    rebate_amount: optionalKurus,
    /** That discount where it was said as a share. */
    rebate_pct2: optionalPct2,
  },
};

const declared = (short: string, table: Table): TableDefinition =>
  defineTable({
    name: `${ENGINE.prefix}${short}`,
    prefix: ENGINE.prefix,
    class: table.class ?? "main",
    columns: Object.fromEntries(
      Object.entries({
        ...table.columns,
        ...ADDED_IN_V2[short],
        ...ADDED_IN_V3[short],
      }).map(([column, { spec }]) => [column, spec])
    ),
    ...(table.search === undefined ? {} : { search: table.search }),
    ...(table.final === undefined ? {} : { final: table.final }),
  });

const ENTRIES = Object.entries<Table>(TABLES);

/** What a later resolution's number must not repeat: a draft has none yet. */
const RESOLUTION_NUMBER_SQL =
  "CREATE UNIQUE INDEX membership_resolution_u1_idx ON membership_resolution (body, no) WHERE deleted_at IS NULL AND no <> '';";
/** One rule of a kind a service has at a time. */
const USAGE_RULE_KIND_SQL =
  "CREATE UNIQUE INDEX membership_usage_rule_u1_idx ON membership_usage_rule (service_id, kind) WHERE deleted_at IS NULL AND active = 1;";

/**
 * The engine's tables (engine document section 3.2) as one migration step. Until the engine is
 * published this step may change; once a program has shipped, every change is a new step.
 */
const MEMBERSHIP_SCHEMA_V1_SQL = [
  SETTING.step,
  ...ENTRIES.map(([short, table]) => sqlOf(short, table)),
  RESOLUTION_NUMBER_SQL,
  USAGE_RULE_KIND_SQL,
].join("\n\n");

const addedSql = (added: Columns): string =>
  Object.entries(added)
    .flatMap(([short, columns]) =>
      Object.entries(columns).map(
        ([name, column]) =>
          `ALTER TABLE ${ENGINE.prefix}${short} ADD COLUMN ${columnSql(name, column)};`
      )
    )
    .join("\n");
/** What 1.0.8's files get. */
const MEMBERSHIP_SCHEMA_V2_SQL = addedSql(ADDED_IN_V2);
/** What 1.1.0's files get. */
const MEMBERSHIP_SCHEMA_V3_SQL = addedSql(ADDED_IN_V3);

/** The declarations of the tables by their short name, for the store. */
const MEMBERSHIP_TABLE = Object.freeze({
  setting: SETTING.table,
  ...Object.fromEntries(
    ENTRIES.map(([short, table]) => [short, declared(short, table)])
  ),
}) as Readonly<Record<MembershipTableName, TableDefinition>>;

/** The declarations of the tables, for the undo stack, the sample and the backup. */
const MEMBERSHIP_TABLES: readonly TableDefinition[] = Object.freeze(
  Object.values(MEMBERSHIP_TABLE)
);

const SETTING_TABLE = SETTING.table;

export type { MembershipTableName };
export {
  ENGINE,
  MEMBERSHIP_SCHEMA_V1_SQL,
  MEMBERSHIP_SCHEMA_V2_SQL,
  MEMBERSHIP_SCHEMA_V3_SQL,
  MEMBERSHIP_TABLE,
  MEMBERSHIP_TABLES,
  SETTING_TABLE,
};

import { sha256Hex } from "@handijitcom/data/sqlite";
import { uniqueKey } from "@handijitcom/data";
import type {
  BasisPart,
  Component,
  KeyDetail,
  KeyId,
  LineShare,
  Method,
  RunId,
  RunInput,
  TargetInput,
} from "@handijitcom/domain-cost-allocation";
import { LIMITS } from "@handijitcom/domain-cost-allocation";
import { addMonths } from "@handijitcom/date";
import { spreadEvenly } from "@handijitcom/domain-budget";
import type {
  AccrualId,
  LateRuleId,
  RevenueItemId,
} from "@handijitcom/domain-billing-schedule";
import { ACCRUAL_SOURCE_TYPE } from "@handijitcom/domain-billing-schedule";
import type { AccountId } from "@handijitcom/domain-party";
import type { RecordService } from "@handijitcom/engine-kit";
import { fieldOf } from "@handijitcom/engine-kit/sqlite";
import {
  HELD_KINDS,
  membershipError,
  METER_KINDS,
  monthLabel,
  SHARE_METHODS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  MeterKind,
  SharePayer,
} from "@handijitcom/engine-membership-courses-and-dues";

import type { Accounts } from "./account";
import { createMeters } from "./meters";
import type { Meters } from "./meters";
import { holder } from "./units";
import type { MembershipWorld } from "./world";

/** What a share of a run is written about on an account. */
const RUN_TYPE = "costallocation.run";
/** What an expense is to the runs that share it out. */
const MOVEMENT_TYPE = "treasury.movement";
const FLAT_TYPE = "asset.object";
/** The item shares are entered as: made when the first is written. */
const SHARE_ITEM = Object.freeze({ code: "share", name: "Gider payı" });

/** A flat as an expense is shared to it. */
type Flat = {
  readonly id: string;
  readonly name: string;
  readonly block: string | null;
  readonly land_share: number | null;
  readonly gross_m2: number | null;
  readonly people_count: number | null;
  readonly owner: string | null;
  readonly ownerAccount: string | null;
  readonly tenant: string | null;
  readonly tenantAccount: string | null;
};

/** What is shared: amounts under one name, by a key, asked from the owner or whoever lives there. */
type Sharing = {
  readonly label: string;
  readonly key: string;
  readonly payer: SharePayer;
  /** The last day of the round of reading a meter's part is worked out from; default the latest. */
  readonly round?: string | undefined;
  readonly lines: readonly {
    readonly label: string;
    readonly amount: number;
    readonly source?: { readonly type: string; readonly id: string };
  }[];
  /** What the whole of it is for (a fund). */
  readonly source?: { readonly type: string; readonly id: string };
  /** What the shares are entered as; default "Gider payı". */
  readonly item?: string;
};

type ShareLine = {
  readonly unit: string;
  readonly name: string;
  /** Who pays; null when nobody is registered there. */
  readonly payer: string | null;
  readonly account: string | null;
  readonly basis: string;
  readonly amount: number;
};
type SharePreview = {
  /** Names what was shown: a run is posted for the shares the user saw, or not at all. */
  readonly token: string;
  readonly label: string;
  readonly total: number;
  readonly lines: readonly ShareLine[];
  /** How many runs it is written as: one holds so many expenses and no more. */
  readonly runs: number;
};
type PostedShare = {
  readonly id: string;
  readonly label: string;
  readonly on: string;
  readonly keyName: string;
  readonly total: number;
  readonly count: number;
  readonly open: number;
  readonly isTakenBack: boolean;
};
type OpenExpense = {
  readonly id: string;
  readonly date: string;
  readonly category: string;
  readonly description: string;
  readonly party: string | null;
  readonly amount: number;
  /** The key its category was shared by last. */
  readonly key: string | null;
};

/** The expenses one run holds, by the package's own limit. */
const MOST_LINES = LIMITS.lines;

type Allocation = {
  readonly keys: RecordService;
  readonly meters: Meters;
  readonly flats: () => readonly Flat[];
  /** The key a category's expenses are shared by, and keeping it. */
  readonly keyOf: (category: string) => KeyDetail | null;
  readonly remember: (category: string, key: string | null) => void;
  /** What the flats would pay of amounts, without a run: for the year's plan. */
  readonly shares: (
    sharing: Sharing,
    options?: { readonly isForecast?: boolean }
  ) => readonly ShareLine[];
  /** The expenses no run in force shares and no fund pays, the latest first. */
  readonly open: (query: {
    readonly search: string;
    readonly offset: number;
    readonly limit: number;
  }) => {
    readonly rows: readonly OpenExpense[];
    readonly total: number;
  };
  /** The expenses as sharings of one kind, each with as many as a run holds. */
  readonly ofExpenses: (
    expenses: readonly string[],
    how: Pick<Sharing, "key" | "payer" | "round">
  ) => readonly Sharing[];
  /** Every flat's part of all of them together. */
  readonly preview: (sharings: readonly Sharing[]) => SharePreview;
  /** Writes them all or none. */
  readonly post: (
    sharings: readonly Sharing[],
    given: {
      readonly token: string;
      readonly dueOn: string;
      /** Into how many months it is split. */
      readonly months?: number;
    }
  ) => {
    readonly runs: readonly string[];
    readonly count: number;
    readonly total: number;
  };
  /** The expenses shared, or with a source what that thing (a fund) asked for. */
  readonly list: (source?: string) => readonly PostedShare[];
  /** A run as it was written: each flat's share, who was asked for it and how it was worked out. */
  readonly written: (run: string) => {
    readonly on: string;
    readonly reason: string;
    readonly lines: readonly Omit<ShareLine, "account" | "unit">[];
  };
  readonly reverse: (run: string, reason: string) => void;
};

/** The late rule of the dues: what is shared is asked for late as they are (KMK art. 20). */
const duesRule = ({
  listRevenueItems,
}: MembershipWorld["services"]["billingSchedule"]): LateRuleId | null =>
  listRevenueItems({ includeInactive: true }).find(
    ({ code }) => code === "dues"
  )?.lateRuleId ?? null;

const number = (value: number, digits = 2): string =>
  value.toLocaleString("tr-TR", { maximumFractionDigits: digits });

/** How a share was worked out, as it is read: "arsa payı 12/1.000". */
const basisText = ({ method, driver, driverTotal }: BasisPart): string => {
  const of = (divisor = 1): string =>
    `${number(driver / divisor)}/${number(driverTotal / divisor)}`;
  return {
    equal: `eşit 1/${number(driverTotal)}`,
    land_share: `arsa payı ${of()}`,
    area: `m² ${of(10_000)}`,
    persons: `kişi ${of()}`,
    meter: `sayaç ${of(10_000)}`,
  }[method];
};

const FLATS_SQL = (today: string): string =>
  `SELECT t.id, t.code AS name, CASE WHEN py.code = 'block' THEN p.id WHEN gy.code = 'block' THEN g.id END AS block,
      ${["land_share", "gross_m2", "people_count"].map((field) => `json_extract(t.custom_json, '$.${field}') AS ${field}`).join(", ")},
      ${(["owner", "tenant"] as const)
        .map(
          (role) =>
            `${holder(role, "c.name", today)} AS ${role}, ${holder(role, "w.party_id", today)} AS ${role}Account`
        )
        .join(", ")}
    FROM asset_object t JOIN asset_type y ON y.id = t.type_id
      LEFT JOIN asset_object p ON p.id = t.parent_id LEFT JOIN asset_type py ON py.id = p.type_id
      LEFT JOIN asset_object g ON g.id = p.parent_id LEFT JOIN asset_type gy ON gy.id = g.type_id
    WHERE t.deleted_at IS NULL AND y.code IN (${HELD_KINDS.map((kind) => `'${kind}'`).join(", ")})
    ORDER BY p.code_key, length(t.code), t.code_key`;

/** The runs in force. */
const IN_FORCE =
  "r.kind = 'actual' AND r.reversed_by IS NULL AND r.reverses_id IS NULL";

const OPEN_EXPENSES = `FROM treasury_movement t LEFT JOIN treasury_category g ON g.id = t.category_id
  WHERE t.kind = 'expense' AND t.deleted_at IS NULL AND t.reversal_of IS NULL AND t.reversed_by IS NULL
    AND NOT EXISTS (SELECT 1 FROM treasury_movement k WHERE k.kind = 'adjustment'
      AND k.document_ref_type = '${MOVEMENT_TYPE}' AND k.document_ref_id = t.id)
    AND t.category_id NOT IN (SELECT i.value FROM membership_fund f, json_each(f.expense_item_ids) i WHERE f.deleted_at IS NULL)
    AND t.id NOT IN (SELECT json_extract(l.value, '$.source.id') FROM costallocation_run r, json_each(r.lines) l
      WHERE ${IN_FORCE} AND json_extract(l.value, '$.source.type') = '${MOVEMENT_TYPE}')`;

/** `allocation`: an expense shared among the flats by a key, each share a debt on an account. */
const createAllocation = (
  world: MembershipWorld,
  accounts: Accounts
): Allocation => {
  const { clock, data, hooks, program, services } = world;
  const { assets, billingSchedule, costs, invoices } = services;
  const flats: Allocation["flats"] = () =>
    data.db.prepare(FLATS_SQL(clock.today())).all() as Flat[];
  const meters = createMeters(world, flats);

  const needKey = (id: string): KeyDetail => {
    const key = costs.keys.get(id as KeyId);
    if (key === null)
      throw membershipError("NOT_FOUND", "Dağıtım anahtarı seçin.", "key");
    return key;
  };
  /** Which meter a key's part is read from; the package keeps no field for it but its note. */
  const meterOf = ({ description }: KeyDetail): MeterKind | null =>
    METER_KINDS.find(({ value }) => value === description)?.value ?? null;
  const hasMeter = ({ components }: KeyDetail): boolean =>
    components.some(({ method }) => method === "meter");
  const partsText = (key: KeyDetail): string => {
    const words: Readonly<Record<Method, string>> = {
      equal: "eşit",
      land_share: "arsa payı",
      area: "brüt m²",
      persons: "kişi sayısı",
      meter: `${METER_KINDS.find(({ value }) => value === meterOf(key))?.label.toLocaleLowerCase("tr") ?? ""} sayacı`,
    };
    return key.components
      .map(({ method, weightPct2 }) =>
        key.components.length === 1
          ? words[method]
          : `%${number(weightPct2 / 100)} ${words[method]}`
      )
      .join(", ");
  };
  const keyRow = (key: KeyDetail) => {
    const [block = null] = key.scope.groups;
    const place =
      block === null
        ? null
        : (assets.objects.get(block as never) as { name: string }).name;
    return {
      id: key.id as string,
      version: key.version,
      created_at: key.createdAt,
      updated_at: key.updatedAt,
      deleted_at: null,
      name: key.name,
      ...Object.fromEntries(
        SHARE_METHODS.map(({ value, field }) => [
          field,
          key.components.find(({ method }) => method === value)?.weightPct2 ??
            null,
        ])
      ),
      meter: meterOf(key),
      block,
      block_name: place,
      parts: [partsText(key), place].filter(Boolean).join(" · "),
    };
  };
  /** A key's own code is never shown: its name folded, with a number when it is taken. */
  const codeFor = (name: string): string => {
    const base = uniqueKey(name).slice(0, 40);
    let code = base;
    for (let next = 2; costs.keys.byCode(code) !== null; next += 1)
      code = `${base} ${String(next)}`;
    return code;
  };
  const keys: RecordService = {
    list: ({ limit, offset, search }) => {
      const rows = costs.keys
        .list({ query: search })
        .map(({ id }) => keyRow(costs.keys.get(id) as KeyDetail));
      return { rows: rows.slice(offset, offset + limit), total: rows.length };
    },
    get: (id) => {
      const key = costs.keys.get(id as KeyId);
      return key === null ? null : keyRow(key);
    },
    save: ({ id, version, values }, previous) => {
      const value = fieldOf(values, previous);
      const name = (value("name") as string).trim();
      const components = SHARE_METHODS.flatMap(
        ({ value: method, field }): Component[] => {
          const weight = (value(field) ?? 0) as number;
          return weight === 0
            ? []
            : [{ method, weightPct2: weight as Component["weightPct2"] }];
        }
      );
      if (
        components.reduce((sum, { weightPct2 }) => sum + weightPct2, 0) !==
        10_000
      )
        throw membershipError(
          "INVALID",
          "Payların toplamı %100 olmalı.",
          "equal_share"
        );
      const isMetered = components.some(({ method }) => method === "meter");
      const meter = value("meter") as string | null;
      if (isMetered && meter === null)
        throw membershipError(
          "INVALID",
          "Hangi sayaca göre olduğunu seçin.",
          "meter"
        );
      const block = value("block") as string | null;
      if (
        block !== null &&
        assets.objects.get(block as never)?.typeCode !== "block"
      )
        throw membershipError(
          "INVALID",
          `${program.term("block")} seçin; öteki yerler burada kullanılmaz.`,
          "block"
        );
      const twin = costs.keys
        .list()
        .find(
          (each) => each.id !== id && uniqueKey(each.name) === uniqueKey(name)
        );
      if (twin !== undefined)
        throw membershipError("CONFLICT", "Bu adda bir anahtar var.", "name");
      return costs.keys.save({
        ...(id === null || version === null
          ? { code: codeFor(name) }
          : { id: id as KeyId, version, code: needKey(id).code }),
        name,
        description: isMetered ? (meter as string) : "",
        components,
        scope: { groups: block === null ? [] : [block] },
      }).id;
    },
    remove: ({ id, version }) => {
      // The categories it was remembered for ask for another the next time.
      for (const pool of costs.pools.list())
        if (pool.keyId === id) costs.pools.save({ ...pool, keyId: null });
      costs.keys.remove(id as KeyId, version);
    },
  };

  const keyOf: Allocation["keyOf"] = (category) => {
    const id = costs.pools.byCode(category)?.keyId ?? null;
    return id === null ? null : costs.keys.get(id);
  };
  const remember: Allocation["remember"] = (category, key) => {
    const pool = costs.pools.byCode(category);
    if ((pool?.keyId ?? null) === key) return;
    costs.pools.save({
      ...(pool === null ? {} : { id: pool.id, version: pool.version }),
      code: category,
      name: category,
      keyId: key as KeyId | null,
    });
  };

  /** The round of reading a metered key is worked out from. */
  const roundOf = (kind: MeterKind, to: string | undefined) => {
    const rounds = meters.rounds(kind);
    const round =
      to === undefined ? rounds[0] : rounds.find((each) => each.to === to);
    if (round === undefined)
      throw membershipError(
        "INVALID",
        "Bu sayaçların en az iki okuması olmalı; önce “Sayaç okuma” ile yazın."
      );
    return round;
  };

  /** A sharing as domain-cost-allocation works it out, with who pays each flat's. */
  const work = (
    { label, lines, key: keyId, payer, round, source }: Sharing,
    isForecast = false
  ) => {
    let key = needKey(keyId);
    // Nobody knows what the meters will show: a year's plan takes the owners' shares instead.
    if (isForecast && hasMeter(key))
      key = costs.keys.byCode("land_share") ?? key;
    const meter = hasMeter(key) ? meterOf(key) : null;
    const period =
      meter === null
        ? { from: clock.today(), to: clock.today() }
        : roundOf(meter, round);
    const all = flats();
    if (all.length === 0)
      throw membershipError(
        "INVALID",
        `Önce ${program.term("unit.plural").toLocaleLowerCase("tr")} ekleyin; gider onlara dağıtılır.`
      );
    const input: RunInput = {
      kind: "actual",
      label,
      periodFrom: period.from,
      periodTo: period.to,
      ...(source === undefined ? {} : { source }),
      targets: all.map((flat): TargetInput => {
        const drivers = Object.entries({
          land_share: flat.land_share,
          area: flat.gross_m2,
          persons: flat.people_count,
          meter: meter === null ? null : meters.used(meter, flat.id, period),
        }).filter(([, value]) => value !== null);
        return {
          ref: { type: FLAT_TYPE, id: flat.id },
          label: flat.name,
          group: flat.block,
          drivers: Object.fromEntries(drivers) as NonNullable<
            TargetInput["drivers"]
          >,
        };
      }),
      lines: lines.map((line) => ({ ...line, keyId: key.id })),
    };
    const { shares, targets, total } = costs.runs.preview(input);
    const byId = new Map(all.map((flat) => [flat.id, flat]));
    // Every line is shared by the one key: the first says how for all of them.
    const basis = new Map(
      shares
        .filter(({ lineNo }) => lineNo === 1)
        .map((share) => [
          share.target.id,
          share.basis.map(basisText).join(" + "),
        ])
    );
    return {
      input,
      total: total as number,
      lines: targets.map(({ target, amount }): ShareLine => {
        const flat = byId.get(target.id) as Flat;
        const isTenant = payer === "occupant" && flat.tenantAccount !== null;
        return {
          unit: flat.id,
          name: flat.name,
          payer: isTenant ? flat.tenant : flat.owner,
          account: isTenant ? flat.tenantAccount : flat.ownerAccount,
          basis: basis.get(flat.id) as string,
          amount,
        };
      }),
    };
  };
  /** Several sharings as the flats see them: their parts of each added up. */
  const workAll = (sharings: readonly Sharing[]) => {
    const works = sharings.map((sharing) => ({
      sharing,
      ...work(sharing),
    }));
    const [first] = works as [(typeof works)[number]];
    const sums = new Map<string, number>();
    for (const { lines } of works)
      for (const { unit, amount } of lines)
        sums.set(unit, (sums.get(unit) ?? 0) + amount);
    return {
      works,
      total: works.reduce((sum, { total }) => sum + total, 0),
      lines: first.lines.map((line) => ({
        ...line,
        amount: sums.get(line.unit) as number,
      })),
    };
  };
  const tokenOf = (lines: readonly ShareLine[]): string =>
    sha256Hex(
      JSON.stringify(
        lines.map(({ unit, account, amount }) => [unit, account, amount])
      )
    );

  const shareItem = (): string => {
    const { code, name } = SHARE_ITEM;
    return (
      billingSchedule
        .listRevenueItems({ includeInactive: true })
        .find((item) => item.code === code)?.id ??
      billingSchedule.saveRevenueItem({
        code,
        name,
        lateRuleId: duesRule(billingSchedule),
      }).id
    );
  };
  const accrualsOf = (run: string) =>
    data.db
      .prepare(
        `SELECT id, account_id AS account FROM billingschedule_accrual
         WHERE source_type = '${RUN_TYPE}' AND source_id = ? AND reversal_of IS NULL AND reversed_by IS NULL ORDER BY id`
      )
      .all(run) as { id: AccrualId; account: string }[];

  hooks.inUse.push((type, id) =>
    type === "units.unit" &&
    costs.keys
      .list()
      .some(({ id: key }) =>
        (costs.keys.get(key) as KeyDetail).scope.groups.includes(id)
      )
      ? "Bir dağıtım anahtarı yalnız buraya dağıtıyor; önce anahtarı değiştirin."
      : null
  );

  return {
    keys,
    meters,
    flats,
    keyOf,
    remember,
    shares: (sharing, { isForecast = false } = {}) =>
      work(sharing, isForecast).lines,
    open: ({ search, offset, limit }) => {
      const wanted = uniqueKey(search);
      const rows = (
        data.db
          .prepare(
            `SELECT t.id, t.date, t.category_id AS categoryId, COALESCE(g.name, '') AS category,
               COALESCE(t.description, '') AS description, t.party_name AS party, ABS(t.amount) AS amount
             ${OPEN_EXPENSES} ORDER BY t.date DESC, t.created_at DESC`
          )
          .all() as (OpenExpense & { categoryId: string })[]
      ).filter(({ category, description, party }) =>
        uniqueKey(`${category} ${description} ${party ?? ""}`).includes(wanted)
      );
      return {
        rows: rows
          .slice(offset, offset + limit)
          .map(({ categoryId, ...row }) => ({
            ...row,
            key: keyOf(categoryId)?.id ?? null,
          })),
        total: rows.length,
      };
    },
    ofExpenses: (expenses, how) => {
      const rows = data.db
        .prepare(
          `SELECT t.id, t.date, COALESCE(t.description, g.name) AS label, g.name AS category, ABS(t.amount) AS amount
           ${OPEN_EXPENSES} AND t.id IN (SELECT value FROM json_each(?)) ORDER BY t.date, t.created_at`
        )
        .all(JSON.stringify(expenses)) as {
        id: string;
        date: string;
        label: string;
        category: string;
        amount: number;
      }[];
      if (rows.length === 0 || rows.length !== new Set(expenses).size)
        throw membershipError(
          "CONFLICT",
          "Seçilen giderlerden biri dağıtılmış ya da geri alınmış; listeyi yenileyin."
        );
      const last = rows.at(-1) as (typeof rows)[number];
      // One expense goes by its own words, so that two of a kind in a month are told apart.
      const names =
        rows.length === 1
          ? [last.label]
          : [...new Set(rows.map(({ category }) => category))];
      const label = `${names.length > 2 ? `${String(rows.length)} gider` : names.join(", ")} · ${monthLabel(last.date.slice(0, 7))}`;
      const parts = Math.ceil(rows.length / MOST_LINES);
      return Array.from({ length: parts }, (_, index) => ({
        ...how,
        label:
          parts === 1
            ? label
            : `${label} (${String(index + 1)}/${String(parts)})`,
        lines: rows
          .slice(index * MOST_LINES, (index + 1) * MOST_LINES)
          .map(({ id, label: words, amount }) => ({
            label: words,
            amount,
            source: { type: MOVEMENT_TYPE, id },
          })),
      }));
    },
    preview: (sharings) => {
      const { lines, total } = workAll(sharings);
      return {
        token: tokenOf(lines),
        label: (sharings[0] as Sharing).label,
        total,
        lines,
        runs: sharings.length,
      };
    },
    post: (sharings, { token, dueOn, months = 1 }) => {
      const { works, lines, total } = workAll(sharings);
      if (tokenOf(lines) !== token)
        throw membershipError(
          "CONFLICT",
          "Daireler önizlemeden sonra değişti; payları yeniden hesaplayın."
        );
      const asked = lines.filter(({ amount }) => amount > 0);
      const empty = asked.filter(({ account }) => account === null);
      if (empty.length > 0)
        throw membershipError(
          "BLOCKED",
          `Maliki yazılmamış daire var: ${empty
            .slice(0, 3)
            .map(({ name }) => name)
            .join(
              ", "
            )}${empty.length > 3 ? ` ve ${String(empty.length - 3)} daire daha` : ""}. Payları yazılacak kimse yok; önce malikini ekleyin.`
        );
      const runs = works.map(({ sharing, input, lines: shares }) => {
        const run = costs.runs.commit(input);
        const item = (sharing.item ?? shareItem()) as RevenueItemId;
        for (const { unit, name, account, amount } of shares) {
          if (amount <= 0) continue;
          for (const [index, part] of spreadEvenly(amount, months).entries())
            if (part > 0)
              billingSchedule.accrue({
                accountId: account as AccountId,
                amount: part,
                date: clock.today(),
                dueDate: addMonths(dueOn, index),
                key: `share:${run.id}:${unit}${index === 0 ? "" : `:${String(index)}`}`,
                sourceType: RUN_TYPE,
                sourceId: run.id,
                revenueItemId: item,
                description: `${sharing.label} · ${name}${months === 1 ? "" : ` · ${String(index + 1)}/${String(months)}`}`,
              });
        }
        for (const { source } of sharing.lines)
          if (source !== undefined) {
            const { category } = data.db
              .prepare(
                "SELECT category_id AS category FROM treasury_movement WHERE id = ?"
              )
              .get(source.id) as { category: string };
            remember(category, sharing.key);
          }
        return run.id;
      });
      for (const account of new Set(asked.map((line) => line.account)))
        accounts.settle(account as string);
      return { runs, count: asked.length, total };
    },
    list: (source) =>
      (
        data.db
          .prepare(
            `SELECT r.id, r.label, date(r.created_at, '+3 hours') AS "on", r.total_amount AS total,
               COALESCE(json_extract(r.lines, '$[0].keyName'), '') AS keyName, r.reversed_by IS NOT NULL AS isTakenBack,
               COUNT(DISTINCT a.account_id) AS count, COALESCE(SUM(i.open_amount), 0) AS open
             FROM costallocation_run r
               LEFT JOIN billingschedule_accrual a ON a.source_type = '${RUN_TYPE}' AND a.source_id = r.id AND a.reversal_of IS NULL
               LEFT JOIN party_open_item i ON i.movement_id = a.party_movement_id AND a.reversed_by IS NULL
             WHERE r.kind = 'actual' AND r.reverses_id IS NULL AND r.source_id IS ?1
             GROUP BY r.id ORDER BY r.created_at DESC, r.id DESC`
          )
          .all(source ?? null) as (Omit<PostedShare, "isTakenBack"> & {
          isTakenBack: number;
        })[]
      ).map((row) => ({ ...row, isTakenBack: row.isTakenBack === 1 })),
    written: (id) => {
      const payers = new Map(
        (
          data.db
            .prepare(
              `SELECT r.accrual_key AS key, c.name FROM billingschedule_accrual r JOIN party_account a ON a.id = r.account_id
                 JOIN party_contact c ON c.id = a.contact_id
               WHERE r.source_type = '${RUN_TYPE}' AND r.source_id = ? AND r.reversal_of IS NULL`
            )
            .all(id) as { key: string; name: string }[]
        ).map(({ key, name }) => [key.split(":")[2] as string, name])
      );
      const { day, reason } = data.db
        .prepare(
          `SELECT date(r.created_at, '+3 hours') AS day, COALESCE(b.reason, '') AS reason
           FROM costallocation_run r LEFT JOIN costallocation_run b ON b.id = r.reversed_by WHERE r.id = ?`
        )
        .get(id) as { day: string; reason: string };
      return {
        on: day,
        reason,
        lines: costs.runs
          .basis(id as RunId)
          .map(({ amount, label, lines, target }) => ({
            name: label,
            payer: payers.get(target.id) ?? null,
            basis: (lines[0] as LineShare).basis.map(basisText).join(" + "),
            amount,
          })),
      };
    },
    reverse: (run, reason) => {
      const accruals = accrualsOf(run);
      if (
        accruals.some(
          ({ id }) =>
            invoices.liveInvoices({ origin: { type: ACCRUAL_SOURCE_TYPE, id } })
              .length > 0
        )
      )
        throw membershipError(
          "BLOCKED",
          "Bu dağıtımın faturası kesilmiş payı var; önce o faturayı iptal edin."
        );
      costs.runs.reverse(run as RunId, reason);
      for (const { id } of accruals)
        billingSchedule.reverseAccrual(id, reason, clock.today());
      for (const account of new Set(accruals.map((row) => row.account)))
        accounts.settle(account);
    },
  };
};

export type {
  Allocation,
  Flat,
  OpenExpense,
  PostedShare,
  ShareLine,
  SharePreview,
  Sharing,
};
export { createAllocation, duesRule, MOVEMENT_TYPE, RUN_TYPE };

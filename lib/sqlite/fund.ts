import type { TemplateDefinition } from "@handijitcom/doc-template";
import { uniqueKey } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import { sortKeyTr } from "@handijitcom/tr";
import { createStore } from "@handijitcom/data/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import { tableRecord } from "@handijitcom/engine-kit/sqlite";
import {
  FUND_ASKED,
  FUND_COLLECTED,
  FUND_SPENT,
  LIVE_MONEY,
  membershipError,
  monthLabel,
  OUTPUT_NAMES,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { SharePayer } from "@handijitcom/engine-membership-courses-and-dues";

import { duesRule } from "./allocation";
import type {
  Allocation,
  PostedShare,
  SharePreview,
  Sharing,
} from "./allocation";
import { lira } from "./allocation-outputs";
import { dayText } from "./board";
import { MEMBERSHIP_TABLE } from "./schema";
import { fileName } from "./file-name";
import type { MembershipWorld } from "./world";

const FUND_TYPE = "membership.fund";

/** A list kept as JSON text in its row. */
const listOf = (text: unknown): readonly string[] =>
  JSON.parse(text as string) as readonly string[];

type FundRow = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly target: number | null;
  readonly revenue_item_ids: readonly string[];
  readonly expense_item_ids: readonly string[];
  readonly active: boolean;
};
type FundView = {
  readonly id: string;
  readonly name: string;
  readonly target: number | null;
  readonly asked: number;
  readonly collected: number;
  readonly spent: number;
  readonly levies: readonly PostedShare[];
  readonly expenses: readonly {
    readonly id: string;
    readonly date: string;
    readonly description: string;
    readonly amount: number;
  }[];
};
type Levy = {
  readonly fund: string;
  readonly amount: number;
  readonly key: string;
  readonly payer: SharePayer;
};

type Funds = {
  readonly record: RecordService;
  readonly view: (fund: string) => FundView;
  readonly preview: (levy: Levy) => SharePreview;
  readonly levy: (
    levy: Levy,
    given: {
      readonly token: string;
      readonly dueOn: string;
      readonly months: number;
    }
  ) => ReturnType<Allocation["post"]>;
};

/** `fund`: money asked of the flats for one work, what was paid of it and what it went to. */
const createFunds = (
  { clock, data, services: { billingSchedule } }: MembershipWorld,
  allocation: Allocation
): Funds => {
  const store = createStore(data, MEMBERSHIP_TABLE.fund);
  const fundOf = (row: Row): FundRow => ({
    ...(row as unknown as FundRow),
    revenue_item_ids: listOf(row["revenue_item_ids"]),
    expense_item_ids: listOf(row["expense_item_ids"]),
  });
  const need = (id: string): FundRow => {
    const row = store.get(id);
    if (row === undefined)
      throw membershipError("NOT_FOUND", "Fon bulunamadı; silinmiş olabilir.");
    return fundOf(row);
  };
  const others = (id: string | undefined): readonly FundRow[] =>
    store
      .list()
      .map(fundOf)
      .filter((fund) => fund.id !== id);

  const record = tableRecord(data, {
    table: MEMBERSHIP_TABLE.fund,
    select: `t.name AS name, t.target AS target, t.expense_item_ids AS expense_items, t.active AS active,
      x.asked AS asked, x.collected AS collected, x.spent AS spent, x.collected - x.spent AS "left"`,
    joins: `JOIN (SELECT f.id, ${FUND_ASKED} AS asked, ${FUND_COLLECTED} AS collected, ${FUND_SPENT} AS spent
      FROM membership_fund f) x ON x.id = t.id`,
    read: (row) => ({
      expense_items: listOf(row["expense_items"]),
    }),
    booleans: ["active"],
    filters: { active: "t.active" },
    write: ({ value, previous }) => {
      const name = (value("name") as string).trim();
      const items = (value("expense_items") ?? []) as readonly string[];
      const rest = others(previous?.id);
      if (rest.some((fund) => uniqueKey(fund.name) === uniqueKey(name)))
        throw membershipError("CONFLICT", "Bu adda bir fon var.", "name");
      const taken = rest.find(({ expense_item_ids }) =>
        items.some((item) => expense_item_ids.includes(item))
      );
      if (taken !== undefined)
        throw membershipError(
          "CONFLICT",
          `Seçilen kalemlerden biri “${taken.name}” fonunun; bir kalem tek fondan düşer.`,
          "expense_items"
        );
      return {
        name,
        name_sort: sortKeyTr(name),
        code: name,
        code_key: uniqueKey(name),
        target: value("target") as number | null,
        currency: "TRY",
        expense_item_ids: items,
        active: value("active") as boolean,
        ...(previous === null ? { revenue_item_ids: [] } : {}),
      };
    },
    canRemove: ({ id }) => {
      if (allocation.list(id).length > 0)
        throw membershipError(
          "CONFLICT",
          "Para istenmiş fon silinmez; “Kullanımda” işaretini kaldırın."
        );
    },
  });

  /** What the fund's shares are entered as: an item of its own, made when it first asks. */
  const itemOf = (fund: FundRow): string => {
    const [known] = fund.revenue_item_ids;
    if (known !== undefined) return known;
    const { id } = billingSchedule.saveRevenueItem({
      code: `fund-${fund.id.slice(-12)}`,
      name: fund.name,
      lateRuleId: duesRule(billingSchedule),
    });
    store.update(fund.id, fund.version, { revenue_item_ids: [id] });
    return id;
  };
  const sharingOf = ({ fund: id, amount, key, payer }: Levy): Sharing => {
    const fund = need(id);
    if (!fund.active)
      throw membershipError("WRONG_STATUS", `${fund.name} kullanımda değil.`);
    return {
      label: `${fund.name} · ${monthLabel(clock.today().slice(0, 7))}`,
      key,
      payer,
      source: { type: FUND_TYPE, id },
      lines: [{ label: fund.name, amount }],
    };
  };

  return {
    record,
    view: (id) => {
      const fund = need(id);
      const { asked, collected, spent } = record.get(id) as unknown as FundView;
      return {
        id,
        name: fund.name,
        target: fund.target,
        asked,
        collected,
        spent,
        levies: allocation.list(id),
        expenses: data.db
          .prepare(
            `SELECT t.id, t.date, COALESCE(t.description, '') AS description, -t.amount AS amount FROM treasury_movement t
             WHERE t.category_id IN (SELECT value FROM json_each(?)) AND ${LIVE_MONEY} ORDER BY t.date DESC, t.created_at DESC`
          )
          .all(JSON.stringify(fund.expense_item_ids)) as FundView["expenses"],
      };
    },
    preview: (levy) => allocation.preview([sharingOf(levy)]),
    levy: (levy, given) =>
      allocation.post(
        [{ ...sharingOf(levy), item: itemOf(need(levy.fund)) }],
        given
      ),
  };
};

const REPORT: TemplateDefinition = {
  key: "membership.fund-report",
  name: OUTPUT_NAMES["fund-report"] as string,
  kind: "list",
  paper: "A4",
  source: `{{> letterhead}}
{{#each lines as line}}<p>{{line}}</p>{{/each}}
<h2>Toplananlar</h2>
{{#if levies}}
<table class="hd-table">
<thead><tr><th>Tarih</th><th>Ne için</th><th class="num">İstenen</th><th class="num">Ödenen</th></tr></thead>
<tbody>
{{#each levies as levy}}
<tr><td>{{levy.on}}</td><td>{{levy.label}}</td><td class="num">{{levy.asked}}</td><td class="num">{{levy.paid}}</td></tr>
{{/each}}
</tbody>
</table>
{{else}}<p>Henüz para istenmedi.</p>{{/if}}
<h2>Harcananlar</h2>
{{#if expenses}}
<table class="hd-table">
<thead><tr><th>Tarih</th><th>Açıklama</th><th class="num">Tutar</th></tr></thead>
<tbody>
{{#each expenses as expense}}
<tr><td>{{expense.on}}</td><td>{{expense.name}}</td><td class="num">{{expense.amount}}</td></tr>
{{/each}}
</tbody>
</table>
{{else}}<p>Henüz harcama yok.</p>{{/if}}
{{> footer}}`,
};

/** `fund-report`: what a fund gathered and what it went to, for the owners to see. */
const registerFundOutputs = (
  { clock, outputs }: MembershipWorld,
  funds: Funds
): void => {
  outputs.register({
    code: "fund-report",
    fileName: (id) =>
      fileName("fund-report", funds.view(id).name, clock.today()),
    layouts: { A4: REPORT },
    data: (id, company) => {
      const fund = funds.view(id);
      return {
        company,
        document: {
          title: (OUTPUT_NAMES["fund-report"] as string).toLocaleUpperCase(
            "tr"
          ),
          subtitle: `${fund.name} · ${dayText(clock.today())}`,
        },
        lines: [
          ...(fund.target === null ? [] : [`Hedef: ${lira(fund.target)}.`]),
          `Toplanan ${lira(fund.collected)}, harcanan ${lira(fund.spent)}, kalan ${lira(fund.collected - fund.spent)}. Ödenmeyen ${lira(fund.asked - fund.collected)}.`,
        ],
        levies: fund.levies
          .filter(({ isTakenBack }) => !isTakenBack)
          .map(({ label, on, open, total }) => ({
            on: dayText(on),
            label,
            asked: lira(total),
            paid: lira(total - open),
          })),
        expenses: fund.expenses.map(({ amount, date, description }) => ({
          on: dayText(date),
          name: description,
          amount: lira(amount),
        })),
      };
    },
  });
};

export type { Funds, FundView };
export { createFunds, registerFundOutputs };

import type { ReportDefinition } from "@handijitcom/report";

import { LIVE_MONEY, lower, money } from "./common";
import type { ReportWords } from "./common";
import { lastDay } from "./past";

/** The budget of a year (`v`) that was in force on a day; one first written after it is the year's. */
const inForceOn = (day: string): string =>
  `v.id = (SELECT o.id FROM budget_version o WHERE o.period_id = v.period_id AND o.status IN ('in_force', 'superseded')
    AND o.deleted_at IS NULL ORDER BY report_day(o.created_at) <= ${day} DESC,
      CASE WHEN report_day(o.created_at) <= ${day} THEN o.id END DESC, o.id LIMIT 1)`;

/** What the year's budget said of each item, what came of it, and what is left. */
const budget = ({ term, today }: ReportWords): ReportDefinition => ({
  id: "budget",
  group: "allocation",
  title: "Bütçe ve gerçekleşen",
  description:
    "Kalem kalem bütçeye yazılan, bugüne kadar gerçekleşen ve kalan. Kalan eksiyse bütçe aşılmıştır.",
  keywords: "bütçe işletme projesi gerçekleşen sapma",
  // "+t.date": a budget is read by the year, and a year is most of the movements. Read in the
  // table's own order they take a fifth of what looking each up by its day does.
  source: (values) => ({
    sql: `SELECT x.id AS id, x.date AS date, x.month AS month, CASE g.kind WHEN 'income' THEN 'Gelir' ELSE 'Gider' END AS side,
      g.name AS item, x.budget AS budget, x.actual AS actual, x.budget - x.actual AS left_over
    FROM (SELECT l.id AS id, l.month || '-01' AS date, l.month AS month, l.item_id AS item_id, l.amount AS budget, 0 AS actual
        FROM budget_line l JOIN budget_version v ON v.id = l.version_id AND ${inForceOn("?1")}
        WHERE l.deleted_at IS NULL
      UNION ALL
      SELECT t.id, +t.date, substr(t.date, 1, 7), t.category_id, 0, ABS(t.amount) FROM treasury_movement t
        WHERE ${LIVE_MONEY}) x JOIN treasury_category g ON g.id = x.item_id`,
    params: [lastDay(values, today())],
  }),
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "month", label: "Ay", kind: "text" },
    { key: "side", label: "Gelir ya da gider", kind: "text" },
    { key: "item", label: term("cashCategory"), kind: "text" },
    money("budget", "Bütçe"),
    money("actual", "Gerçekleşen"),
    money("left_over", "Kalan"),
  ],
  filters: [
    {
      key: "period",
      label: "Tarih",
      type: "dateRange",
      column: "date",
      default: "year",
    },
  ],
  groupings: [
    { key: "item", label: "Kaleme göre", columns: ["side", "item"] },
    { key: "month", label: "Aya göre", columns: ["month", "side"] },
  ],
  defaultGrouping: "item",
  sort: { key: "date", direction: "asc" },
});

/** The expenses shared among the flats: each flat's part, and how it was worked out. */
const shares = ({ term }: ReportWords): ReportDefinition => ({
  id: "expense-shares",
  group: "allocation",
  title: "Dağıtılan giderler",
  description: `Her ${lower(term("apartment"))} için dağıtılan gider payları; geri alınanlar düşülmüştür.`,
  keywords: "gider dağıtım pay arsa payı sayaç",
  source: `SELECT s.id AS id, date(r.created_at, '+3 hours') AS date, r.label AS label,
      json_extract(r.lines, '$[' || (s.line_no - 1) || '].label') AS expense, s.target_label AS unit, s.amount AS amount
    FROM costallocation_result s JOIN costallocation_run r ON r.id = s.run_id
    WHERE r.kind = 'actual' AND r.reversed_by IS NULL AND r.reverses_id IS NULL AND r.source_id IS NULL`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "label", label: "Dağıtım", kind: "text" },
    { key: "expense", label: "Gider", kind: "text" },
    { key: "unit", label: term("apartment"), kind: "text" },
    money("amount", "Pay"),
  ],
  filters: [
    {
      key: "period",
      label: "Tarih",
      type: "dateRange",
      column: "date",
      default: "year",
    },
  ],
  groupings: [
    { key: "unit", label: `${term("apartment")} başına`, columns: ["unit"] },
    { key: "label", label: "Dağıtım başına", columns: ["label"] },
  ],
  defaultGrouping: "unit",
  sort: { key: "date", direction: "desc" },
});

export { budget, shares };

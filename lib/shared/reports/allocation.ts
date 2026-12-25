import type { ReportDefinition } from "@handijitcom/report";

import {
  COUNTED,
  lower,
  money,
  MONEY_ITEM,
  MONEY_KIND,
  MONEY_ROWS,
} from "./common";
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
  // Only money of an item is in a budget, and the item is on the row that takes it back too: the few
  // of them are found by the item's index. "+t.date" keeps the year's days from choosing the index
  // of days, which holds every collection.
  source: (values) => ({
    sql: `SELECT x.id AS id, x.date AS date, x.month AS month, CASE g.kind WHEN 'income' THEN 'Gelir' ELSE 'Gider' END AS side,
      g.name AS item, x.budget AS budget, x.actual AS actual, x.budget - x.actual AS left_over
    FROM (SELECT l.id AS id, l.month || '-01' AS date, l.month AS month, l.item_id AS item_id, l.amount AS budget, 0 AS actual
        FROM budget_line l JOIN budget_version v ON v.id = l.version_id AND ${inForceOn("?1")}
        WHERE l.deleted_at IS NULL
      UNION ALL
      SELECT t.id, +t.date, substr(t.date, 1, 7), ${MONEY_ITEM}, 0,
          CASE ${MONEY_KIND} WHEN 'income' THEN t.amount ELSE -t.amount END
        FROM ${MONEY_ROWS} WHERE t.category_id IS NOT NULL AND ${MONEY_KIND} IN ('income', 'expense') AND ${COUNTED}) x JOIN treasury_category g ON g.id = x.item_id`,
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
  description: `Her ${lower(term("apartment"))} için dağıtılan gider payları; geri alınan, geri alındığı gün düşülür.`,
  keywords: "gider dağıtım pay arsa payı sayaç",
  // A sharing taken back later stays on its own day and is taken off on that one.
  source: `SELECT s.id || y.sign AS id, y.date AS date, y.label AS label,
      json_extract(y.lines, '$[' || (s.line_no - 1) || '].label') AS expense, s.target_label AS unit,
      y.sign * s.amount AS amount
    FROM (SELECT w.id, w.lines, v.sign, CASE v.sign WHEN 1 THEN w.date ELSE w.back END AS date,
        CASE v.sign WHEN 1 THEN w.label ELSE 'Geri alındı: ' || w.label END AS label
      FROM (SELECT r.id, r.lines, r.label, report_day(r.created_at) AS date, report_day(b.created_at) AS back
          FROM costallocation_run r LEFT JOIN costallocation_run b ON b.id = r.reversed_by
          WHERE r.kind = 'actual' AND r.reverses_id IS NULL AND r.source_id IS NULL) w
        JOIN (SELECT 1 AS sign UNION ALL SELECT -1) v ON v.sign = 1 OR w.back IS NOT NULL
      WHERE w.back IS NOT w.date) y JOIN costallocation_result s ON s.run_id = y.id`,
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

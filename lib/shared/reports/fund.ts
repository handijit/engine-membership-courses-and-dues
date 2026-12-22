import type { ReportDefinition } from "@handijitcom/report";

import { LIVE_MONEY, money } from "./common";

/** What a fund (`f`) asked for, was paid and spent, as SQL. */
const FUND_ASKED = `(SELECT COALESCE(SUM(a.amount), 0) FROM billingschedule_accrual a
  WHERE a.revenue_item_id IN (SELECT value FROM json_each(f.revenue_item_ids)) AND a.side = 'debit'
    AND a.reversal_of IS NULL AND a.reversed_by IS NULL)`;
const FUND_COLLECTED = `(SELECT COALESCE(SUM(a.amount - COALESCE(i.open_amount, 0)), 0) FROM billingschedule_accrual a
    LEFT JOIN party_open_item i ON i.movement_id = a.party_movement_id
  WHERE a.revenue_item_id IN (SELECT value FROM json_each(f.revenue_item_ids)) AND a.side = 'debit'
    AND a.reversal_of IS NULL AND a.reversed_by IS NULL)`;
const FUND_SPENT = `(SELECT COALESCE(SUM(-t.amount), 0) FROM treasury_movement t
  WHERE t.category_id IN (SELECT value FROM json_each(f.expense_item_ids)) AND ${LIVE_MONEY})`;

/** How each fund stands: what was asked, paid, spent, and what is left in it. */
const funds = (): ReportDefinition => ({
  id: "funds",
  group: "fund",
  title: "Fon durumu",
  description: "Her fon için istenen, toplanan, harcanan ve kalan.",
  keywords: "fon demirbaş yatırım toplama",
  source: `SELECT x.*, x.asked - x.collected AS open, x.collected - x.spent AS left_over FROM (
      SELECT f.id AS id, f.name AS name, f.name_sort AS name_sort, f.target AS target, ${FUND_ASKED} AS asked,
        ${FUND_COLLECTED} AS collected, ${FUND_SPENT} AS spent
      FROM membership_fund f WHERE f.deleted_at IS NULL) x`,
  rowKey: "id",
  columns: [
    { key: "name", label: "Fon", kind: "text", sort: "name_sort" },
    money("target", "Hedef"),
    money("asked", "İstenen"),
    money("collected", "Toplanan"),
    money("open", "Ödenmeyen"),
    money("spent", "Harcanan"),
    money("left_over", "Kalan"),
  ],
  sort: { key: "name", direction: "asc" },
});

export { FUND_ASKED, FUND_COLLECTED, FUND_SPENT, funds };

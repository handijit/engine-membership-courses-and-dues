import type { ReportDefinition } from "@handijitcom/report";

import { MATCH_COSTS, MATCH_STATUSES } from "../records/match";
import { count, labelled, lower, money } from "./common";
import type { ReportWords } from "./common";

/** What each match was to cost and what it did. */
const matchBudget = ({ term }: ReportWords): ReportDefinition => ({
  id: "match-budget",
  group: "match",
  title: `${term("match")} bütçesi`,
  description: `Her ${lower(term("match.gen"))} bütçesi, harcanan ve kalan.`,
  keywords: "maç bütçe masraf deplasman gider",
  source: `SELECT t.id AS id, substr(t.starts_at_local, 1, 10) AS date, t.opponent AS opponent,
      COALESCE(g.name, '') AS team, ${labelled("t.status", MATCH_STATUSES)} AS status,
      COALESCE(t.budget, 0) AS budget, COALESCE(x.spent, 0) AS spent,
      COALESCE(t.budget, 0) - COALESCE(x.spent, 0) AS left_over, 1 AS matches
    FROM membership_match t LEFT JOIN membership_group g ON g.id = t.group_id
      LEFT JOIN (SELECT match_id, SUM(amount) AS spent FROM (${MATCH_COSTS}) GROUP BY match_id) x ON x.match_id = t.id
    WHERE t.deleted_at IS NULL`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "opponent", label: "Rakip", kind: "text" },
    { key: "team", label: term("group"), kind: "text" },
    { key: "status", label: "Durum", kind: "text" },
    count("matches", "Sayı"),
    money("budget", "Bütçe"),
    money("spent", "Harcanan"),
    money("left_over", "Kalan"),
  ],
  filters: [
    { key: "period", label: "Tarih", type: "dateRange", column: "date" },
  ],
  groupings: [
    { key: "team", label: `${term("group")} başına`, columns: ["team"] },
  ],
  sort: { key: "date", direction: "desc" },
});

export { matchBudget };

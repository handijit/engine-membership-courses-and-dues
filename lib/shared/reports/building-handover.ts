import type { ReportDefinition } from "@handijitcom/report";

import { LEGAL_FILE } from "../records/legal";
import { MEETING_BODIES } from "../records/board";
import { labelled, phoneOf } from "./common";
import type { ReportWords } from "./common";
import { FUND_COLLECTED, FUND_SPENT } from "./fund";

/** The parts of the paper, in the order they are read. */
const PARTS = [
  "Kasa ve banka",
  "Fonlar",
  "Borçlular",
  "Hukuki takip",
  "Açık arızalar",
  "Bakım planları",
  "Takipteki kararlar",
  "Süren sözleşmeler",
] as const;

/**
 * What a manager leaves to the next: the money there is, who owes, what is still to be done and
 * what binds the building. As things stand today: it is printed the day the work changes hands.
 */
const buildingHandover = ({
  settlePlans,
  today,
}: ReportWords): ReportDefinition => ({
  id: "building-handover",
  group: "facility",
  title: "Devir teslim raporu",
  description:
    "Yeni yönetime bırakılanlar: kasa, banka, borçlular, açık işler, kararlar ve sözleşmeler.",
  keywords: "yönetici değişikliği yönetim devri teslim tutanak",
  source: () => {
    settlePlans();
    return {
      // A till's balance is the treasury's own, never the sum of its history; who owes is named after
      // the page is chosen, so 20.000 debtors are not looked up to show fifty.
      sql: `SELECT x.id, x.part,
        CASE x.part WHEN 2 THEN (SELECT a.name FROM party_account a WHERE a.id = x.name) ELSE x.name END AS name,
        CASE x.part WHEN 2 THEN (SELECT ${phoneOf("c")} FROM party_account a JOIN party_contact c ON c.id = a.contact_id
          WHERE a.id = x.name) ELSE x.detail END AS detail, x.date, x.amount,
        CASE x.part ${PARTS.map((part, index) => `WHEN ${String(index)} THEN '${part}'`).join(" ")} END AS part_name FROM (
      SELECT 'a-' || a.id AS id, 0 AS part, a.name AS name, COALESCE(a.iban, '') AS detail, NULL AS date,
        COALESCE(b.balance, 0) AS amount
      FROM treasury_account a LEFT JOIN treasury_balance b ON b.account_id = a.id WHERE a.deleted_at IS NULL AND a.is_active = 1
      UNION ALL
      SELECT 'f-' || f.id, 1, f.name, '', NULL, ${FUND_COLLECTED} - ${FUND_SPENT}
      FROM membership_fund f WHERE f.deleted_at IS NULL AND f.active = 1
      UNION ALL
      SELECT 'd-' || i.account_id, 2, i.account_id, '', NULL, SUM(i.open_amount)
      FROM party_open_item i WHERE i.side = 'debit' GROUP BY i.account_id
      UNION ALL
      SELECT 'l-' || t.id, 3, (SELECT a.name FROM party_account a WHERE a.id = t.party_id), t.note, t.opened_on,
        (SELECT COALESCE(SUM(i.open_amount), 0) FROM membership_legal_debt g
          JOIN party_open_item i ON i.movement_id = g.movement_id WHERE g.file_id = t.id)
      FROM casefile_file t JOIN casefile_type y ON y.id = t.type_id AND y.code = '${LEGAL_FILE}'
      WHERE t.deleted_at IS NULL AND t.state IN ('open', 'on_hold')
      UNION ALL
      SELECT 'w-' || w.id, 4, w.complaint, o.code || COALESCE(' · ' || COALESCE(e.name, f.vendor), ''), w.opened_on, NULL
      FROM membership_fault f JOIN workorder_work_order w ON w.id = f.work_order_id AND w.deleted_at IS NULL
        JOIN asset_object o ON o.id = w.object_id LEFT JOIN employee_staff e ON e.id = f.staff_id
      WHERE f.deleted_at IS NULL AND w.completed_on IS NULL AND w.status <> 'cancelled'
      UNION ALL
      SELECT 'p-' || p.id, 5, p.name, o.code, s.due_on, NULL
      FROM asset_plan_rule p JOIN asset_object o ON o.id = p.object_id JOIN asset_plan_state s ON s.rule_id = p.id
      WHERE p.deleted_at IS NULL AND p.active = 1
      UNION ALL
      SELECT 'r-' || r.id, 6, r.text, ${labelled("r.body", MEETING_BODIES)} || ' ' || r.no, r.follow_up_on, NULL
      FROM membership_resolution r
      WHERE r.deleted_at IS NULL AND r.cancelled_at IS NULL AND r.follow_up_status = 'open'
      UNION ALL
      SELECT 'k-' || k.id, 7, a.name, COALESCE(k.title, ''), k.ends_on, k.amount
      FROM contract_contract k JOIN party_account a ON a.id = k.account_id
      WHERE k.deleted_at IS NULL AND k.status = 'active' AND k.ends_on >= ?1) x`,
      params: [today()],
    };
  },
  rowKey: "id",
  columns: [
    { key: "part_name", label: "Bölüm", kind: "text", sort: "part" },
    { key: "name", label: "Ne ya da kim", kind: "text" },
    { key: "detail", label: "Bilgi", kind: "text" },
    { key: "date", label: "Tarih", kind: "date" },
    { key: "amount", label: "Tutar", kind: "money" },
  ],
  sort: { key: "part_name", direction: "asc" },
});

export { buildingHandover };

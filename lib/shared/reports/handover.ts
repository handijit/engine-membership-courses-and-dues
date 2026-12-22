import type { ReportDefinition } from "@handijitcom/report";

import { byName, count, during, labelled } from "./common";
import type { ReportWords } from "./common";

const STATES = [
  { value: "arrived", label: "Geldi" },
  { value: "picked_up", label: "Teslim edildi" },
  { value: "absent", label: "Gelmedi" },
];
const minutes = (column: string): string =>
  `(CAST(substr(${column}, 1, 2) AS INTEGER) * 60 + CAST(substr(${column}, 4, 2) AS INTEGER))`;

/** When each came and how late, and whom they were handed to. */
const arrivals = ({ term }: ReportWords): ReportDefinition => ({
  id: "handover-arrivals",
  group: "handover",
  title: "Geç varış ve teslim",
  description: `${term("person.plural")} kaçta geldi, kaç dakika gecikti, kime teslim edildi.`,
  keywords: "geç varış teslim veli gelmedi",
  source: `SELECT p.id AS id, p.on_date AS date, c.name AS name, c.name_sort AS name_sort, c.search AS search,
      p.status AS status, ${labelled("p.status", STATES)} AS state, p.expected_at AS expected_at, p.arrived_at AS arrived_at,
      MAX(COALESCE(${minutes("p.arrived_at")} - ${minutes("p.expected_at")}, 0), 0) AS late,
      p.arrived_at > p.expected_at AS late_days, p.status = 'absent' AS absent_days, p.picked_up_at AS picked_up_at,
      COALESCE(b.name, p.unlisted_name, '') AS taken_by, COALESCE(p.parent_approval, '') AS approval
    FROM membership_pickup p JOIN party_contact c ON c.id = p.contact_id
      LEFT JOIN party_contact b ON b.id = p.picked_by_contact_id
    WHERE p.deleted_at IS NULL`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "name", label: term("person"), kind: "text", sort: "name_sort" },
    { key: "state", label: "Durum", kind: "text" },
    { key: "expected_at", label: "Beklenen", kind: "text" },
    { key: "arrived_at", label: "Geldi", kind: "text" },
    count("late", "Gecikme (dk)"),
    count("late_days", "Geciktiği gün"),
    count("absent_days", "Gelmediği gün"),
    { key: "picked_up_at", label: "Teslim", kind: "text" },
    { key: "taken_by", label: "Teslim alan", kind: "text" },
    { key: "approval", label: "Velinin onayı", kind: "text" },
  ],
  fields: ["status"],
  filters: [
    during(),
    {
      key: "status",
      label: "Durum",
      type: "choice",
      column: "status",
      options: STATES,
    },
    byName,
  ],
  groupings: [
    {
      key: "person",
      label: `${term("person")} başına`,
      columns: ["name"],
    },
  ],
  sort: { key: "date", direction: "desc" },
});

export { arrivals };

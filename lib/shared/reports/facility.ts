import type { ReportDefinition } from "@handijitcom/report";

import { count } from "./common";
import type { ReportWords } from "./common";

/** What broke where, how long it took, and whether it is the same thing again. */
const faults = ({ today }: ReportWords): ReportDefinition => ({
  id: "faults",
  group: "facility",
  title: "Arızalar",
  description: "Bildirilen arızalar, kimin baktığı ve kaç günde kapandığı.",
  keywords: "arıza bakım onarım tamir tekrar",
  source: () => ({
    sql: `SELECT w.id AS id, w.opened_on AS date, o.code AS unit, COALESCE(v.label, '') AS kind, w.complaint AS detail,
        COALESCE(e.name, f.vendor, '') AS assignee,
        CASE WHEN w.status = 'cancelled' THEN 'İptal' WHEN w.completed_on IS NOT NULL THEN 'Kapandı'
          WHEN COALESCE(f.staff_id, f.vendor) IS NOT NULL THEN 'Atandı' ELSE 'Açık' END AS state,
        CAST(julianday(COALESCE(w.completed_on, ?1)) - julianday(w.opened_on) AS INTEGER) AS days,
        CASE WHEN w.repeat_of_id IS NULL THEN 0 ELSE 1 END AS repeats, 1 AS faults
      FROM membership_fault f JOIN workorder_work_order w ON w.id = f.work_order_id AND w.deleted_at IS NULL
        JOIN asset_object o ON o.id = w.object_id
        LEFT JOIN membership_value v ON v.list_code = 'fault_kind' AND v.code = w.complaint_category AND v.deleted_at IS NULL
        LEFT JOIN employee_staff e ON e.id = f.staff_id
      WHERE f.deleted_at IS NULL`,
    params: [today()],
  }),
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "unit", label: "Yer", kind: "text" },
    { key: "kind", label: "Tür", kind: "text" },
    { key: "detail", label: "Arıza", kind: "text" },
    { key: "assignee", label: "Kim baktı", kind: "text" },
    { key: "state", label: "Durum", kind: "text" },
    { key: "days", label: "Gün", kind: "integer", sort: true },
    count("repeats", "Tekrar"),
    count("faults", "Sayı"),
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
    { key: "kind", label: "Tür başına", columns: ["kind"] },
    { key: "unit", label: "Yer başına", columns: ["unit"] },
  ],
  sort: { key: "date", direction: "desc" },
});

export { faults };

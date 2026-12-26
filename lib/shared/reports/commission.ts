import type { ReportDefinition } from "@handijitcom/report";

import { count, during, lower, money } from "./common";
import type { ReportWords } from "./common";

/** How many lessons each gave, how long, for how many, and what they earned by them. */
const lessonsGiven = ({ term }: ReportWords): ReportDefinition => ({
  id: "lessons-given",
  group: "commission",
  title: `${term("staff")} ${lower(term("lesson"))} sayısı ve hakediş`,
  description: `Yoklaması kapanmış ${lower(term("lesson.plural"))}, gelen kişi ve hesaplanmış hakediş; ${lower(term("staff"))} ve ${lower(term("group"))} bazında.`,
  keywords: `hakediş ${lower(term("lesson"))} sayısı ${lower(term("staff"))} ücret`,
  source: `SELECT s.id AS id, substr(s.starts_at, 1, 10) AS date, e.name AS staff, e.name_sort AS staff_sort,
      COALESCE(g.name, s.title, '') AS group_name, 1 AS lessons, s.duration_min AS minutes,
      (SELECT COUNT(*) FROM scheduling_attendance a WHERE a.session_id = s.id AND a.deleted_at IS NULL
        AND a.status IN ('present', 'late')) AS came,
      COALESCE((SELECT SUM(l.amount) FROM commission_line l JOIN commission_period p ON p.id = l.period_id
        WHERE l.source_id = s.id AND l.deleted_at IS NULL AND p.deleted_at IS NULL), 0) AS earned
    FROM scheduling_session s CROSS JOIN json_each(s.resources) j
      JOIN scheduling_resource r ON r.id = json_extract(j.value, '$.resourceId') AND r.kind = 'instructor'
      JOIN employee_staff e ON e.id = r.subject_id LEFT JOIN membership_group g ON g.id = s.group_id
    WHERE s.deleted_at IS NULL AND s.status <> 'cancelled' AND s.attendance_closed_at IS NOT NULL`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "staff", label: term("staff"), kind: "text", sort: "staff_sort" },
    { key: "group_name", label: term("group"), kind: "text" },
    count("lessons", term("lesson")),
    count("minutes", "Dakika"),
    count("came", "Gelen kişi"),
    money("earned", "Hakediş"),
  ],
  filters: [during()],
  groupings: [
    { key: "staff", label: `${term("staff")} başına`, columns: ["staff"] },
    { key: "group", label: `${term("group")} başına`, columns: ["group_name"] },
  ],
  defaultGrouping: "staff",
  sort: { key: "date", direction: "desc" },
});

export { lessonsGiven };

import type { ReportDefinition } from "@handijitcom/report";

import { byName, count, during, lower, money } from "./common";
import type { ReportWords } from "./common";
import {
  cancelledOn,
  endsOnAt,
  keptOn,
  lastDay,
  standingRefund,
  stoodOn,
  wasOn,
} from "./past";

/** Whose an enrolment (`e`) is, for what and where, as it was on the day asked for (`?1`). */
const WHOSE = `JOIN party_contact c ON c.id = ${keptOn("?1", "contact_id")}
  JOIN membership_service s ON s.id = e.service_id LEFT JOIN membership_group g ON g.id = ${keptOn("?1", "group_id")}
  LEFT JOIN asset_object u ON u.id = e.unit_object_id`;
const PEOPLE = `FROM membership_enrollment e ${WHOSE}`;
const WHO = `c.name AS name, c.name_sort AS name_sort, e.enrollment_no AS number, s.name AS service,
  COALESCE(g.name, u.code, '') AS place`;

/** Whether an enrolment stood on the day asked for (`?1`). */
const STOOD = stoodOn("?1", "e.created_at", "e.deleted_at");

const whoColumns = ({ term }: ReportWords): ReportDefinition["columns"] => [
  { key: "name", label: term("person"), kind: "text", sort: "name_sort" },
  { key: "number", label: "Kayıt no", kind: "code" },
  { key: "service", label: term("service"), kind: "text" },
  { key: "place", label: `${term("group")} ya da yer`, kind: "text" },
];

/** How many were enrolled on a day, service by service, whatever became of them since. */
const activeMembers = ({ term, today }: ReportWords): ReportDefinition => ({
  id: "active-members",
  group: "enrollment",
  title: "Aktif kayıt sayısı",
  description: `Seçilen günde kaydı süren kişi sayısı, ${lower(term("service.plural"))} bazında.`,
  keywords: "üye sayısı aktif",
  source: ({ on }) => ({
    sql: `SELECT s.id AS id, s.name AS service, s.name_sort AS name_sort, COUNT(DISTINCT ${keptOn("?1", "contact_id")}) AS people,
        COUNT(*) AS enrollments
      FROM membership_enrollment e JOIN membership_service s ON s.id = e.service_id
      WHERE ${STOOD} AND e.starts_on <= ?1 AND ${endsOnAt("?1")} >= ?1
        AND ${cancelledOn("?1", "refund_on")} IS NULL GROUP BY s.id`,
    params: [(on as string | null) ?? today()],
  }),
  rowKey: "id",
  columns: [
    { key: "service", label: term("service"), kind: "text", sort: "name_sort" },
    { key: "people", label: "Kişi", kind: "integer", sort: true },
    count("enrollments", "Kayıt"),
  ],
  filters: [{ key: "on", label: "Gün", type: "date", default: "today" }],
  sort: { key: "service", direction: "asc" },
});

/** Who came and who went, as it stood when the last day asked for was over. */
const joinedAndLeft = (words: ReportWords): ReportDefinition => ({
  id: "joined-and-left",
  group: "enrollment",
  title: "Yeni kayıt ve ayrılan",
  description: "Seçtiğiniz günler arasında kaydolanlar ve kaydı bitenler.",
  keywords: "yeni ayrılan biten",
  source: (values) => ({
    sql: `SELECT e.id || ':in' AS id, e.starts_on AS date, 'Kaydoldu' AS what, '' AS reason, ${WHO}, 1 AS joined, 0 AS gone
      ${PEOPLE} WHERE ${STOOD}
      UNION ALL
      SELECT x.id || ':out', COALESCE(x.cancelled_on, x.ended_on), CASE WHEN x.cancelled_on IS NULL THEN 'Süresi bitti' ELSE 'İptal etti' END,
        COALESCE(x.reason, ''), x.name, x.name_sort, x.number, x.service, x.place, 0, 1
      FROM (SELECT e.id AS id, ${cancelledOn("?1", "refund_on")} AS cancelled_on, ${cancelledOn("?1", "reason")} AS reason,
          ${endsOnAt("?1")} AS ended_on, ${WHO}
        ${PEOPLE} WHERE ${STOOD}) x
      WHERE x.cancelled_on IS NOT NULL OR (x.ended_on <= ?1 AND x.ended_on < ?2)`,
    params: [lastDay(values, words.today()), words.today()],
  }),
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "what", label: "Ne oldu", kind: "text" },
    ...whoColumns(words),
    { key: "reason", label: "Neden", kind: "text" },
    count("joined", "Kaydolan"),
    count("gone", "Ayrılan"),
  ],
  filters: [during()],
  groupings: [
    {
      key: "service",
      label: `${words.term("service")} başına`,
      columns: ["service"],
    },
  ],
  sort: { key: "date", direction: "desc" },
});

/** What was cancelled and how its refund was worked out. */
const refunds = (words: ReportWords): ReportDefinition => ({
  id: "refunds",
  group: "enrollment",
  title: "İptal ve iade",
  description: "İptal edilen kayıtlar, kesilen ve iade edilen tutar.",
  keywords: "iptal iade cayma",
  source: (values) => ({
    sql: `SELECT r.id AS id, r.refund_on AS date, r.reason AS reason, r.net_amount AS contract, r.paid AS paid,
      r.kept AS kept, MAX(r.refund_amount, 0) AS refunded, ${WHO}
    FROM membership_refund r LEFT JOIN membership_refund w ON w.id = r.reversed_by
      JOIN membership_enrollment e ON e.id = r.enrollment_id ${WHOSE}
    WHERE r.deleted_at IS NULL AND ${standingRefund("?1")}`,
    params: [lastDay(values, words.today())],
  }),
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    ...whoColumns(words),
    { key: "reason", label: "Neden", kind: "text" },
    money("contract", "Sözleşme tutarı"),
    money("paid", "Ödenen"),
    money("kept", "Hak edilen"),
    money("refunded", "İade"),
  ],
  filters: [during()],
  sort: { key: "date", direction: "desc" },
});

/** The rights left, the ones that expire first. */
const rightsLeft = (words: ReportWords): ReportDefinition => ({
  id: "rights-left",
  group: "enrollment",
  title: "Kalan hak ve süresi dolacaklar",
  description: `Kullanılmamış ${lower(words.term("entitlement"))} olanlar, süresi yakın olan önce.`,
  keywords: `${lower(words.term("entitlement"))} paket kalan süre`,
  source: () => ({
    sql: `SELECT * FROM (SELECT p.id AS id, e.contact_id AS contact_id, ${WHO}, p.expires_on AS bought_until,
        (SELECT SUM(v.units) FROM entitlement_movement v WHERE v.package_id = p.id) AS remaining,
        date(p.expires_on, '+' || (SELECT SUM(v.extend_days) FROM entitlement_movement v WHERE v.package_id = p.id) || ' days') AS until
      FROM entitlement_package p JOIN membership_enrollment e ON e.id = p.owner_id AND e.status = 'active' AND e.deleted_at IS NULL
        JOIN party_contact c ON c.id = e.contact_id JOIN membership_service s ON s.id = e.service_id
        LEFT JOIN membership_group g ON g.id = e.group_id LEFT JOIN asset_object u ON u.id = e.unit_object_id
      WHERE p.owner_type = 'membership.enrollment' AND p.deleted_at IS NULL)
      WHERE remaining > 0 AND (until IS NULL OR until >= ?1)`,
    params: [words.today()],
  }),
  rowKey: "id",
  fields: ["contact_id"],
  columns: [
    ...whoColumns(words),
    count("remaining", "Kalan"),
    { key: "until", label: "Son gün", kind: "date", sort: true },
  ],
  filters: [
    {
      key: "until",
      label: "Şu güne kadar dolan",
      type: "date",
      op: "<=",
      column: "until",
    },
  ],
  sort: { key: "until", direction: "asc" },
});

/** Whose enrolment stands still. */
const frozen = (words: ReportWords): ReportDefinition => ({
  id: "frozen",
  group: "enrollment",
  title: "Dondurulan kayıtlar",
  description: "Dondurulan kayıtlar, nedeni ve gün sayısıyla.",
  keywords: "dondurma askı",
  // One cancelled is not written again: the instant it was changed last is the one it went.
  source: (values) => ({
    sql: `SELECT x.*, CAST(julianday(x.until) - julianday(x.date) AS INTEGER) + 1 AS days
      FROM (SELECT z.id AS id, z.starts_on AS date, COALESCE(z.reason, '') AS reason, ${WHO},
          ${wasOn("?1", "z.id", "COALESCE(z.ended_on, z.ends_on)")} AS until
        FROM entitlement_freeze z JOIN membership_enrollment e ON e.id = z.owner_id AND ${STOOD} ${WHOSE}
        WHERE z.owner_type = 'membership.enrollment' AND z.deleted_at IS NULL
          AND ${stoodOn("?1", "z.created_at", "CASE WHEN z.status = 'cancelled' THEN z.updated_at END")}) x`,
    params: [lastDay(values, words.today())],
  }),
  rowKey: "id",
  columns: [
    ...whoColumns(words),
    { key: "date", label: "Başlangıç", kind: "date", sort: true },
    { key: "until", label: "Bitiş", kind: "date", sort: true },
    count("days", "Gün"),
    { key: "reason", label: "Neden", kind: "text" },
  ],
  filters: [
    {
      key: "period",
      label: "Bitiş",
      type: "dateRange",
      column: "until",
      default: "all",
    },
  ],
  sort: { key: "date", direction: "desc" },
});

/** How often each came. The lessons of the days asked for lead to the marks, never the other way. */
const attendance = ({ term }: ReportWords): ReportDefinition => ({
  id: "attendance",
  group: "attendance",
  title: "Devam ve devamsızlık",
  description: `Kişi kişi gelinen ve gelinmeyen ${lower(term("lesson.plural"))}; ${lower(term("group"))} ve ${lower(term("staff"))} bazında da.`,
  keywords: "yoklama devamsızlık geç mazeret",
  source: `SELECT a.id AS id, substr(l.starts_at, 1, 10) AS date, c.name AS name, c.name_sort AS name_sort, c.search AS search,
      COALESCE(g.name, l.title, '') AS group_name, COALESCE((SELECT r.name FROM json_each(l.resources) j JOIN scheduling_resource r
        ON r.id = json_extract(j.value, '$.resourceId') WHERE r.kind = 'instructor' LIMIT 1), '') AS instructor,
      a.status = 'present' AS present, a.status = 'late' AS late, a.status = 'absent' AS absent,
      a.status IN ('excused', 'sick') AS excused, 1 AS lessons
    FROM scheduling_session l CROSS JOIN scheduling_attendance a ON a.session_id = l.id
      JOIN party_contact c ON c.id = a.contact_id LEFT JOIN membership_group g ON g.id = l.group_id
    WHERE l.deleted_at IS NULL AND a.deleted_at IS NULL AND a.status IN ('present', 'late', 'absent', 'excused', 'sick')`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "name", label: term("person"), kind: "text", sort: "name_sort" },
    { key: "group_name", label: term("group"), kind: "text" },
    { key: "instructor", label: term("staff"), kind: "text" },
    count("lessons", term("lesson")),
    count("present", "Geldi"),
    count("late", "Geç geldi"),
    count("absent", "Gelmedi"),
    count("excused", "Mazeretli"),
  ],
  filters: [during(), byName],
  groupings: [
    {
      key: "person",
      label: `${term("person")} başına`,
      columns: ["name"],
    },
    {
      key: "group",
      label: `${term("group")} başına`,
      columns: ["group_name"],
    },
    {
      key: "instructor",
      label: `${term("staff")} başına`,
      columns: ["instructor"],
    },
  ],
  defaultGrouping: "person",
  sort: { key: "absent", direction: "desc" },
});

export {
  activeMembers,
  attendance,
  frozen,
  joinedAndLeft,
  refunds,
  rightsLeft,
};

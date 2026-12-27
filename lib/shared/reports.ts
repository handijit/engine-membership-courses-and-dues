import { debtorsReport } from "@handijitcom/domain-party";
import { cashDayReport } from "@handijitcom/domain-treasury";
import type { ReportDefinition, ReportGroup } from "@handijitcom/report";

import { hasFlats } from "./flats";
import { DEFAULT_WARN_DAYS } from "./lists";
import type { ProgramFace } from "./program";
import { GROUP_STATUSES } from "./records/program";
import { certificates, evaluations } from "./reports/assessment";
import { budget, shares } from "./reports/allocation";
import { buildingHandover } from "./reports/building-handover";
import { funds } from "./reports/fund";
import { equipmentHeld } from "./reports/equipment";
import { examResults, examTopics } from "./reports/exams";
import { lower, phoneOf } from "./reports/common";
import type { ReportWords } from "./reports/common";
import { lessonsGiven } from "./reports/commission";
import { entries } from "./reports/gate";
import { arrivals } from "./reports/handover";
import { journal } from "./reports/journal";
import { matchBudget } from "./reports/match";
import { resolutions } from "./reports/board";
import { faults } from "./reports/facility";
import { conversion, waitingList } from "./reports/leads";
import {
  activeMembers,
  attendance,
  frozen,
  joinedAndLeft,
  refunds,
  rightsLeft,
} from "./reports/members";
import {
  attendanceMoney,
  chargesAndPayments,
  discounts,
  incomeAndExpense,
  payments,
  unitDebts,
} from "./reports/money";

/** Raporlar's headings: the modules that have reports, in order. */
const reportGroups = (
  term: (key: string) => string
): readonly ReportGroup[] => [
  { id: "party", label: "Borçlar" },
  { id: "billing", label: "Tahsilat" },
  { id: "treasury", label: "Kasa" },
  { id: "allocation", label: "Bütçe ve dağıtım" },
  { id: "fund", label: "Fonlar" },
  { id: "enrollment", label: "Kayıtlar" },
  { id: "attendance", label: "Devam" },
  { id: "program", label: term("group.plural") },
  { id: "leads", label: term("lead.plural") },
  { id: "commission", label: "Hakediş" },
  { id: "gate", label: "Girişler" },
  { id: "handover", label: "Varış ve teslim" },
  { id: "assessment", label: term("assessment") },
  { id: "exams", label: "Deneme" },
  { id: "match", label: "Maçlar" },
  { id: "board", label: "Kararlar" },
  { id: "facility", label: "Bina yönetimi" },
  { id: "equipment", label: "Malzeme" },
  { id: "attachments", label: "Belgeler" },
  { id: "core", label: "Günlük" },
];

/** Who fills which group and how full it is. */
const groupFill = ({ term, today }: ReportWords): ReportDefinition => ({
  id: "group-fill",
  group: "program",
  title: `${term("group")} doluluğu`,
  description: `Açık ${lower(term("group.plural"))}, kaç kişi olduğu ve boş yer.`,
  keywords: "kontenjan doluluk mevcut",
  source: () => ({
    sql: `SELECT g.id AS id, g.name AS name, g.name_sort AS name_sort,
        COALESCE(p.name, '') AS period, COALESCE(l.name, '') AS level,
        COALESCE(e.name, '') AS instructor, g.status AS status, g.capacity AS capacity,
        COUNT(m.id) AS members,
        CASE WHEN g.capacity IS NULL THEN NULL ELSE MAX(g.capacity - COUNT(m.id), 0) END AS free
      FROM membership_group g
      LEFT JOIN membership_group_member m ON m.group_id = g.id AND m.deleted_at IS NULL
        AND m.starts_on <= ?1 AND (m.ends_on IS NULL OR m.ends_on >= ?1)
      LEFT JOIN membership_period p ON p.id = g.period_id
      LEFT JOIN membership_level l ON l.id = g.level_id
      LEFT JOIN employee_staff e ON e.id = g.instructor_id
      WHERE g.deleted_at IS NULL GROUP BY g.id`,
    params: [today()],
  }),
  rowKey: "id",
  columns: [
    { key: "name", label: term("group"), kind: "text", sort: "name_sort" },
    { key: "period", label: term("period"), kind: "text" },
    { key: "level", label: term("level"), kind: "text" },
    { key: "instructor", label: term("staff"), kind: "text" },
    {
      key: "members",
      label: "Kişi",
      kind: "integer",
      total: "sum",
      sort: true,
    },
    { key: "capacity", label: "Kontenjan", kind: "integer", total: "sum" },
    {
      key: "free",
      label: "Boş yer",
      kind: "integer",
      total: "sum",
      sort: true,
    },
  ],
  fields: ["status"],
  filters: [
    {
      key: "status",
      label: "Durum",
      type: "choice",
      column: "status",
      options: GROUP_STATUSES.map(({ value, label }) => ({ value, label })),
      default: "open",
    },
  ],
  sort: { key: "name", direction: "asc" },
});

/** The documents that run out, and those that did: licences, visas, health reports. */
const documentExpiry = ({ term, today }: ReportWords): ReportDefinition => ({
  id: "document-expiry",
  group: "attachments",
  title: "Süresi yaklaşan belgeler",
  description: "Biten ve bitmek üzere olan belgeler, en yakını önce.",
  keywords: "lisans vize sağlık raporu bitiş",
  source: () => ({
    sql: `SELECT d.id AS id, c.id AS contact_id, c.name AS name, c.name_sort AS name_sort,
        ${phoneOf("c")} AS phone, COALESCE(v.label, 'Diğer') AS kind, d.number AS number,
        d.expires_on AS expires_on,
        CAST(julianday(d.expires_on) - julianday(?1) AS INTEGER) AS days_left,
        d.expires_on < ?1 AS is_over
      FROM attachment_document d
      JOIN party_contact c ON c.id = d.entity_id AND c.deleted_at IS NULL AND c.status = 'active'
      LEFT JOIN membership_value v ON v.list_code = 'document_kind' AND v.code = d.category
        AND v.deleted_at IS NULL
      WHERE d.entity_type = 'party.contact' AND d.deleted_at IS NULL AND d.expires_on IS NOT NULL
        AND d.expires_on <= date(?1, '+' ||
          COALESCE(json_extract(v.attributes_json, '$.warnDays'), ${DEFAULT_WARN_DAYS}) || ' days')
        AND NOT EXISTS (SELECT 1 FROM attachment_document n WHERE n.entity_type = d.entity_type
          AND n.entity_id = d.entity_id AND n.category = d.category AND n.category <> ''
          AND n.deleted_at IS NULL
          AND ((trim(n.number) <> '' AND n.expires_on IS NOT NULL)
            OR EXISTS (SELECT 1 FROM attachment_version f WHERE f.document_id = n.id AND f.deleted_at IS NULL))
          AND (n.expires_on IS NULL OR n.expires_on > d.expires_on))`,
    params: [today()],
  }),
  rowKey: "id",
  columns: [
    { key: "name", label: term("person"), kind: "text", sort: "name_sort" },
    { key: "phone", label: "Telefon", kind: "text" },
    { key: "kind", label: term("documentKind"), kind: "text" },
    { key: "number", label: "Belge no", kind: "code" },
    { key: "expires_on", label: "Bitiş", kind: "date", sort: true },
    { key: "days_left", label: "Kalan gün", kind: "integer" },
  ],
  fields: ["contact_id", "is_over"],
  filters: [{ key: "search", label: "Ara", type: "search", column: "name" }],
  sort: { key: "expires_on", direction: "asc" },
});

/** Every report of the engine: the screen, printout and Excel of each come from its definition. */
const allReports = (words: ReportWords): readonly ReportDefinition[] => [
  debtorsReport({
    id: "debtors",
    group: "party",
    dueBy: "terms",
    partyLabel: "Ödeyen",
    today: words.today,
  }),
  unitDebts(words),
  chargesAndPayments(),
  payments(),
  attendanceMoney(words),
  cashDayReport({
    id: "cash-day",
    group: "treasury",
    partyLabel: "Ödeyen",
  }),
  incomeAndExpense(words),
  budget(words),
  shares(words),
  funds(),
  activeMembers(words),
  joinedAndLeft(words),
  refunds(words),
  discounts(words),
  rightsLeft(words),
  frozen(words),
  attendance(words),
  groupFill(words),
  conversion(words),
  waitingList(words),
  lessonsGiven(words),
  entries(words),
  arrivals(words),
  evaluations(words),
  certificates(words),
  examResults(words),
  examTopics(words),
  matchBudget(words),
  resolutions(),
  faults(words),
  buildingHandover(words),
  equipmentHeld(words),
  documentExpiry(words),
  journal(words),
];

/**
 * What a report asks of the program beside the module it is grouped under: its rows are written on
 * screens only such a program has.
 */
const NEEDS: Readonly<Record<string, (face: ReportWords["face"]) => boolean>> =
  Object.freeze({
    "unit-debts": hasFlats,
    "expense-shares": hasFlats,
    funds: hasFlats,
    "rights-left": ({ hasRights }) => hasRights,
    frozen: ({ hasRights }) => hasRights,
    certificates: ({ certificateKinds }) => certificateKinds.length > 0,
    // The module keeps the visitors too; the entries are counted at the door.
    "gate-entries": ({ menu }) => menu.includes("gate"),
  });

/** The reports of a program: those whose rows its own screens write. */
const membershipReports = ({
  face,
  ...words
}: Omit<ReportWords, "face" | "term"> & {
  readonly face: ReportWords["face"] & Pick<ProgramFace, "term">;
}): readonly ReportDefinition[] =>
  allReports({ ...words, face, term: face.term }).filter(
    ({ group, id }) =>
      (group === undefined || face.isModuleOn(group)) &&
      (NEEDS[id]?.(face) ?? true)
  );

export type { ReportWords };
export { membershipReports, reportGroups };

import type { ReportDefinition } from "@handijitcom/report";

import { LEAD_SOURCES, LEAD_STAGES, QUEUE_STATUSES } from "../records/leads";
import { count, during, labelled, phoneOf } from "./common";
import type { ReportWords } from "./common";

/** How many of those who asked became members, and why the others did not. */
const conversion = ({ term }: ReportWords): ReportDefinition => ({
  id: "lead-conversion",
  group: "leads",
  title: `${term("lead")} dönüşümü ve kayıp nedenleri`,
  description:
    "Kaç kişi sordu, kaçı kaydoldu, kaçı neden vazgeçti; nereden duyduğuna göre.",
  keywords: "dönüşüm kayıp kaynak",
  source: `SELECT o.id AS id, f.opened_on AS date, (SELECT c.name FROM party_contact c WHERE c.id = f.party_id) AS name, ${labelled("o.source", LEAD_SOURCES)} AS source,
      ${labelled("f.stage", LEAD_STAGES)} AS stage,
      CASE WHEN f.state = 'cancelled' THEN COALESCE(l.label, 'Belirtilmedi') ELSE '' END AS reason,
      1 AS asked, f.state = 'done' AS enrolled, f.state = 'cancelled' AS lost
    FROM opportunity_opportunity o JOIN casefile_file f ON f.id = o.file_id
      LEFT JOIN opportunity_lost_reason l ON l.id = o.lost_reason_id
    WHERE o.deleted_at IS NULL`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Başvurduğu gün", kind: "date", sort: true },
    { key: "name", label: term("lead"), kind: "text" },
    { key: "source", label: "Nereden duydu", kind: "text" },
    { key: "stage", label: "Aşama", kind: "text" },
    { key: "reason", label: "Kayıp nedeni", kind: "text" },
    count("asked", "Başvuran"),
    count("enrolled", "Kaydolan"),
    count("lost", "Kayıp"),
  ],
  filters: [during("date", "Başvurduğu gün")],
  groupings: [
    { key: "source", label: "Nereden duyduğuna göre", columns: ["source"] },
    { key: "reason", label: "Kayıp nedenine göre", columns: ["reason"] },
  ],
  defaultGrouping: "source",
  sort: { key: "date", direction: "desc" },
});

/** Who waits for which place, in the order they are called. */
const waitingList = ({ term }: ReportWords): ReportDefinition => ({
  id: "waiting-list",
  group: "leads",
  title: "Bekleme listesi",
  description: `Dolu ${term("group").toLocaleLowerCase("tr")} için sırada olanlar.`,
  keywords: "sıra yer bekleyen",
  source: `SELECT q.id AS id, q.requested_on AS date, c.name AS name, c.name_sort AS name_sort,
      ${phoneOf("c")} AS phone, COALESCE(g.name, s.name, '') AS place,
      ${labelled("q.status", QUEUE_STATUSES)} AS status, q.priority AS priority
    FROM membership_queue_entry q JOIN party_contact c ON c.id = q.contact_id
      LEFT JOIN membership_group g ON g.id = q.group_id LEFT JOIN membership_service s ON s.id = q.service_id
    WHERE q.deleted_at IS NULL AND q.status IN ('waiting', 'offered', 'expired')`,
  rowKey: "id",
  columns: [
    { key: "place", label: "Beklediği", kind: "text" },
    { key: "name", label: term("person"), kind: "text", sort: "name_sort" },
    { key: "phone", label: "Telefon", kind: "text" },
    { key: "date", label: "İstediği gün", kind: "date", sort: true },
    { key: "priority", label: "Öncelik", kind: "integer", sort: true },
    { key: "status", label: "Durum", kind: "text" },
  ],
  sort: { key: "date", direction: "asc" },
});

export { conversion, waitingList };

import type { ReportDefinition } from "@handijitcom/report";

import { MEETING_BODIES } from "../records/board";
import { count, labelled } from "./common";

/** Every resolution with its votes, and which of them still wait to be done. */
const resolutions = (): ReportDefinition => ({
  id: "resolutions",
  group: "board",
  title: "Kararlar ve takibi",
  description: "Alınan kararlar, oyları ve yapılıp yapılmadığı.",
  keywords: "karar defteri toplantı genel kurul yönetim kurulu takip",
  source: `SELECT r.id AS id, substr(m.starts_at_local, 1, 10) AS date, ${labelled("r.body", MEETING_BODIES)} AS body,
      r.no AS no, r.text AS text, r.votes_for AS votes_for, r.votes_against AS votes_against,
      r.votes_abstain AS votes_abstain, r.follow_up_on AS follow_up_on,
      CASE WHEN r.cancelled_at IS NOT NULL THEN 'İptal' WHEN r.follow_up_status = 'open' THEN 'Takipte'
        WHEN r.follow_up_status = 'done' THEN 'Yapıldı' ELSE '' END AS state, 1 AS resolutions
    FROM membership_resolution r JOIN membership_meeting m ON m.id = r.meeting_id
    WHERE r.deleted_at IS NULL`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "body", label: "Kurul", kind: "text" },
    { key: "no", label: "No", kind: "text" },
    { key: "text", label: "Karar", kind: "text" },
    { key: "votes_for", label: "Kabul", kind: "integer" },
    { key: "votes_against", label: "Ret", kind: "integer" },
    { key: "votes_abstain", label: "Çekimser", kind: "integer" },
    { key: "follow_up_on", label: "Takip günü", kind: "date" },
    { key: "state", label: "Durum", kind: "text" },
    count("resolutions", "Sayı"),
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
  groupings: [{ key: "state", label: "Durum başına", columns: ["state"] }],
  sort: { key: "date", direction: "desc" },
});

export { resolutions };

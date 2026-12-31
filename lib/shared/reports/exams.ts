import type { ReportColumn, ReportDefinition } from "@handijitcom/report";

import { byName, count, during } from "./common";
import type { ReportWords } from "./common";

const net = (key: string, label: string): ReportColumn => ({
  key,
  label,
  kind: "scaled",
  scale: 2,
  sort: true,
});
/**
 * A result scored on its exam's sheet, as JSON (`registerExamOutputs`): nets are never stored, so
 * a corrected key is a corrected report.
 */
const SCORED = "membership_exam_score(e.sheet, r.booklet, r.answers, r.counts)";
const FROM = `examanalysis_result r JOIN examanalysis_exam e ON e.id = r.exam_id AND e.deleted_at IS NULL
      JOIN party_contact c ON c.id = r.subject_id AND r.subject_type = 'party.contact'`;
const byType = {
  key: "exam_type",
  label: "Sınav türü",
  type: "text",
  column: "exam_type",
} as const;

/** Every result with its net and what it changed since the exam of the type before it. */
const examResults = ({ term }: ReportWords): ReportDefinition => ({
  id: "exam-results",
  group: "exams",
  title: `${term("exam")} sonuçları`,
  description: "Kim hangi denemede kaç net yaptı, öncekine göre neti ne oldu.",
  keywords: "deneme net sonuç sınav tyt ayt lgs değişim düşen",
  source: `SELECT s.*, s.net - LAG(s.net) OVER (PARTITION BY s.contact, s.exam_type_key ORDER BY s.date, s.id) AS change
    FROM (SELECT r.id AS id, r.subject_id AS contact, e.held_on AS date, e.name AS exam, e.exam_type AS exam_type,
        e.exam_type_key AS exam_type_key, c.name AS name, c.name_sort AS name_sort, c.search AS search,
        COALESCE((SELECT g.name FROM membership_group g WHERE g.id = r.group_id), '') AS group_name,
        ${["correct", "wrong", "blank", "net"]
          .map(
            (part) => `json_extract(${SCORED}, '$.total.${part}') AS ${part}`
          )
          .join(", ")}
      FROM ${FROM} WHERE r.deleted_at IS NULL) s`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "exam", label: term("exam"), kind: "text" },
    { key: "exam_type", label: "Sınav türü", kind: "text" },
    { key: "name", label: term("person"), kind: "text", sort: "name_sort" },
    { key: "group_name", label: term("group"), kind: "text" },
    count("correct", "Doğru"),
    count("wrong", "Yanlış"),
    count("blank", "Boş"),
    net("net", "Net"),
    net("change", "Öncekine göre"),
  ],
  filters: [during(), byType, byName],
  sort: { key: "date", direction: "desc" },
});

/** The questions of each topic and how they were answered, exam by exam. */
const examTopics = ({ term }: ReportWords): ReportDefinition => ({
  id: "exam-topics",
  group: "exams",
  title: "Konu eksikleri",
  description: "Hangi konunun soruları kaç kez yanlış ya da boş bırakıldı.",
  keywords: "konu eksik yanlış boş kazanım deneme etüt",
  source: `SELECT r.id || (k.value ->> '$.topicId') AS id, e.held_on AS date, e.name AS exam, e.exam_type AS exam_type,
      c.search AS search, c.name AS name, c.name_sort AS name_sort, COALESCE(p.name, '') AS subject, t.name AS topic,
      k.value ->> '$.questions' AS questions, k.value ->> '$.correct' AS correct,
      k.value ->> '$.wrong' AS wrong, k.value ->> '$.blank' AS blank
    FROM ${FROM} JOIN json_each(${SCORED}, '$.topics') k
      JOIN examanalysis_topic t ON t.id = k.value ->> '$.topicId'
      LEFT JOIN examanalysis_topic p ON p.id = t.parent_id
    WHERE r.deleted_at IS NULL`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "exam", label: term("exam"), kind: "text" },
    { key: "name", label: term("person"), kind: "text", sort: "name_sort" },
    { key: "subject", label: "Ders", kind: "text" },
    { key: "topic", label: "Konu", kind: "text" },
    count("questions", "Soru"),
    count("correct", "Doğru"),
    count("wrong", "Yanlış"),
    count("blank", "Boş"),
  ],
  filters: [during(), byType, byName],
  groupings: [
    { key: "topic", label: "Konuya göre", columns: ["subject", "topic"] },
    {
      key: "person",
      label: `${term("person")} ve konuya göre`,
      columns: ["name", "subject", "topic"],
    },
  ],
  defaultGrouping: "topic",
  sort: { key: "wrong", direction: "desc" },
});

export { examResults, examTopics };

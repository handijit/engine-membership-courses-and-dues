import type { ReportDefinition } from "@handijitcom/report";

import { CERTIFICATE_KINDS } from "../assessment";
import { byName, count, during, labelled, lower } from "./common";
import type { ReportWords } from "./common";

/** The evaluations criterion by criterion; an average of each by group or by person. */
const evaluations = ({ term }: ReportWords): ReportDefinition => ({
  id: "evaluations",
  group: "assessment",
  title: `${term("reportCard.plural")} (toplu)`,
  description: `${term("person.plural")} hangi ölçütten kaç aldı, dönem dönem.`,
  keywords: "not puan karne gelişim değerlendirme ölçüt",
  source: `SELECT a.id AS id, v.evaluated_on AS date, c.name AS name, c.name_sort AS name_sort, c.search AS search,
      COALESCE(g.name, '') AS group_name, v.period_label AS period, t.name AS template,
      COALESCE((SELECT json_extract(k.value, '$.label') FROM json_each(r.criteria) k
        WHERE json_extract(k.value, '$.code') = a.field_code), a.field_code) AS criterion,
      a.value_int AS score, 1 AS scored
    FROM assessment_evaluation v JOIN party_contact c ON c.id = v.subject_id
      JOIN assessment_revision r ON r.id = v.revision_id JOIN assessment_template t ON t.id = v.template_id
      JOIN dynamicform_answer a ON a.response_id = v.response_id AND a.deleted_at IS NULL AND a.value_int IS NOT NULL
      LEFT JOIN membership_group g ON g.id = v.context_id
    WHERE v.deleted_at IS NULL`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "name", label: term("person"), kind: "text", sort: "name_sort" },
    { key: "group_name", label: term("group"), kind: "text" },
    { key: "period", label: term("period"), kind: "text" },
    { key: "template", label: term("reportTemplate"), kind: "text" },
    { key: "criterion", label: "Ölçüt", kind: "text" },
    { key: "score", label: "Puan", kind: "integer", sort: true },
  ],
  filters: [during(), byName],
  sort: { key: "date", direction: "desc" },
});

/** The certificates given, the cancelled ones among them with their reason. */
const certificates = ({ term }: ReportWords): ReportDefinition => ({
  id: "certificates",
  group: "assessment",
  title: `Verilen ${lower(term("certificate.plural"))}`,
  description: "Kime hangi belge verildi, numarası ve doğrulama kodu.",
  keywords: "sertifika katılım seviye belge doğrulama iptal",
  source: `SELECT f.id AS id, date(f.issued_at, '+3 hours') AS date, c.name AS name, c.name_sort AS name_sort,
      c.search AS search, ${labelled("f.kind", CERTIFICATE_KINDS)} AS kind, f.no AS no, f.verify_code AS code,
      CASE WHEN f.cancelled_at IS NULL THEN '' ELSE 'İptal: ' || f.cancel_reason END AS cancelled,
      f.cancelled_at IS NULL AS given
    FROM membership_certificate f JOIN party_contact c ON c.id = f.contact_id WHERE f.deleted_at IS NULL`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "name", label: term("person"), kind: "text", sort: "name_sort" },
    { key: "kind", label: "Belge", kind: "text" },
    { key: "no", label: "Belge no", kind: "code" },
    { key: "code", label: "Doğrulama kodu", kind: "code" },
    { key: "cancelled", label: "Durum", kind: "text" },
    count("given", "Geçerli"),
  ],
  filters: [during(), byName],
  sort: { key: "date", direction: "desc" },
});

export { certificates, evaluations };

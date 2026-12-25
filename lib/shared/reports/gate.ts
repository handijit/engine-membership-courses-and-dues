import type { ReportDefinition } from "@handijitcom/report";

import { WEEKDAYS } from "../records/common";
import { byName, count, during, labelled, lower } from "./common";
import type { ReportWords } from "./common";
import { lastDay, stoodOn } from "./past";

/** Who came in and when: the busy hours, and how often each one comes. */
const entries = ({ term, today }: ReportWords): ReportDefinition => ({
  id: "gate-entries",
  group: "gate",
  title: "Giriş sayıları ve yoğun saatler",
  description: `Kapıdan giren ${lower(term("person.plural"))}; saate, güne ve kişiye göre.`,
  keywords: "giriş turnike yoğunluk saat kart",
  source: (values) => ({
    sql: `SELECT p.id AS id, date(p.passed_at, '+3 hours') AS date, strftime('%H:00', p.passed_at, '+3 hours') AS hour,
      ${labelled("CASE strftime('%w', p.passed_at, '+3 hours') WHEN '0' THEN '7' ELSE strftime('%w', p.passed_at, '+3 hours') END", WEEKDAYS)} AS weekday,
      c.name AS name, c.name_sort AS name_sort, c.search AS search, 1 AS entries
    FROM entrycontrol_pass p JOIN party_contact c ON c.id = p.subject_id
      LEFT JOIN entrycontrol_pass w ON w.id = p.reversed_by
    WHERE p.direction = 'in' AND p.decision = 'allow' AND p.reverses_id IS NULL
      AND ${stoodOn("?1", "p.created_at", "w.created_at")}`,
    params: [lastDay(values, today())],
  }),
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "hour", label: "Saat", kind: "text", sort: "hour" },
    { key: "weekday", label: "Gün", kind: "text" },
    { key: "name", label: term("person"), kind: "text", sort: "name_sort" },
    count("entries", "Giriş"),
  ],
  filters: [during(), byName],
  groupings: [
    { key: "hour", label: "Saate göre", columns: ["hour"] },
    { key: "weekday", label: "Güne göre", columns: ["weekday"] },
    { key: "person", label: `${term("person")} başına`, columns: ["name"] },
  ],
  defaultGrouping: "hour",
  sort: { key: "entries", direction: "desc" },
});

export { entries };

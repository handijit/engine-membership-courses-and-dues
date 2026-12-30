import { scoreEntry } from "@handijitcom/domain-exam-analysis";
import type { ExamSheet, ResultId } from "@handijitcom/domain-exam-analysis";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  membershipError,
  OUTPUT_NAMES,
} from "@handijitcom/engine-membership-courses-and-dues";

import { fileName } from "./file-name";
import type { MembershipWorld } from "./world";

const CARD: TemplateDefinition = {
  key: "membership.exam-report",
  name: OUTPUT_NAMES["exam-report"] as string,
  kind: "list",
  paper: "A4",
  // A net is hundredths, as an amount is: "13,50".
  source: `{{> letterhead}}
<table class="hd-table">
<tbody>{{#each facts as fact}}<tr><th style="width: 32%">{{fact.label}}</th><td>{{fact.value}}</td></tr>{{/each}}</tbody>
</table>
<h2>Dersler</h2>
<table class="hd-table">
<thead><tr><th>Ders</th><th class="num">Soru</th><th class="num">Doğru</th><th class="num">Yanlış</th><th class="num">Boş</th><th class="num">Net</th>{{#if hasGroup}}<th class="num">{{groupWord}} ort.</th>{{/if}}<th class="num">Kurum ort.</th></tr></thead>
<tbody>
{{#each sections as row}}
<tr><td>{{row.label}}</td><td class="num">{{row.questions}}</td><td class="num">{{row.correct}}</td><td class="num">{{row.wrong}}</td><td class="num">{{row.blank}}</td><td class="num"><strong>{{row.net | amount}}</strong></td>{{#if hasGroup}}<td class="num">{{row.group | amount}}</td>{{/if}}<td class="num">{{row.all | amount}}</td></tr>
{{/each}}
<tr><td><strong>Toplam</strong></td><td class="num">{{total.questions}}</td><td class="num">{{total.correct}}</td><td class="num">{{total.wrong}}</td><td class="num">{{total.blank}}</td><td class="num"><strong>{{total.net | amount}}</strong></td>{{#if hasGroup}}<td></td>{{/if}}<td></td></tr>
</tbody>
</table>
{{#if hasTopics}}
<h2>Çalışılacak konular</h2>
<table class="hd-table">
<thead><tr><th>Konu</th><th class="num">Soru</th><th class="num">Yanlış</th><th class="num">Boş</th></tr></thead>
<tbody>{{#each topics as row}}<tr><td>{{row.topic}}</td><td class="num">{{row.questions}}</td><td class="num">{{row.wrong}}</td><td class="num">{{row.blank}}</td></tr>{{/each}}</tbody>
</table>
{{/if}}
{{#if hasHistory}}
<h2>Önceki denemeler</h2>
<table class="hd-table">
<thead><tr><th>Tarih</th><th>Deneme</th><th class="num">Net</th><th class="num">Sıra</th></tr></thead>
<tbody>{{#each history as row}}<tr><td>{{row.heldOn}}</td><td>{{row.name}}</td><td class="num">{{row.net | amount}}</td><td class="num">{{row.rank}}</td></tr>{{/each}}</tbody>
</table>
{{/if}}
{{> footer}}`,
};
/** The topics a page has room for. */
const TOPICS = 12;
const place = (rank: number | null, of: number | null): string =>
  rank === null ? "" : `${String(of)} kişide ${String(rank)}.`;

const netText = (net: number): string =>
  (net / 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
const dayText = (day: string): string => day.split("-").reverse().join(".");

/** What a result scores, for the reports: a net is worked out when it is read, never stored. */
const registerScoring = ({ db }: MembershipWorld): void => {
  let last = { text: "", sheet: null as unknown as ExamSheet };
  db.raw.function(
    "membership_exam_score",
    { deterministic: true },
    (sheet, booklet, answers, counts) => {
      // The results of an exam come one after another: its sheet is read once.
      if (last.text !== sheet)
        last = {
          text: sheet as string,
          sheet: JSON.parse(sheet as string) as ExamSheet,
        };
      return JSON.stringify(
        scoreEntry(last.sheet, {
          booklet: booklet as string | null,
          answers: answers as string | null,
          counts: JSON.parse((counts as string | null) ?? "null") as never,
          score: null,
        })
      );
    }
  );
};

/** Deneme karnesi: a student's result beside the averages, what to study and how it went before. */
const registerExamOutputs = (world: MembershipWorld): void => {
  const {
    data,
    outputs,
    program,
    services: { exams },
  } = world;
  registerScoring(world);
  outputs.register({
    // The record is the result.
    code: "exam-report",
    fileName: (_id, _params, { exam, student }) =>
      fileName("exam-report", student, exam),
    layouts: { A4: CARD },
    data: (id, company) => {
      const result = exams.results.get(id as ResultId);
      const card =
        result === null
          ? null
          : exams.analysis.reportCard({
              subject: result.subject,
              examId: result.examId,
            });
      if (card === null)
        throw membershipError(
          "NOT_FOUND",
          "Deneme sonucu bulunamadı; silinmiş olabilir."
        );
      const { exam, history, sections, student, topics } = card;
      const nameOf = (table: string, key: string | undefined): string =>
        (
          data.db
            .prepare(`SELECT name FROM ${table} WHERE id = ?`)
            .get(key ?? null) as { name: string } | undefined
        )?.name ?? "";
      const overall = student.target?.overall ?? null;
      const facts = [
        [program.term("person"), nameOf("party_contact", student.subject.id)],
        [program.term("group"), nameOf("membership_group", student.group?.id)],
        ["Sınav türü", exam.examType],
        ["Kurumda", place(student.ranks.institution, student.of.institution)],
        [
          `${program.term("group")} içinde`,
          place(student.ranks.group, student.of.group),
        ],
        [
          "Hedef",
          [
            student.target?.label,
            student.target?.scoreType,
            overall === null ? "" : `${netText(overall.target)} net`,
          ]
            .filter(Boolean)
            .join(" · "),
        ],
      ] as const;
      return {
        company,
        document: {
          title: OUTPUT_NAMES["exam-report"]?.toLocaleUpperCase("tr"),
          subtitle: `${exam.name} · ${dayText(exam.heldOn)}`,
        },
        exam: exam.name,
        student: nameOf("party_contact", student.subject.id),
        facts: facts.flatMap(([label, value]) =>
          value === "" ? [] : [{ label, value }]
        ),
        hasGroup: student.group !== null,
        groupWord: program.term("group"),
        sections: sections.map((section) => ({
          ...section,
          group: section.groupAverage ?? 0,
          all: section.institutionAverage,
        })),
        total: student.scored.total,
        hasTopics: topics.length > 0,
        topics: topics.slice(0, TOPICS).map(({ path, ...topic }) => ({
          ...topic,
          topic: path.join(": "),
        })),
        hasHistory: history.length > 1,
        history: history
          .slice(0, -1)
          .map(({ heldOn, name, of, ranks, totalNet }) => ({
            heldOn: dayText(heldOn),
            name,
            net: totalNet,
            rank: place(ranks.institution, of.institution),
          })),
      };
    },
  });
};

export { registerExamOutputs };

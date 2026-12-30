import type {
  AssessmentTemplateDetail,
  AssessmentTemplateId,
  Evaluation,
  EvaluationId,
  Rubric,
} from "@handijitcom/domain-assessment";
import { ASSESSMENT_TABLES } from "@handijitcom/domain-assessment/sqlite";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import type { RecordService } from "@handijitcom/engine-kit";
import { fieldOf, tableView } from "@handijitcom/engine-kit/sqlite";
import {
  EVALUATION_RESULTS,
  membershipError,
  OUTPUT_NAMES,
} from "@handijitcom/engine-membership-courses-and-dues";
import { foldTurkish } from "@handijitcom/tr";

import { codesOf } from "./codes";
import type { People } from "./people";
import { presenceOf } from "./presence";
import { GROUP_TYPE } from "./roster";
import { CONTACT_TYPE } from "./services";
import type { MembershipWorld } from "./world";

const PERIOD_TYPE = "membership.period";

type Result = NonNullable<Evaluation["result"]>;
type Choice = { readonly id: string; readonly name: string };
type SheetRow = {
  readonly contact: string;
  readonly name: string;
  /** Null: not evaluated in the period yet. */
  readonly version: number | null;
  readonly evaluation: string | null;
  /** The rubric they are scored on, by its place in `rubrics`. */
  readonly rubric: number;
  readonly scores: Readonly<Record<string, number>>;
  /** The result given by hand; null: it follows the scores. */
  readonly result: Result | null;
  readonly comment: string;
};
type Sheet = {
  readonly templates: readonly Choice[];
  readonly groups: readonly (Choice & { readonly hasLevel: boolean })[];
  readonly periods: readonly (Choice & { readonly isClosed: boolean })[];
  /** What is shown of them; null: there is none to show. */
  readonly template: string | null;
  readonly group: string | null;
  readonly period: string | null;
  readonly rubrics: readonly Rubric[];
  readonly people: readonly SheetRow[];
};
type Entry = {
  readonly contact: string;
  readonly version: number | null;
  readonly scores: Readonly<Record<string, number | null>>;
  readonly result?: Result | null | undefined;
  readonly comment?: string | undefined;
};
/** An evaluation as a list shows it. */
type Card = {
  readonly id: string;
  readonly contact: string;
  readonly name: string;
  readonly group: string | null;
  readonly period: string;
  readonly template: string;
  readonly percent: number | null;
  readonly level: string | null;
  readonly result: Result | null;
};

type Assessments = {
  readonly template: RecordService;
  /** The marks of a group in a period; what is not asked for is chosen. */
  readonly sheet: (asked: {
    readonly template?: string | undefined;
    readonly group?: string | undefined;
    readonly period?: string | undefined;
  }) => Sheet;
  /** The people of a group in a period, each with the last evaluation of theirs in it. */
  readonly standing: (
    group: string,
    period: string
  ) => readonly {
    readonly contact: string;
    readonly name: string;
    readonly evaluation: Evaluation | null;
  }[];
  readonly enter: (given: {
    readonly template: string;
    readonly group: string;
    readonly period: string;
    readonly rows: readonly Entry[];
  }) => void;
  readonly cards: (query: {
    readonly contact?: string | undefined;
    readonly search?: string | undefined;
    readonly limit: number;
    readonly offset: number;
  }) => { readonly rows: readonly Card[]; readonly total: number };
};

const CARD: TemplateDefinition = {
  key: "membership.report-card",
  name: OUTPUT_NAMES["report-card"] as string,
  kind: "list",
  paper: "A4",
  source: `{{> letterhead}}
<table class="hd-table">
<tbody>{{#each facts as fact}}<tr><th style="width: 32%">{{fact.label}}</th><td>{{fact.value}}</td></tr>{{/each}}</tbody>
</table>
{{#each sections as section}}
{{#if section.title}}<h2>{{section.title}}</h2>{{/if}}
<table class="hd-table">
<thead><tr><th>Ölçüt</th><th class="num">Puan</th>{{#if hasLevels}}<th>Karşılığı</th>{{/if}}{{#if previous}}<th class="num">{{previous}}</th>{{/if}}</tr></thead>
<tbody>
{{#each section.rows as row}}
<tr><td>{{row.label}}</td><td class="num">{{row.score}}</td>{{#if hasLevels}}<td>{{row.level}}</td>{{/if}}{{#if previous}}<td class="num">{{row.before}}</td>{{/if}}</tr>
{{/each}}
</tbody>
</table>
{{/each}}
{{#if comment}}<h2>Görüş</h2><p>{{comment}}</p>{{/if}}
<div class="hd-signs">
<div><div class="hd-sign__title">{{teacher}}</div><div class="hd-sign__caption">Ad, imza</div></div>
<div><div class="hd-sign__title">Veli</div><div class="hd-sign__caption">Ad, imza</div></div>
</div>
{{> footer}}`,
};

const resultText = (result: Result | null): string =>
  EVALUATION_RESULTS.find(({ value }) => value === result)?.label ?? "";
const percentText = (pct2: number): string =>
  `%${String(Math.round(pct2 / 100))}`;

/** `assessment`: the institution's own criteria, a group's marks and each one's card. */
const createAssessments = (
  {
    clock,
    data,
    hooks,
    outputs,
    program,
    services: { assessments },
  }: MembershipWorld,
  people: People
): Assessments => {
  const { evaluations, reports, templates } = assessments;
  const all = <Row>(sql: string, ...params: (string | number | null)[]) =>
    data.db.prepare(sql).all(...params) as Row[];
  /** A template on file: the record's channels and the lists ask for no other. */
  const need = (id: string): AssessmentTemplateDetail =>
    templates.get(id as AssessmentTemplateId) as AssessmentTemplateDetail;

  const view = tableView(data, {
    table: ASSESSMENT_TABLES.template,
    select: "t.name AS name, t.pass_pct2 AS pass_pct2",
    read: (row) => {
      const { criteria, scale } = need(row.id).rubric;
      return {
        criteria: criteria.map(({ label, section, weight }) => ({
          label,
          section: section || null,
          weight,
        })),
        levels: scale.levels.map(({ from, label }) => ({ from, label })),
        scale_min: scale.min,
        scale_max: scale.max,
        criterion_count: criteria.length,
        scale: `${String(scale.min)}–${String(scale.max)}`,
      };
    },
  });
  const template: RecordService = {
    list: view.list,
    get: view.get,
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const before = id === null ? null : need(id);
      const rows = value("criteria") as readonly {
        label: string;
        section: string | null;
        weight: number | null;
      }[];
      const codes = codesOf(before?.rubric.criteria ?? [], rows, "k");
      return templates.save({
        ...(before === null || version === null
          ? { id: null }
          : { id: before.id, version }),
        // Nobody types it: the package tells templates apart by it.
        code: before?.code ?? crypto.randomUUID(),
        name: value("name") as string,
        subjectType: CONTACT_TYPE,
        scale: {
          min: value("scale_min") as number,
          max: value("scale_max") as number,
          levels: value("levels") as readonly {
            from: number;
            label: string;
          }[],
        },
        criteria: rows.map(({ label, section, weight }, index) => ({
          code: codes[index] as string,
          label,
          section: section ?? "",
          weight: weight ?? 1,
        })),
        passPct2: value("pass_pct2") as number | null,
      }).id;
    },
    remove: ({ id, version }) => {
      templates.remove(id as AssessmentTemplateId, version);
    },
  };

  const periodOf = (id: string) => {
    const [period] = all<{
      name: string;
      starts_on: string;
      ends_on: string;
    }>(
      "SELECT name, starts_on, ends_on FROM membership_period WHERE id = ? AND deleted_at IS NULL",
      id
    );
    if (period === undefined)
      throw membershipError(
        "NOT_FOUND",
        `${program.term("period")} bulunamadı; silinmiş olabilir.`
      );
    return period;
  };
  /** One of them when it is there, else the first. */
  const chosen = <Item extends Choice>(
    items: readonly Item[],
    id: string | null | undefined
  ): Item | null => items.find((item) => item.id === id) ?? items[0] ?? null;

  const peopleOf = (
    group: string,
    periodId: string,
    evaluated: readonly Evaluation[]
  ): readonly { contact: string; name: string }[] => {
    const period = periodOf(periodId);
    // Today's people while it goes on, its last day's when it is over.
    const today = clock.today();
    const day =
      today > period.ends_on
        ? period.ends_on
        : today < period.starts_on
          ? period.starts_on
          : today;
    return all<{ contact: string; name: string }>(
      `SELECT c.id AS contact, c.name FROM party_contact c WHERE c.id IN (
         SELECT m.contact_id FROM membership_group_member m WHERE m.group_id = ?1 AND m.deleted_at IS NULL
           AND m.makeup = 0 AND m.starts_on <= ?2 AND (m.ends_on IS NULL OR m.ends_on >= ?2)
         UNION SELECT value FROM json_each(?3)) ORDER BY c.name_sort, c.id`,
      group,
      day,
      JSON.stringify(
        evaluated
          .filter(({ context }) => context?.id === group)
          .map(({ subject }) => subject.id)
      )
    );
  };

  const evaluated = (
    templateId: string,
    period: string
  ): readonly Evaluation[] =>
    evaluations.list({
      templateId: templateId as AssessmentTemplateId,
      period: { type: PERIOD_TYPE, id: period },
      limit: 5000,
    });

  const sheet: Assessments["sheet"] = (asked) => {
    const choices = {
      templates: templates.list().map(({ id, name }) => ({ id, name })),
      groups: all<{
        id: string;
        name: string;
        period: string | null;
        level: string | null;
      }>(
        `SELECT id, name, period_id AS period, level_id AS level FROM membership_group
         WHERE deleted_at IS NULL AND (status = 'open' OR id = ?) ORDER BY name_sort, id`,
        asked.group ?? null
      ),
      periods: all<{ id: string; name: string; isClosed: number }>(
        `SELECT id, name, closed_at IS NOT NULL AS isClosed FROM membership_period
         WHERE deleted_at IS NULL ORDER BY starts_on > ?, starts_on DESC, id`,
        clock.today()
      ),
    };
    const template = chosen(choices.templates, asked.template);
    const group = chosen(choices.groups, asked.group);
    const period = chosen(choices.periods, asked.period ?? group?.period);
    const shown = {
      templates: choices.templates,
      groups: choices.groups.map(({ id, level, name }) => ({
        id,
        name,
        hasLevel: level !== null,
      })),
      periods: choices.periods.map(({ id, isClosed, name }) => ({
        id,
        name,
        isClosed: isClosed === 1,
      })),
      template: template?.id ?? null,
      group: group?.id ?? null,
      period: period?.id ?? null,
    };
    if (template === null || group === null || period === null)
      return { ...shown, rubrics: [], people: [] };
    const done = evaluated(template.id, period.id);
    const latest = need(template.id);
    // One evaluated before the template moved stays on the rubric they were scored on.
    const revisions: string[] = [latest.revisionId];
    const rubrics: Rubric[] = [latest.rubric];
    const placeOf = (evaluation: Evaluation | undefined): number => {
      if (evaluation === undefined) return 0;
      const place = revisions.indexOf(evaluation.revisionId);
      if (place !== -1) return place;
      rubrics.push(
        (templates.revision(evaluation.revisionId) as { rubric: Rubric }).rubric
      );
      return revisions.push(evaluation.revisionId) - 1;
    };
    const rows = peopleOf(group.id, period.id, done).map(
      ({ contact, name }) => {
        const own = done.find(({ subject }) => subject.id === contact);
        return {
          contact,
          name,
          version: own?.version ?? null,
          evaluation: own?.id ?? null,
          rubric: placeOf(own),
          scores: own?.scores ?? {},
          result: own?.manualResult ?? null,
          comment: own?.comment ?? "",
        };
      }
    );
    return { ...shown, rubrics, people: rows };
  };

  const cards: Assessments["cards"] = ({
    contact = null,
    limit,
    offset,
    search = "",
  }) => {
    const where = `v.deleted_at IS NULL AND v.subject_type = '${CONTACT_TYPE}' AND (?1 IS NULL OR v.subject_id = ?1)
      AND (?2 = '' OR c.search LIKE '%' || ?2 || '%')`;
    const asked = [contact, foldTurkish(search)] as const;
    const from =
      "assessment_evaluation v JOIN party_contact c ON c.id = v.subject_id";
    const rows = all<{
      id: string;
      contact: string;
      name: string;
      group: string | null;
      period: string;
      template: string;
    }>(
      `SELECT v.id, c.id AS contact, c.name, v.period_label AS period, t.name AS template,
         (SELECT g.name FROM membership_group g WHERE g.id = v.context_id) AS "group"
       FROM ${from} JOIN assessment_template t ON t.id = v.template_id
       WHERE ${where} ORDER BY v.period_starts_on DESC, c.name_sort, v.id LIMIT ?3 OFFSET ?4`,
      ...asked,
      limit,
      offset
    );
    const [{ total }] = all<{ total: number }>(
      `SELECT COUNT(*) AS total FROM ${from} WHERE ${where}`,
      ...asked
    ) as [{ total: number }];
    return {
      total,
      rows: rows.map((row) => {
        const { level, percent, result } = evaluations.get(
          row.id as EvaluationId
        ) as Evaluation;
        return { ...row, level, percent, result };
      }),
    };
  };

  hooks.inUse.push((type, id) =>
    type === CONTACT_TYPE &&
    data.db
      .prepare(
        "SELECT 1 FROM assessment_evaluation WHERE subject_type = ?1 AND subject_id = ?2 AND deleted_at IS NULL"
      )
      .get(CONTACT_TYPE, id) !== undefined
      ? "Notu girilmiş kişi silinmez; durumunu “Ayrıldı” yapın."
      : null
  );
  outputs.register({
    // The record is the evaluation.
    code: "report-card",
    fileName: (_id, _params, { period, person }) => ({
      of: String(person),
      document: program.term("reportCard"),
      detail: String(period),
    }),
    layouts: { A4: CARD },
    title: (_id, _params, { person }) =>
      `${program.term("reportCard")} · ${String(person)}`,
    data: (id, company) => {
      const found = evaluations.get(id as EvaluationId);
      if (found === null)
        throw membershipError(
          "NOT_FOUND",
          "Değerlendirme bulunamadı; silinmiş olabilir."
        );
      const { context, period, subject, templateId } = found;
      const card = reports.reportCard({
        templateId,
        period,
        subject,
      }) as NonNullable<ReturnType<typeof reports.reportCard>>;
      const [group] = all<{ name: string; teacher: string | null }>(
        `SELECT g.name, s.name AS teacher FROM membership_group g
         LEFT JOIN employee_staff s ON s.id = g.instructor_id WHERE g.id = ?`,
        context?.id ?? null
      );
      const person = people.need(subject.id).name;
      const { came, lessons } = presenceOf(data, subject.id, {
        from: period.startsOn,
        to: periodOf(period.id).ends_on,
        group: context?.id ?? null,
      });
      const facts = [
        [program.term("person"), person],
        [program.term("group"), group?.name],
        [program.term("period"), period.label],
        [
          "Devam",
          lessons === 0
            ? ""
            : `${String(lessons)} ${program.lower("lesson.gen")} ${String(came)} tanesine geldi`,
        ],
        ["Ortalama", found.percent === null ? "" : percentText(found.percent)],
        [
          "Sonuç",
          [resultText(found.result), found.level].filter(Boolean).join(" · "),
        ],
      ] as const;
      const sections = [
        ...new Set(card.criteria.map(({ section }) => section)),
      ].map((title) => ({
        title,
        rows: card.criteria
          .filter(({ section }) => section === title)
          .map(({ label, level, previousScore, score }) => ({
            label,
            score: score ?? "–",
            level: level ?? "",
            before: previousScore ?? "–",
          })),
      }));
      return {
        company,
        person,
        period: period.label,
        document: {
          title: program.term("reportCard").toLocaleUpperCase("tr"),
          subtitle: card.template.name,
        },
        facts: facts.flatMap(([label, value]) =>
          value ? [{ label, value }] : []
        ),
        sections,
        hasLevels: card.rubric.scale.levels.length > 0,
        previous: card.previous?.period.label ?? null,
        comment: found.comment,
        teacher: group?.teacher ?? program.term("staff"),
      };
    },
  });

  return {
    template,
    sheet,
    cards,
    standing: (group, period) => {
      // Read by the group and by the person: a big school's period has more than one answer holds.
      const of = { period: { type: PERIOD_TYPE, id: period }, limit: 5000 };
      const here = evaluations.list({
        ...of,
        context: { type: GROUP_TYPE, id: group },
      });
      return peopleOf(group, period, here).map((person) => ({
        ...person,
        evaluation:
          evaluations
            .list({
              ...of,
              subject: { type: CONTACT_TYPE, id: person.contact },
            })
            .toSorted((a, b) =>
              b.evaluatedOn.localeCompare(a.evaluatedOn)
            )[0] ?? null,
      }));
    },
    enter: ({ group, period: periodId, rows, template: templateId }) => {
      const period = periodOf(periodId);
      const known = new Set(
        peopleOf(group, periodId, evaluated(templateId, periodId)).map(
          ({ contact }) => contact
        )
      );
      if (rows.some(({ contact }) => !known.has(contact)))
        throw membershipError(
          "INVALID",
          `Bu kişi bu ${program.lower("group.gen")} listesinde değil; sayfayı yenileyin.`
        );
      const today = clock.today();
      const first = new Map(
        evaluated(templateId, periodId).map(({ evaluatedOn, subject }) => [
          subject.id,
          evaluatedOn,
        ])
      );
      // What is put right later stays of the day it was first evaluated on.
      const dayOf = ({ contact }: { readonly contact: string }): string =>
        first.get(contact) ?? today;
      for (const evaluatedOn of new Set(rows.map(dayOf)))
        evaluations.saveMany({
          templateId: templateId as AssessmentTemplateId,
          period: {
            type: PERIOD_TYPE,
            id: periodId,
            startsOn: period.starts_on,
            label: period.name,
          },
          evaluatedOn,
          rows: rows
            .filter((row) => dayOf(row) === evaluatedOn)
            .map(({ comment, contact, result, scores, version }) => ({
              subject: { type: CONTACT_TYPE, id: contact },
              // One evaluated already stays the group's they were evaluated in.
              ...(version === null
                ? { context: { type: GROUP_TYPE, id: group } }
                : { version }),
              scores,
              ...(result === undefined ? {} : { result }),
              ...(comment === undefined ? {} : { comment }),
            })),
        });
    },
  };
};

export type { Assessments };
export { createAssessments, PERIOD_TYPE };

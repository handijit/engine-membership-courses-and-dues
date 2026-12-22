import type {
  Booklet,
  Exam,
  ExamId,
  ExamQuestion,
} from "@handijitcom/domain-exam-analysis";
import { EXAM_ANALYSIS_TABLES } from "@handijitcom/domain-exam-analysis/sqlite";
import { uniqueKey } from "@handijitcom/data";
import type { RecordService } from "@handijitcom/engine-kit";
import { fieldOf, tableView } from "@handijitcom/engine-kit/sqlite";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";

import { codesOf } from "./codes";
import type { MembershipWorld } from "./world";

/** A question of an exam as its page shows it. */
type Question = {
  /** Its place in the exam's own order, from 0. */
  readonly index: number;
  readonly section: string;
  /** Its number in its section, from 1. */
  readonly no: number;
  /** The right letter of the first booklet; null without a key. */
  readonly answer: string | null;
  readonly topic: string | null;
  readonly isCancelled: boolean;
};
type Questions = {
  readonly name: string;
  readonly version: number;
  readonly rows: readonly Question[];
  /** The topics written before, by section: offered while one is typed. */
  readonly topics: Readonly<Record<string, readonly string[]>>;
};
type QuestionChange = {
  readonly index: number;
  readonly topic?: string | null | undefined;
  readonly isCancelled?: boolean | undefined;
};

type ExamRecords = {
  readonly record: RecordService;
  readonly need: (id: string) => Exam;
  readonly questions: (id: string) => Questions;
  readonly ask: (
    id: string,
    version: number,
    changes: readonly QuestionChange[]
  ) => void;
};

/** "3, 1, 2": where each question of a booklet stands in the first one, from 1. */
const orderOf = (typed: string | null, field: string): number[] | null => {
  const words = (typed ?? "").split(/[\s,;]+/).filter(Boolean);
  if (words.length === 0) return null;
  const places = words.map(Number);
  if (places.some((place) => !Number.isInteger(place) || place < 1))
    throw membershipError(
      "INVALID",
      "Soru sırasını sayılarla yazın: 3, 1, 2 …",
      field
    );
  return places.map((place) => place - 1);
};
const NO_QUESTION: ExamQuestion = { topicId: null, cancelled: false };

/** The exams with their sections and keys, and what each question asks. */
const createExamRecords = ({
  clock,
  data,
  services: { exams },
}: MembershipWorld): ExamRecords => {
  const need = (id: string): Exam => {
    const exam = exams.exams.get(id as ExamId);
    if (exam === null)
      throw membershipError(
        "NOT_FOUND",
        "Deneme bulunamadı; silinmiş olabilir."
      );
    return exam;
  };
  /** An exam's question places by section, in the exam's order. */
  const slices = ({ sheet }: Exam) => {
    let from = 0;
    return sheet.sections.map((section) => {
      const start = from;
      from += section.questionCount;
      return {
        section,
        questions: sheet.questions.slice(start, from),
        start,
      };
    });
  };

  /** Of the terms that go on today; without one, of the last year. */
  const isCurrent = (): string => {
    const today = `'${clock.today()}'`;
    return `(t.held_on >= COALESCE((SELECT MIN(p.starts_on) FROM membership_period p
      WHERE p.deleted_at IS NULL AND p.starts_on <= ${today} AND p.ends_on >= ${today}), date(${today}, '-1 year')))`;
  };
  const view = tableView(data, {
    table: EXAM_ANALYSIS_TABLES.exam,
    select:
      () => `t.name AS name, t.exam_type AS exam_type, t.publisher AS publisher, t.held_on AS held_on,
      (SELECT COUNT(*) FROM examanalysis_result r WHERE r.exam_id = t.id AND r.deleted_at IS NULL) AS result_count,
      ${isCurrent()} AS is_current`,
    where: "t.kind = 'mock'",
    sorts: { held_on: "t.held_on" },
    filters: {
      current: (value) => ({
        sql: value === true ? isCurrent() : "",
        params: [],
      }),
    },
    booleans: ["is_current"],
    read: (row) => {
      const { questionCount, sheet } = need(row.id);
      return {
        question_count: questionCount,
        wrong_per_right: sheet.wrongPerRight,
        choice_count: sheet.choiceCount,
        sections: sheet.sections.map(({ label, questionCount: count }) => ({
          label,
          question_count: count,
        })),
        booklets: sheet.booklets.map(({ code, key, order }) => ({
          code,
          key,
          order: order?.map((place) => String(place + 1)).join(", ") ?? null,
        })),
      };
    },
  });

  const record: RecordService = {
    list: view.list,
    get: view.get,
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const before = id === null ? null : need(id);
      const examType = value("exam_type") as string;
      const isSameType =
        before !== null && uniqueKey(before.examType) === uniqueKey(examType);
      const rows = value("sections") as readonly {
        label: string;
        question_count: number;
      }[];
      const codes = codesOf(before?.sheet.sections ?? [], rows, "s");
      const old = before === null ? [] : slices(before);
      const sections = rows.map(
        ({ label, question_count: questionCount }, index) => {
          const kept = old.find(({ section }) => section.code === codes[index]);
          return {
            code: codes[index] as string,
            label,
            questionCount,
            topicId:
              isSameType && kept?.section.label === label
                ? kept.section.topicId
                : null,
            questions: Array.from(
              { length: questionCount },
              (_, at) => kept?.questions[at] ?? NO_QUESTION
            ).map((question) =>
              // A topic is of its exam type's tree.
              isSameType ? question : { ...question, topicId: null }
            ),
          };
        }
      );
      return exams.exams.save({
        ...(before === null || version === null
          ? { id: null }
          : { id: before.id, version }),
        name: value("name") as string,
        examType,
        publisher: (value("publisher") as string | null) ?? "",
        heldOn: value("held_on") as string,
        wrongPerRight: value("wrong_per_right") as number,
        choiceCount: value("choice_count") as number,
        sections: sections.map(({ code, label, questionCount, topicId }) => ({
          code,
          label,
          questionCount,
          topicId,
        })),
        questions: sections.flatMap(({ questions }) => questions),
        booklets: (
          value("booklets") as readonly {
            code: string;
            key: string;
            order: string | null;
          }[]
        ).map(({ code, key, order }, index) => ({
          code,
          key,
          order: orderOf(order, `booklets.${String(index)}.order`),
        })),
      }).id;
    },
    remove: ({ id, version }) => {
      exams.exams.remove(id as ExamId, version);
    },
  };

  const questions: ExamRecords["questions"] = (id) => {
    const exam = need(id);
    const tree = exams.topics.list({ examType: exam.examType });
    const nameOf = new Map(tree.map((topic) => [topic.id, topic.name]));
    const key = exam.sheet.booklets[0]?.key;
    return {
      name: exam.name,
      version: exam.version,
      rows: slices(exam).flatMap(({ questions: own, section, start }) =>
        own.map(({ cancelled, topicId }, at) => ({
          index: start + at,
          section: section.label,
          no: at + 1,
          answer: key?.[start + at] ?? null,
          topic: topicId === null ? null : (nameOf.get(topicId) as string),
          isCancelled: cancelled,
        }))
      ),
      topics: Object.fromEntries(
        exam.sheet.sections.map(({ label }) => {
          const subject = tree.find(
            ({ depth, name }) =>
              depth === 1 && uniqueKey(name) === uniqueKey(label)
          );
          return [
            label,
            subject === undefined
              ? []
              : tree
                  .filter(({ parentId }) => parentId === subject.id)
                  .map(({ name }) => name),
          ];
        })
      ),
    };
  };

  /** The node of a name under a parent, opened when it is new. */
  const topicOf = (
    examType: string,
    name: string,
    parentId: Exam["sheet"]["questions"][number]["topicId"]
  ) =>
    (
      exams.topics
        .list({ examType })
        .find(
          (topic) =>
            topic.parentId === parentId &&
            uniqueKey(topic.name) === uniqueKey(name)
        ) ?? exams.topics.save({ id: null, examType, parentId, name })
    ).id;

  return {
    record,
    need,
    questions,
    ask: (id, version, changes) => {
      const exam = need(id);
      const { sheet } = exam;
      const asked = [...sheet.questions];
      const sections = [...sheet.sections];
      const places = slices(exam);
      for (const { index, isCancelled, topic } of changes) {
        const at = places.findIndex(
          ({ questions: own, start }) =>
            index >= start && index < start + own.length
        );
        const section = sections[at];
        if (section === undefined)
          throw membershipError(
            "INVALID",
            "Bu soru denemede yok; sayfayı yenileyin."
          );
        const before = asked[index] as ExamQuestion;
        let topicId = topic === undefined ? before.topicId : null;
        if (topic !== undefined && topic !== null) {
          const subject =
            section.topicId ?? topicOf(exam.examType, section.label, null);
          sections[at] = { ...section, topicId: subject };
          topicId = topicOf(exam.examType, topic, subject);
        }
        asked[index] = {
          topicId,
          cancelled: isCancelled ?? before.cancelled,
        };
      }
      exams.exams.save({
        id: exam.id,
        version,
        name: exam.name,
        examType: exam.examType,
        publisher: exam.publisher,
        heldOn: exam.heldOn,
        choiceCount: sheet.choiceCount,
        wrongPerRight: sheet.wrongPerRight,
        cancelledRule: sheet.cancelledRule,
        sections,
        questions: asked,
        booklets: sheet.booklets as Booklet[],
      });
    },
  };
};

export type { ExamRecords, QuestionChange, Questions };
export { createExamRecords };

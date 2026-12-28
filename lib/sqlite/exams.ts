import {
  bookletsWithoutOrder,
  examImportFields,
  examRowsOf,
  IMPORT_FIELD,
} from "@handijitcom/domain-exam-analysis";
import type {
  Exam,
  ImportAssignment,
  ImportRowPreview,
  QuickTestId,
  QuickTestInput,
  RecordRef,
  ResultId,
  RosterEntry,
  SectionCount,
  StudentAnalysis,
} from "@handijitcom/domain-exam-analysis";
import type { ColumnMapping, FieldIssue } from "@handijitcom/data";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";

import { createExamRecords } from "./exam-record";
import type { ExamRecords } from "./exam-record";
import type { Groups } from "./groups";
import { reachedAt } from "./people";
import type { People, Reached } from "./people";
import { GROUP_TYPE } from "./roster";
import { CONTACT_TYPE } from "./services";
import { createSheetFiles } from "./sheet-file";
import type { Cells } from "./sheet-file";
import type { MembershipWorld } from "./world";

/** What the user said of a row the file left open: whose it is, or its booklet. */
type RowDecision = {
  readonly index: number;
  readonly contact?: string | undefined;
  readonly booklet?: string | undefined;
};
type ExamFile = {
  readonly exam: string;
  readonly rows: Cells;
  /** Left out: the columns used last for the publisher, else what the headers say. */
  readonly mapping?: ColumnMapping | undefined;
  readonly decisions?: readonly RowDecision[] | undefined;
};
/** A row that will not be written as it stands. */
type OpenRow = {
  readonly index: number;
  /** Its line in the file. */
  readonly line: number;
  readonly status: "unmatched" | "ambiguous" | "duplicate" | "invalid";
  readonly no: string;
  readonly name: string;
  readonly why: string;
  /** Those with the row's number, when there are more than one. */
  readonly candidates: readonly {
    readonly id: string;
    readonly name: string;
  }[];
  readonly isBookletMissing: boolean;
};
type ExamRead = {
  readonly headers: readonly string[];
  readonly fields: readonly {
    readonly key: string;
    readonly label: string;
    readonly isRequired: boolean;
  }[];
  readonly mapping: ColumnMapping;
  readonly isRemembered: boolean;
  /** Rows that will be written. */
  readonly count: number;
  readonly absent: number;
  /** Rows that change a result already written. */
  readonly replaced: number;
  /** Rows with fewer marks than the exam has questions. */
  readonly short: number;
  readonly open: readonly OpenRow[];
  readonly booklets: readonly string[];
};
/** A result as the lists show it: nets are hundredths, 1 is the best rank. */
type Student = {
  readonly id: string;
  readonly contact: string;
  readonly name: string;
  readonly group: string | null;
  readonly correct: number;
  readonly wrong: number;
  readonly blank: number;
  readonly net: number;
  /** By section, in the exam's order. */
  readonly nets: readonly number[];
  readonly score: number | null;
  readonly rank: number | null;
  readonly groupRank: number | null;
  readonly groupSize: number | null;
  /** Against the exam of the type before it; null at the first. */
  readonly change: number | null;
  readonly before: number | null;
};
type Topic = {
  readonly id: string;
  readonly topic: string;
  readonly questions: number;
  /** The share answered wrong or left blank (`Pct2`). */
  readonly missRate: number;
};
type Analysis = {
  readonly sections: readonly {
    readonly code: string;
    readonly label: string;
    readonly questionCount: number;
  }[];
  /** The booklets whose topics are read at the first one's places. */
  readonly withoutOrder: readonly string[];
  readonly rows: readonly Student[];
  readonly average: number;
  readonly topics: readonly (Topic & {
    readonly wrong: number;
    readonly blank: number;
  })[];
};
type Suggested = {
  readonly rate: number;
  readonly groups: readonly {
    readonly id: string;
    readonly topic: string;
    readonly people: readonly {
      readonly contact: string;
      readonly name: string;
      readonly missRate: number;
    }[];
  }[];
};
type Guidance = {
  /** The fall that is looked for. */
  readonly least: number;
  readonly rows: readonly (Student & Reached)[];
};
type PersonExams = {
  readonly exams: readonly {
    readonly id: string;
    readonly exam: string;
    readonly name: string;
    readonly type: string;
    readonly heldOn: string;
    readonly net: number;
    readonly rank: number | null;
    readonly of: number | null;
    /** The net of the exam of the type before it. */
    readonly before: number | null;
    /** Against their goal. */
    readonly gap: number | null;
  }[];
  readonly quickTests: readonly {
    readonly id: string;
    readonly version: number;
    readonly takenOn: string;
    readonly section: string;
    readonly topic: string;
    readonly questions: number;
    readonly correct: number;
    readonly wrong: number;
    readonly wrongPerRight: number;
    readonly net: number;
    readonly rate: number;
  }[];
  readonly targets: readonly {
    readonly id: string;
    readonly examType: string;
    readonly label: string;
    readonly scoreType: string;
    readonly net: number | null;
  }[];
  /** What they missed most over their last three exams. */
  readonly topics: readonly Topic[];
};

type Exams = ExamRecords & {
  /** What a file would write, and the rows left open. */
  readonly read: (file: ExamFile) => ExamRead;
  /** Writes a file's results; the rows still open are left out. */
  readonly take: (file: ExamFile) => {
    readonly written: number;
    readonly left: number;
  };
  readonly analysis: (exam: string) => Analysis;
  /** The study groups a topic's gaps ask for. */
  readonly suggest: (exam: string) => Suggested;
  readonly study: (given: {
    readonly exam: string;
    readonly groups: readonly {
      readonly topic: string;
      readonly contacts: readonly string[];
    }[];
  }) => { readonly groups: readonly string[] };
  /** Those whose net fell since the exam before. */
  readonly guidance: (exam: string) => Guidance;
  readonly enter: (given: {
    readonly exam: string;
    readonly contact: string;
    readonly counts: Readonly<Record<string, SectionCount>>;
  }) => void;
  readonly removeResult: (id: string) => void;
  readonly person: (contact: string) => PersonExams;
  readonly saveQuickTest: (
    given: Omit<QuickTestInput, "id" | "subject"> & {
      /** The test that is put right; a new one is written without it. */
      readonly id?: string | undefined;
      readonly contact: string;
    }
  ) => void;
  readonly removeQuickTest: (id: string, version: number) => void;
  readonly saveTarget: (given: {
    readonly contact: string;
    readonly examType: string;
    readonly label: string;
    readonly scoreType: string;
    readonly net: number | null;
  }) => void;
};

const contactRef = (id: string): RecordRef => ({ type: CONTACT_TYPE, id });

/** Whether the columns say enough to read a row: whose it is, and answers or counts. */
const isMapped = (mapping: ColumnMapping): boolean =>
  typeof mapping[IMPORT_FIELD.studentNo] === "number" &&
  Object.entries(mapping).some(
    ([field, column]) =>
      typeof column === "number" && /^(answers|correct)(\.|$)/.test(field)
  );

/** `exams`: the mock exams, their results from a publisher's file and what they say to do. */
const createExams = (
  world: MembershipWorld,
  { groups, people }: { readonly groups: Groups; readonly people: People }
): Exams => {
  const {
    clock,
    data,
    hooks,
    services: { exams, party },
    settings,
  } = world;
  const records = createExamRecords(world);
  const { need } = records;
  const files = createSheetFiles(data, { kind: "exam-results", isMapped });
  const all = <Row>(sql: string, ...params: (string | null)[]) =>
    data.db.prepare(sql).all(...params) as Row[];

  /** Everyone a row may be of, with the class they were in on the exam's day. */
  const roster = (day: string): RosterEntry[] =>
    all<{ id: string; no: string; name: string; group: string | null }>(
      `SELECT c.id, c.person_no AS no, c.name,
         (SELECT m.group_id FROM membership_group_member m JOIN membership_group g ON g.id = m.group_id
          WHERE m.contact_id = c.id AND m.deleted_at IS NULL AND m.makeup = 0 AND g.kind <> 'study'
            AND m.starts_on <= ?1 AND (m.ends_on IS NULL OR m.ends_on >= ?1)
          ORDER BY m.starts_on, m.id LIMIT 1) AS "group"
       FROM party_contact c WHERE c.deleted_at IS NULL`,
      day
    ).map(({ id, name, no, group }) => ({
      // One without a number is found only by hand.
      studentNo: no,
      subject: contactRef(id),
      name,
      group: group === null ? null : { type: GROUP_TYPE, id: group },
    }));
  const groupNames = (): ReadonlyMap<string, string> =>
    new Map(
      all<{ id: string; name: string }>(
        "SELECT id, name FROM membership_group"
      ).map(({ id, name }) => [id, name])
    );
  const contactNames = (): ReadonlyMap<string, string> =>
    new Map(
      all<{ id: string; name: string }>(
        "SELECT id, name FROM party_contact"
      ).map(({ id, name }) => [id, name])
    );
  const senderOf = ({ examType, publisher }: Exam): string =>
    `${publisher || "Yayınsız"} · ${examType}`;

  const parse = ({
    decisions = [],
    exam: id,
    mapping: given,
    rows,
  }: ExamFile) => {
    const exam = need(id);
    const fields = examImportFields(exam.sheet);
    const columns = files.columns(senderOf(exam), rows, fields, given);
    const assignments: ImportAssignment[] = decisions.map(
      ({ booklet, contact, index }) => ({
        index,
        ...(contact === undefined ? {} : { subject: contactRef(contact) }),
        ...(booklet === undefined ? {} : { booklet }),
      })
    );
    const input = {
      examId: exam.id,
      rows: isMapped(columns.mapping)
        ? examRowsOf(rows, columns.header, columns.mapping)
        : [],
      roster: roster(exam.heldOn),
      assignments,
    };
    return {
      exam,
      fields,
      columns,
      input,
      preview: exams.results.importPreview(input),
    };
  };
  const whyOpen = ({ issues, status }: ImportRowPreview): string =>
    status === "unmatched"
      ? "Bu numarada kimse yok"
      : status === "ambiguous"
        ? "Bu numara birden çok kişide"
        : status === "duplicate"
          ? "Aynı kişinin ikinci satırı"
          : (issues[0] as FieldIssue).message;
  const isOpen = ({ status }: ImportRowPreview): boolean =>
    ["unmatched", "ambiguous", "duplicate", "invalid"].includes(status);

  /** A student of an analysis as the lists show them. */
  const studentRow =
    (
      names: ReadonlyMap<string, string>,
      classes: ReadonlyMap<string, string>
    ) =>
    ({
      group,
      of,
      previous,
      ranks,
      resultId,
      scored,
      score,
      subject,
    }: StudentAnalysis) => ({
      id: resultId as string,
      contact: subject.id,
      name: names.get(subject.id) as string,
      group: group === null ? null : (classes.get(group.id) as string),
      correct: scored.total.correct,
      wrong: scored.total.wrong,
      blank: scored.total.blank,
      net: scored.total.net,
      nets: scored.sections.map(({ net }) => net),
      score,
      rank: ranks.institution,
      groupRank: ranks.group,
      groupSize: of.group,
      /** Against the exam of the type before it; null at the first. */
      change: previous?.delta ?? null,
      before: previous?.totalNet ?? null,
    });
  const students = (id: string) => {
    const exam = need(id);
    const found = exams.analysis.exam({ examId: exam.id });
    return {
      exam,
      found,
      rows: found.students.map(studentRow(contactNames(), groupNames())),
    };
  };
  const pathOf = (path: readonly string[]): string => path.join(": ");
  const weak = (exam: Exam, minMissRate?: number) =>
    exams.analysis.weakTopics({
      examId: exam.id,
      ...(minMissRate === undefined ? {} : { minMissRate }),
    });
  const studyRate = (): number =>
    (settings.read("exams.study_miss_pct") as number) * 100;

  hooks.inUse.push((type, id) =>
    type === CONTACT_TYPE &&
    exams.results.list({ subject: contactRef(id), limit: 1 }).length > 0
      ? "Deneme sonucu olan kişi silinmez; durumunu “Ayrıldı” yapın."
      : null
  );

  return {
    ...records,
    read: (file) => {
      const { columns, exam, fields, preview } = parse(file);
      const names = contactNames();
      return {
        headers: columns.headers,
        fields: fields.map(({ key, label, required }) => ({
          key,
          label,
          isRequired: required,
        })),
        mapping: columns.mapping,
        isRemembered: columns.isRemembered,
        count: preview.matched,
        absent: preview.absent,
        replaced: preview.replaces.length,
        short: preview.rows.filter(({ missingMarks }) => missingMarks > 0)
          .length,
        open: preview.rows.filter(isOpen).map((row) => ({
          index: row.index,
          line: columns.header + 2 + row.index,
          status: row.status as OpenRow["status"],
          no: row.studentNo,
          name: row.studentName,
          why: whyOpen(row),
          candidates: row.candidates.map(({ subject }) => ({
            id: subject.id,
            name: names.get(subject.id) as string,
          })),
          isBookletMissing: row.issues.some(({ field }) =>
            field.endsWith(".booklet")
          ),
        })),
        booklets: exam.sheet.booklets.map(({ code }) => code),
      };
    },
    take: (file) => {
      const { columns, exam, input, preview } = parse(file);
      if (preview.matched === 0)
        throw membershipError(
          "INVALID",
          "Dosyada yazılacak sonuç yok; sütunları eşleştirin.",
          "mapping"
        );
      // What is still open was shown and is left out.
      const open = preview.rows.filter(isOpen);
      const decided = new Map(
        input.assignments.map((each) => [each.index, each])
      );
      for (const { index } of open) decided.set(index, { index, skip: true });
      const { results } = exams.results.importCommit({
        ...input,
        assignments: [...decided.values()],
      });
      files.remember(senderOf(exam), columns);
      // One found by hand without a number of their own keeps the file's: the next file knows them.
      for (const { status, studentNo, subject } of preview.rows) {
        if (status !== "assigned" || studentNo === "" || subject === null)
          continue;
        const [card] = all<{ version: number }>(
          "SELECT version FROM party_contact WHERE id = ? AND person_no = ''",
          subject.id
        );
        if (
          card === undefined ||
          input.roster.some((each) => each.studentNo === studentNo)
        )
          continue;
        const person = people.need(subject.id);
        party.contacts.save({
          id: person.id,
          version: card.version,
          kind: person.kind as never,
          personNo: studentNo,
        });
      }
      return { written: results.length, left: open.length };
    },
    analysis: (id) => {
      const { exam, found, rows } = students(id);
      return {
        sections: exam.sheet.sections.map(({ code, label, questionCount }) => ({
          code,
          label,
          questionCount,
        })),
        withoutOrder: bookletsWithoutOrder(exam.sheet),
        rows,
        average: found.institution.totalNet,
        topics: weak(exam).map(
          ({ blank, missRate, path, questions, topicId, wrong }) => ({
            id: topicId as string,
            topic: pathOf(path),
            questions,
            wrong,
            blank,
            missRate,
          })
        ),
      };
    },
    suggest: (id) => {
      const names = contactNames();
      return {
        rate: studyRate(),
        groups: weak(need(id), studyRate())
          .filter(({ students: found }) => found.length > 0)
          .map(({ path, students: found, topicId }) => ({
            id: topicId as string,
            topic: pathOf(path),
            people: found.map(({ missRate, subject }) => ({
              contact: subject.id,
              name: names.get(subject.id) as string,
              missRate,
            })),
          })),
      };
    },
    study: ({ exam: id, groups: wanted }) => {
      need(id);
      const today = clock.today();
      const [period] = all<{ id: string }>(
        `SELECT id FROM membership_period WHERE deleted_at IS NULL AND closed_at IS NULL
           AND starts_on <= ?1 AND ends_on >= ?1 ORDER BY starts_on DESC LIMIT 1`,
        today
      );
      return {
        groups: wanted.map(({ contacts, topic }) => {
          const group = groups.record.save(
            {
              id: null,
              version: null,
              values: {
                name: `${topic} etüdü`.slice(-80),
                kind: "study",
                status: "open",
                period: period?.id ?? null,
              },
            } as never,
            null
          ) as string;
          for (const contact of contacts)
            groups.move({
              contact,
              from: null,
              to: group,
              on: today,
              reason: "",
              isSure: true,
            });
          return group;
        }),
      };
    },
    guidance: (id) => {
      const least = (settings.read("exams.drop_net") as number) * 100;
      return {
        least,
        rows: students(id)
          .rows.filter(({ change }) => change !== null && change <= -least)
          .sort((a, b) => (a.change as number) - (b.change as number))
          .map((row) => ({
            ...row,
            ...reachedAt(people.recipient(row.contact)),
          })),
      };
    },
    enter: ({ contact, counts, exam: id }) => {
      const exam = need(id);
      const person = people.need(contact);
      const [known] = exams.results.list({
        examId: exam.id,
        subject: contactRef(contact),
      });
      const own = roster(exam.heldOn).find(
        ({ subject }) => subject.id === contact
      ) as RosterEntry;
      exams.results.save({
        examId: exam.id,
        subject: contactRef(contact),
        ...(known === undefined
          ? { group: own.group ?? null }
          : { version: known.version }),
        studentName: person.name,
        answers: null,
        counts,
      });
    },
    removeResult: (id) => {
      const result = exams.results.get(id as ResultId);
      if (result === null)
        throw membershipError(
          "NOT_FOUND",
          "Deneme sonucu bulunamadı; silinmiş olabilir."
        );
      exams.results.remove(result.id, result.version);
    },
    person: (contact) => {
      people.need(contact);
      const subject = contactRef(contact);
      const history = exams.analysis.history({ subject, limit: 5000 });
      return {
        exams: history.map((entry, at) => ({
          id: exams.results.list({ examId: entry.examId, subject })[0]
            ?.id as string,
          exam: entry.examId as string,
          name: entry.name,
          type: entry.examType,
          heldOn: entry.heldOn,
          net: entry.totalNet,
          rank: entry.ranks.institution,
          of: entry.of.institution,
          /** The net of the exam of the type before it. */
          before:
            history
              .slice(at + 1)
              .find(({ examType }) => examType === entry.examType)?.totalNet ??
            null,
          gap: entry.target?.overall?.gap ?? null,
        })),
        quickTests: exams.quickTests
          .list({ subject, limit: 5000 })
          .map(
            ({
              id,
              rate,
              section,
              takenOn,
              tally,
              topic,
              version,
              ...test
            }) => ({
              wrongPerRight: test.wrongPerRight,
              id: id as string,
              version,
              takenOn,
              section,
              topic,
              questions: tally.questions,
              correct: tally.correct,
              wrong: tally.wrong,
              net: tally.net,
              rate,
            })
          )
          .reverse(),
        targets: exams.targets
          .list(subject)
          .map(({ examType, id, label, overallNet, scoreType }) => ({
            id: id as string,
            examType,
            label,
            scoreType,
            net: overallNet,
          })),
        topics: exams.analysis
          .weakTopics({ subjects: [subject] })
          .slice(0, 10)
          .map(({ missRate, path, questions, topicId }) => ({
            id: topicId as string,
            topic: pathOf(path),
            questions,
            missRate,
          })),
      };
    },
    saveQuickTest: ({ contact, id, ...given }) => {
      people.need(contact);
      const known =
        id === undefined ? null : exams.quickTests.get(id as QuickTestId);
      exams.quickTests.save({
        // What the table does not show stays as it was written.
        ...(known === null
          ? {}
          : {
              topicId: known.topic === given.topic ? known.topicId : null,
              note: known.note,
            }),
        ...given,
        id: (id ?? null) as QuickTestId | null,
        subject: contactRef(contact),
      });
    },
    removeQuickTest: (id, version) => {
      exams.quickTests.remove(id as QuickTestId, version);
    },
    saveTarget: ({ contact, examType, label, net, scoreType }) => {
      people.need(contact);
      const subject = contactRef(contact);
      const known = exams.targets.get(subject, examType);
      exams.targets.save({
        subject,
        examType,
        ...(known === null ? {} : { version: known.version }),
        label,
        scoreType,
        overallNet: net,
      });
    },
  };
};

export type { Exams };
export { contactRef, createExams };

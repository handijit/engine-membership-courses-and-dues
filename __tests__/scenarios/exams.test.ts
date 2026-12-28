import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Read = {
  readonly headers: readonly string[];
  readonly fields: readonly { key: string; isRequired: boolean }[];
  readonly mapping: Readonly<Record<string, number | null>>;
  readonly isRemembered: boolean;
  readonly count: number;
  readonly absent: number;
  readonly replaced: number;
  readonly short: number;
  readonly open: readonly {
    index: number;
    line: number;
    status: string;
    no: string;
    why: string;
    candidates: readonly { name: string }[];
    isBookletMissing: boolean;
  }[];
  readonly booklets: readonly string[];
};
type Student = {
  readonly id: string;
  readonly contact: string;
  readonly name: string;
  readonly group: string | null;
  readonly net: number;
  readonly nets: readonly number[];
  readonly rank: number;
  readonly groupRank: number | null;
  readonly change: number | null;
};
type Analysis = {
  readonly sections: readonly { code: string; label: string }[];
  readonly withoutOrder: readonly string[];
  readonly rows: readonly Student[];
  readonly average: number;
  readonly topics: readonly { topic: string; missRate: number }[];
};
type Suggested = {
  readonly rate: number;
  readonly groups: readonly {
    topic: string;
    people: readonly { contact: string; name: string }[];
  }[];
};
type Questions = {
  readonly version: number;
  readonly rows: readonly {
    index: number;
    section: string;
    no: number;
    answer: string | null;
    topic: string | null;
    isCancelled: boolean;
  }[];
  readonly topics: Readonly<Record<string, readonly string[]>>;
};

const NOWHERE = "0198f0a0-0000-7000-8000-000000000000";
const SECTIONS = [
  { label: "Türkçe", question_count: 4 },
  { label: "Matematik", question_count: 4 },
];
const KEY = "ABCDEABC";
const exam = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("exams.exam", {
    name: "TYT Deneme 1",
    exam_type: "TYT",
    publisher: "Deniz Yayınları",
    held_on: "2026-12-05",
    sections: SECTIONS,
    booklets: [{ code: "A", key: KEY, order: null }],
    ...values,
  });
const analysis = (club: Club, { id }: { readonly id: string }): Analysis =>
  club.call("exams.analysis", { exam: id });
const HEAD = ["Öğrenci No", "Adı Soyadı", "Kitapçık", "Cevaplar"];

/** Two classes of thirty, numbered from 101. */
const course = (club: Club) => {
  const period = club.add("program.period", {
    name: "Güz",
    starts_on: "2026-10-01",
    ends_on: "2027-01-31",
  });
  const groups = ["12-A", "12-B"].map((name) =>
    club.add("program.group", { name, period: period.id })
  );
  const people = Array.from({ length: 60 }, (_, at) => {
    const person = club.person(`Öğrenci ${String(at + 1).padStart(2, "0")}`, {
      person_no: String(101 + at),
    });
    club.call("program.member.move", {
      contact: person.id,
      to: groups[at % 2]?.id,
      on: "2026-10-01",
    });
    return person;
  });
  return { period, groups, people };
};

describe("S06: a mock exam from the publisher's file", () => {
  it("scores sixty, asks for one, finds the gaps and those who fell, and knows the next file", () => {
    const club = openClub();
    const { people } = course(club);
    const first = exam(club);
    expect(first).toMatchObject({ question_count: 8, result_count: 0 });
    // What the questions ask: the first two of mathematics are functions.
    const { rows: asked, version } = club.call<Questions>("exams.questions", {
      exam: first.id,
    });
    expect(asked[4]).toEqual({
      index: 4,
      section: "Matematik",
      no: 1,
      answer: "E",
      topic: null,
      isCancelled: false,
    });
    club.call("exams.questions.save", {
      exam: first.id,
      version,
      changes: [
        { index: 4, topic: "Fonksiyonlar" },
        { index: 5, topic: "fonksiyonlar" },
        { index: 6, topic: "Olasılık" },
      ],
    });

    // The first ten leave mathematics blank, the others know everything.
    const rows = [
      ["Deniz Yayınları TYT", null, null, null],
      HEAD,
      ...people.map((person, at) => [
        `000${String(101 + at)}`,
        String(person["name"]),
        "A",
        at < 10 ? "ABCD    " : KEY,
      ]),
      ["999", "Yabancı Biri", "A", KEY],
    ];
    const read = club.call<Read>("exams.read", { exam: first.id, rows });
    expect(read).toMatchObject({
      headers: HEAD,
      isRemembered: false,
      count: 60,
      absent: 0,
      replaced: 0,
      booklets: ["A"],
    });
    expect(read.open).toEqual([
      {
        index: 60,
        line: 63,
        status: "unmatched",
        no: "999",
        name: "Yabancı Biri",
        why: "Bu numarada kimse yok",
        candidates: [],
        isBookletMissing: false,
      },
    ]);
    expect(club.call("exams.import", { exam: first.id, rows })).toEqual({
      written: 60,
      left: 1,
    });

    const shown = analysis(club, first);
    expect(shown.rows).toHaveLength(60);
    expect(shown.rows[0]).toMatchObject({ net: 800, rank: 1, change: null });
    expect(shown.rows.at(-1)).toMatchObject({
      net: 400,
      nets: [400, 0],
      rank: 51,
      groupRank: 26,
    });
    // (50 × 8 + 10 × 4) ÷ 60
    expect(shown.average).toBe(733);
    expect(shown.topics.map(({ topic }) => topic)).toEqual([
      "Matematik: Fonksiyonlar",
      "Matematik: Olasılık",
    ]);

    // Those who missed half of a topic or more make its study group.
    const { groups, rate } = club.call<Suggested>("exams.studyGroups.suggest", {
      exam: first.id,
    });
    expect(rate).toBe(5_000);
    expect(groups.map(({ people: missed }) => missed.length)).toEqual([10, 10]);
    const opened = club.call<{ groups: string[] }>("exams.studyGroups.create", {
      exam: first.id,
      groups: [
        {
          topic: groups[0]?.topic,
          contacts: groups[0]?.people.map(({ contact }) => contact),
        },
      ],
    });
    const study = club.get("program.group", opened.groups[0] as string);
    expect(study).toMatchObject({
      name: "Matematik: Fonksiyonlar etüdü",
      kind: "study",
      status: "open",
      period_name: "Güz",
      members: 10,
    });

    // The next exam of the publisher: its columns are known, and three fall by more than five nets.
    const second = exam(club, { name: "TYT Deneme 2", held_on: "2026-12-19" });
    const next = [
      HEAD,
      ...people.map((person, at) => [
        101 + at,
        String(person["name"]),
        "A",
        at >= 57 ? "A" : KEY,
      ]),
    ];
    expect(
      club.call<Read>("exams.read", { exam: second.id, rows: next })
    ).toMatchObject({ isRemembered: true, count: 60, short: 3, open: [] });
    club.call("exams.import", { exam: second.id, rows: next });
    const guided = club.call<{ least: number; rows: readonly Student[] }>(
      "exams.guidance",
      { exam: second.id }
    );
    expect(guided.least).toBe(500);
    expect(guided.rows.map(({ change, name }) => [name, change])).toEqual([
      ["Öğrenci 58", -700],
      ["Öğrenci 59", -700],
      ["Öğrenci 60", -700],
    ]);
    // A study group is not the class a student is ranked in.
    expect(
      new Set(analysis(club, second).rows.map(({ group }) => group))
    ).toEqual(new Set(["12-A", "12-B"]));

    // Another publisher gives counts: its columns are its own and are asked again.
    const third = exam(club, {
      name: "TYT Deneme 3",
      publisher: "Ada Yayın",
      held_on: "2026-12-21",
      booklets: [],
    });
    const counted = [
      ["No", "TR D", "TR Y", "MT D", "MT Y"],
      ["101", 3, 1, 4, 0],
      ["102", 0, 4, 1, 0],
    ];
    const other = club.call<Read>("exams.read", {
      exam: third.id,
      rows: counted,
    });
    expect(other.isRemembered).toBe(false);
    const [tr, mt] = analysis(club, third).sections.map(({ code }) => code);
    const mapping = {
      student_no: 0,
      [`correct.${tr as string}`]: 1,
      [`wrong.${tr as string}`]: 2,
      [`correct.${mt as string}`]: 3,
      [`wrong.${mt as string}`]: 4,
    };
    club.call("exams.import", { exam: third.id, rows: counted, mapping });
    expect(analysis(club, third).rows.map(({ net }) => net)).toEqual([675, 0]);

    // One undo takes a file back whole.
    club.undo();
    expect(club.get("exams.exam", third.id)["result_count"]).toBe(0);
  });
});

describe("a file's open rows", () => {
  it("are given to a person, whose number is kept, or are left out", () => {
    const club = openClub();
    const ali = club.person("Ali Kaya", { person_no: "7" });
    const numberless = club.person("Ece Ak");
    const taken = exam(club, {
      booklets: [
        { code: "A", key: KEY, order: null },
        { code: "B", key: "EABCABCD", order: "5 6 7 8 1 2 3 4" },
      ],
    });
    const rows = [
      HEAD,
      ["7", "Ali Kaya", "A", KEY],
      ["7", "Ali Kaya", "A", KEY],
      ["12", "Ece Ak", "B", "EABCABCD"],
      ["13", "Kim", "", KEY],
      ["", "", "", ""],
    ];
    const read = club.call<Read>("exams.read", { exam: taken.id, rows });
    expect(
      read.open.map(({ isBookletMissing, line, status }) => [
        line,
        status,
        isBookletMissing,
      ])
    ).toEqual([
      [3, "duplicate", false],
      [4, "unmatched", false],
      [5, "invalid", true],
    ]);
    // Its booklet alone is enough once the number is someone's.
    const ownBooklet = club.call<Read>("exams.read", {
      exam: taken.id,
      rows: [HEAD, ["7", "Ali Kaya", "", KEY]],
      decisions: [{ index: 0, booklet: "A" }],
    });
    expect(ownBooklet).toMatchObject({ count: 1, open: [] });
    const decisions = [
      { index: 2, contact: numberless.id },
      { index: 3, contact: ali.id, booklet: "A" },
    ];
    expect(
      club.call<Read>("exams.read", { exam: taken.id, rows, decisions }).open
    ).toHaveLength(2);
    expect(
      club.call("exams.import", { exam: taken.id, rows, decisions })
    ).toEqual({ written: 2, left: 2 });
    expect(analysis(club, taken).rows.map(({ net }) => net)).toEqual([
      800, 800,
    ]);
    // The next file knows her by the number of this one.
    expect(club.get("party.contact", numberless.id)["person_no"]).toBe("12");
    expect(
      club.call<Read>("exams.read", { exam: taken.id, rows }).replaced
    ).toBe(0);
    expect(club.get("exams.exam", taken.id)["booklets"]).toEqual([
      { code: "A", key: KEY, order: null },
      { code: "B", key: "EABCABCD", order: "5, 6, 7, 8, 1, 2, 3, 4" },
    ]);
  });

  it("are not guessed when a number is two people's, and a file without columns writes nothing", () => {
    const club = openClub();
    const one = club.person("Ali Kaya", { person_no: "7" });
    club.person("Ayşe Kaya", { person_no: "007" });
    const taken = exam(club);
    const rows = [HEAD, ["7", "Kaya", "A", KEY]];
    const [open] = club.call<Read>("exams.read", {
      exam: taken.id,
      rows,
    }).open;
    expect(open).toMatchObject({
      status: "ambiguous",
      why: "Bu numara birden çok kişide",
    });
    expect(open?.candidates.map(({ name }) => name).sort()).toEqual([
      "Ali Kaya",
      "Ayşe Kaya",
    ]);
    // A number that is someone's already is not written on another card.
    const other = club.person("Can Er");
    club.call("exams.import", {
      exam: taken.id,
      rows,
      decisions: [{ index: 0, contact: other.id }],
    });
    expect(club.get("party.contact", other.id)["person_no"]).toBeNull();
    expect(
      club.why("exams.import", { exam: taken.id, rows: [["x"], ["y"]] })
    ).toContain("Dosyada yazılacak sonuç yok; sütunları eşleştirin.");
    expect(club.get("party.contact", one.id)["person_no"]).toBe("7");
  });
});

describe("an exam", () => {
  it("keeps its topics when it is changed, and loses them with its type", () => {
    const club = openClub();
    const taken = exam(club);
    club.call("exams.questions.save", {
      exam: taken.id,
      version: taken.version,
      changes: [
        { index: 0, topic: "Paragraf" },
        { index: 7, topic: "Olasılık", isCancelled: true },
      ],
    });
    const longer = club.change("exams.exam", club.get("exams.exam", taken.id), {
      sections: [{ label: "Türkçe", question_count: 5 }, SECTIONS[1]],
      booklets: [{ code: "A", key: "ABCDAEABC", order: null }],
    });
    const topics = (): (string | null)[] =>
      club
        .call<Questions>("exams.questions", { exam: taken.id })
        .rows.map(({ topic }) => topic);
    expect(topics()).toEqual([
      "Paragraf",
      ...Array<null>(7).fill(null),
      "Olasılık",
    ]);
    // A question may lose its topic and stay cancelled.
    club.call("exams.questions.save", {
      exam: taken.id,
      version: longer.version,
      changes: [
        { index: 8, topic: null },
        { index: 0, isCancelled: true },
      ],
    });
    const { rows, topics: known } = club.call<Questions>("exams.questions", {
      exam: taken.id,
    });
    expect(rows[8]).toMatchObject({ topic: null, isCancelled: true });
    expect(rows[0]).toMatchObject({ topic: "Paragraf", isCancelled: true });
    expect(known).toEqual({ Türkçe: ["Paragraf"], Matematik: ["Olasılık"] });
    club.change("exams.exam", club.get("exams.exam", taken.id), {
      exam_type: "LGS",
    });
    expect(topics().every((topic) => topic === null)).toBe(true);
  });

  it("says what is wrong with its key and its questions", () => {
    const club = openClub();
    const taken = exam(club, { booklets: undefined, publisher: null });
    expect(
      club.call<Questions>("exams.questions", { exam: taken.id }).rows[0]
        ?.answer
    ).toBeNull();
    expect(
      club.why("exams.exam:save", {
        id: taken.id,
        version: taken.version,
        booklets: [{ code: "A", key: KEY, order: "bir iki" }],
      })
    ).toContain("Soru sırasını sayılarla yazın: 3, 1, 2 …");
    expect(
      club.why("exams.questions.save", {
        exam: taken.id,
        version: taken.version,
        changes: [{ index: 99, topic: "Paragraf" }],
      })
    ).toContain("Bu soru denemede yok; sayfayı yenileyin.");
    expect(club.why("exams.analysis", { exam: NOWHERE })).toContain(
      "Deneme bulunamadı; silinmiş olabilir."
    );
  });

  it("is listed in its term, or in the last year when no term goes on", () => {
    const club = openClub();
    exam(club, { name: "Eski", held_on: "2026-09-10" });
    exam(club, { name: "Çok eski", held_on: "2025-09-10" });
    const names = (filters: object): unknown[] =>
      club.page("exams.exam", { filters }).rows.map(({ name }) => name);
    expect(names({ current: true })).toEqual(["Eski"]);
    expect(names({ current: false })).toEqual(["Eski", "Çok eski"]);
    club.add("program.period", {
      name: "Güz",
      starts_on: "2026-10-01",
      ends_on: "2027-01-31",
    });
    expect(names({ current: true })).toEqual([]);
  });

  it("goes only without results", () => {
    const club = openClub();
    const ali = club.person("Ali Kaya");
    const taken = exam(club);
    const [tr = "", mt = ""] = analysis(club, taken).sections.map(
      ({ code }) => code
    );
    const enter = (correct: number): void =>
      club.call("exams.result.enter", {
        exam: taken.id,
        contact: ali.id,
        counts: {
          [tr]: { correct, wrong: 0 },
          [mt]: { correct: 2, wrong: 2 },
        },
      });
    enter(4);
    enter(3);
    const [row] = analysis(club, taken).rows;
    // 3 + 2 − 2 ÷ 4
    expect(row).toMatchObject({ net: 450, group: null, groupRank: null });
    expect(club.why("party.contact:remove", ali)).toContain(
      "Deneme sonucu olan kişi silinmez; durumunu “Ayrıldı” yapın."
    );
    const { version } = club.get("exams.exam", taken.id);
    expect(club.refusal("exams.exam:remove", { id: taken.id, version })).toBe(
      "CONFLICT"
    );
    club.call("exams.result.remove", { id: row?.id });
    expect(club.why("exams.result.remove", { id: row?.id })).toContain(
      "Deneme sonucu bulunamadı"
    );
    club.call("exams.exam:remove", { id: taken.id, version });
    expect(club.page("exams.exam").total).toBe(0);
  });
});

describe("a person's exams", () => {
  it("hold every result, the small tests, the goal and what to study", () => {
    const club = openClub();
    const { people } = course(club);
    const [ali] = people as [Row];
    const [one, two] = [
      exam(club),
      exam(club, { name: "TYT Deneme 2", held_on: "2026-12-19" }),
    ];
    const { version } = club.call<Questions>("exams.questions", {
      exam: one.id,
    });
    club.call("exams.questions.save", {
      exam: one.id,
      version,
      changes: [{ index: 0, topic: "Paragraf" }],
    });
    club.call("exams.import", {
      exam: one.id,
      rows: [HEAD, ["101", "", "A", " BCDEABC"], ["102", "", "A", KEY]],
    });
    club.call("exams.import", {
      exam: two.id,
      rows: [HEAD, ["101", "", "A", KEY]],
    });
    const goal = (net: number): void =>
      club.call("exams.target.save", {
        contact: ali.id,
        examType: "TYT",
        label: "Tıp",
        scoreType: "SAY",
        net,
      });
    goal(900);
    goal(1000);
    club.call("exams.quickTest.save", {
      contact: ali.id,
      takenOn: TODAY,
      section: "Matematik",
      topic: "Olasılık",
      questions: 10,
      correct: 6,
      wrong: 4,
      wrongPerRight: 4,
    });
    const seen = club.call<{
      exams: readonly { id: string; name: string }[];
      quickTests: readonly { id: string; version: number }[];
      targets: readonly unknown[];
      topics: readonly { topic: string }[];
    }>("exams.person", { contact: ali.id });
    expect(seen.exams).toMatchObject([
      {
        name: "TYT Deneme 2",
        net: 800,
        before: 700,
        rank: 1,
        of: 1,
        gap: -200,
      },
      { name: "TYT Deneme 1", net: 700, before: null, rank: 2, of: 2 },
    ]);
    expect(seen.quickTests).toMatchObject([
      { topic: "Olasılık", net: 500, rate: 5_000 },
    ]);
    expect(seen.targets).toMatchObject([
      { examType: "TYT", label: "Tıp", scoreType: "SAY", net: 1000 },
    ]);
    expect(seen.topics.map(({ topic }) => topic)).toEqual(["Türkçe: Paragraf"]);

    // The card on paper, with and without what came before.
    const paper = (record: string | undefined): string =>
      (
        club
          .engine()
          .outputs.render({ output: "exam-report", record: record ?? "" }) as {
          html: string;
        }
      ).html;
    const latest = paper(seen.exams[0]?.id);
    expect(latest).toContain("Önceki denemeler");
    expect(latest).toContain("Tıp · SAY · 10 net");
    expect(latest).not.toContain("Çalışılacak konular");
    const earlier = paper(seen.exams[1]?.id);
    expect(earlier).toContain("Türkçe: Paragraf");
    expect(earlier).toContain("2 kişide 2.");
    expect(earlier).not.toContain("Önceki denemeler");
    expect(() => paper(NOWHERE)).toThrow("Deneme sonucu bulunamadı");

    // The same results as the reports read them.
    const report = (id: string, grouping: string | null): readonly Row[] =>
      club
        .call<{ rows: { values: Row }[] }>("dashboard.report.page", {
          id,
          request: { filters: {}, grouping, limit: 50 },
        })
        .rows.map(({ values }) => values);
    expect(
      report("exam-results", null)
        .map(({ change, name, net }) => [name, net, change])
        .sort()
    ).toEqual([
      ["Öğrenci 01", 700, null],
      ["Öğrenci 01", 800, 100],
      ["Öğrenci 02", 800, null],
    ]);
    expect(report("exam-topics", "topic")).toMatchObject([
      {
        subject: "Türkçe",
        topic: "Paragraf",
        questions: 2,
        correct: 1,
        blank: 1,
      },
    ]);

    const [test] = seen.quickTests;
    // Put right in its cell: the same test, its net worked out again.
    club.call("exams.quickTest.save", {
      contact: ali.id,
      takenOn: TODAY,
      section: "Matematik",
      topic: "Olasılık",
      questions: 10,
      correct: 8,
      wrong: 2,
      wrongPerRight: 4,
      id: test?.id,
      version: test?.version,
    });
    const [corrected, ...more] = club.call<typeof seen>("exams.person", {
      contact: ali.id,
    }).quickTests;
    expect(more).toEqual([]);
    expect(corrected).toMatchObject({ id: test?.id, net: 750 });
    // Another topic is written as it is said; the test stays the same one.
    club.call("exams.quickTest.save", {
      contact: ali.id,
      takenOn: TODAY,
      section: "Matematik",
      topic: "Sayılar",
      questions: 10,
      correct: 8,
      wrong: 2,
      wrongPerRight: 4,
      id: corrected?.id,
      version: corrected?.version,
    });
    const [renamed] = club.call<typeof seen>("exams.person", {
      contact: ali.id,
    }).quickTests;
    expect(renamed).toMatchObject({ id: test?.id, topic: "Sayılar", net: 750 });
    expect(
      club.refusal("exams.quickTest.save", {
        contact: ali.id,
        takenOn: TODAY,
        section: "Matematik",
        questions: 10,
        correct: 1,
        wrong: 1,
        wrongPerRight: 4,
        id: ali.id,
        version: 1,
      })
    ).toBe("NOT_FOUND");
    club.call("exams.quickTest.remove", {
      id: renamed?.id,
      version: renamed?.version,
    });
    expect(
      club.call<typeof seen>("exams.person", { contact: ali.id }).quickTests
    ).toEqual([]);
  });

  it("follow a student whose class is not printed when there is none", () => {
    const club = openClub();
    club.person("Ali Kaya", { person_no: "7" });
    const taken = exam(club, { publisher: null });
    club.call("exams.import", {
      exam: taken.id,
      rows: [HEAD, ["7", "", "A", KEY]],
    });
    const [row] = analysis(club, taken).rows;
    const { html } = club.engine().outputs.render({
      output: "exam-report",
      record: row?.id as string,
    }) as { html: string };
    expect(html).toContain("1 kişide 1.");
    expect(html).not.toContain("içinde");
    expect(html).not.toContain("Hedef");
    // A goal without a net has no distance to it.
    club.call("exams.target.save", {
      contact: row?.contact,
      examType: "TYT",
      label: "Hukuk",
      net: null,
    });
    expect(
      club.call<{ exams: readonly { gap: number | null }[] }>("exams.person", {
        contact: row?.contact,
      }).exams[0]?.gap
    ).toBeNull();
  });

  it("open a study group in no term when none goes on", () => {
    const club = openClub();
    const ali = club.person("Ali Kaya");
    const taken = exam(club);
    const { groups } = club.call<{ groups: string[] }>(
      "exams.studyGroups.create",
      { exam: taken.id, groups: [{ topic: "Paragraf", contacts: [ali.id] }] }
    );
    expect(club.get("program.group", groups[0] as string)).toMatchObject({
      period: null,
      members: 1,
    });
  });
});

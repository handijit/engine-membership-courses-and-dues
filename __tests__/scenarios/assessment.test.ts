import { CERTIFICATE_KINDS } from "@handijitcom/engine-membership-courses-and-dues";
import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Page, Row } from "../support/club";

type Person = {
  readonly contact: string;
  readonly name: string;
  readonly version: number | null;
  readonly evaluation: string | null;
  readonly rubric: number;
  readonly scores: Readonly<Record<string, number>>;
  readonly result: string | null;
  readonly comment: string;
};
type Sheet = {
  readonly template: string | null;
  readonly group: string | null;
  readonly period: string | null;
  readonly periods: readonly { id: string; isClosed: boolean }[];
  readonly rubrics: readonly {
    criteria: readonly { code: string; label: string }[];
  }[];
  readonly people: readonly Person[];
};
type Proposal = {
  readonly level: string;
  readonly next: string | null;
  readonly people: readonly {
    name: string;
    score: number | null;
    attendancePct2: number | null;
    why: string | null;
    moved: string | null;
  }[];
};
type Given = {
  readonly id: string;
  readonly no: string;
  readonly code: string;
  readonly cancelReason: string | null;
};

const CRITERIA = [
  { label: "Okuma", section: "Dil", weight: 2 },
  { label: "Yazma", section: "Dil", weight: null },
  { label: "Konuşma", section: null, weight: null },
];
const template = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("assessment.template", {
    name: "Kur sonu karnesi",
    criteria: CRITERIA,
    pass_pct2: 6000,
    levels: [
      { from: 0, label: "Geliştirilmeli" },
      { from: 70, label: "İyi" },
    ],
    ...values,
  });
const NOWHERE = "0198f0a0-0000-7000-8000-000000000000";

/** A course of level A1 with two people in it, marked by one template. */
const course = (club: Club) => {
  const period = club.add("program.period", {
    name: "Güz",
    starts_on: "2026-10-01",
    ends_on: "2027-01-31",
  });
  const [a1, a2] = [1, 2].map((order_no) =>
    club.add("program.level", {
      track: "İngilizce",
      order_no,
      name: `A${String(order_no)}`,
      pass_score: 60,
      min_attendance_pct2: 7000,
    })
  ) as [Row, Row];
  const group = club.add("program.group", {
    name: "A1 Akşam",
    kind: "course",
    period: period.id,
    level: a1.id,
    status: "open",
  });
  const [ada, can] = ["Ada", "Can"].map((name) => {
    const person = club.person(name);
    club.call("program.member.move", {
      contact: person.id,
      from: null,
      to: group.id,
      on: "2026-12-01",
      reason: "Kayıt",
    });
    return person;
  }) as [Row, Row];
  return { period, a1, a2, group, ada, can, marks: template(club) };
};
const sheet = (club: Club, asked: Record<string, unknown> = {}): Sheet =>
  club.call("assessment.sheet", asked);
const person = (from: Sheet, { id }: Row): Person =>
  from.people.find(({ contact }) => contact === id) as Person;
const paper = (club: Club, output: string, record: string): string =>
  (club.engine().outputs.render({ output, record }) as { html: string }).html;

describe("the marks", () => {
  it("asks for what is missing before there is a sheet", () => {
    const club = openClub();
    expect(sheet(club)).toMatchObject({
      template: null,
      group: null,
      period: null,
      rubrics: [],
      people: [],
    });
    const why = (channel: string, input: unknown): string =>
      club.why(channel, input);
    expect(
      why("assessment.enter", {
        template: NOWHERE,
        group: NOWHERE,
        period: NOWHERE,
        rows: [{ contact: NOWHERE }],
      })
    ).toContain("Dönem bulunamadı");
    expect(() => paper(club, "report-card", NOWHERE)).toThrow(
      "Değerlendirme bulunamadı"
    );
    expect(() =>
      club.engine().outputs.render({ output: "certificate", record: NOWHERE })
    ).toThrow("Belge bulunamadı");
  });

  it("scores a group on the institution's own criteria and prints each one's card", () => {
    const club = openClub();
    const { ada, can, group, marks, period } = course(club);
    const open = sheet(club);
    expect(open).toMatchObject({
      template: marks.id,
      group: group.id,
      period: period.id,
      groups: [{ hasLevel: true }],
    });
    expect(open.people.map(({ name }) => name)).toEqual(["Ada", "Can"]);
    const place = { template: marks.id, group: group.id, period: period.id };
    const enter = (rows: readonly Record<string, unknown>[]): Sheet =>
      club.call("assessment.enter", { ...place, rows });
    const saved = enter([
      {
        contact: ada.id,
        scores: { k1: 90, k2: 70, k3: 80 },
        comment: "Çok ilerledi.",
      },
      { contact: can.id, result: "absent" },
    ]);
    expect(person(saved, ada)).toMatchObject({
      version: 1,
      scores: { k1: 90, k2: 70, k3: 80 },
      comment: "Çok ilerledi.",
    });
    expect(person(saved, can)).toMatchObject({ result: "absent", scores: {} });
    const cards = (query = {}): Page => club.call("assessment.cards", query);
    expect(cards().rows).toMatchObject([
      {
        name: "Ada",
        percent: 8250,
        result: "passed",
        level: "İyi",
        group: "A1 Akşam",
      },
      { name: "Can", percent: null, result: "absent" },
    ]);
    expect(cards({ search: "ada" }).total).toBe(1);
    const html = paper(
      club,
      "report-card",
      person(saved, ada).evaluation ?? ""
    );
    for (const text of [
      "KARNE",
      "Kur sonu karnesi",
      "Okuma",
      "%83",
      "Geçti · İyi",
      "Çok ilerledi.",
    ])
      expect(html).toContain(text);
    // One screen's stale row and one who is not in the group are refused.
    expect(
      club.why("assessment.enter", {
        ...place,
        rows: [{ contact: ada.id, version: 9, scores: { k1: 1 } }],
      })
    ).not.toBe("");
    expect(
      club.why("assessment.enter", {
        ...place,
        rows: [{ contact: club.person("Ece").id, scores: { k1: 1 } }],
      })
    ).toContain("bu grubun listesinde değil");
    enter([{ contact: ada.id, version: 1, scores: { k1: 50 } }]);
    club.undo();
    expect(person(sheet(club, place), ada).scores["k1"]).toBe(90);
    expect(
      club.why("party.contact:remove", {
        id: ada.id,
        version: club.get("party.contact", ada.id).version,
      })
    ).toContain("Notu girilmiş");
    expect(club.call("assessment.person", { contact: ada.id })).toMatchObject({
      level: null,
      cards: [{ result: "passed" }],
      certificates: [],
    });
  });

  it("keeps those evaluated on the template they were scored on", () => {
    const club = openClub();
    const { ada, can, group, marks, period } = course(club);
    const place = { template: marks.id, group: group.id, period: period.id };
    club.call("assessment.enter", {
      ...place,
      rows: [{ contact: ada.id, scores: { k1: 60 } }],
    });
    // One renamed in its place, one left out, one new.
    const moved = club.change("assessment.template", marks, {
      criteria: [
        { label: "Okuduğunu anlama", section: "Dil", weight: 2 },
        CRITERIA[2],
        { label: "Dinleme", section: null, weight: 1 },
        { label: "Dil bilgisi", section: null, weight: 1 },
      ],
      levels: null,
      pass_pct2: null,
    });
    expect(moved).toMatchObject({
      criterion_count: 4,
      scale: "0–100",
      levels: [],
    });
    const after = sheet(club, place);
    expect(after.rubrics[0]?.criteria.map(({ code }) => code)).toEqual([
      "k1",
      "k3",
      "k4",
      "k5",
    ]);
    expect(after.rubrics[1]?.criteria).toHaveLength(3);
    expect(person(after, ada).rubric).toBe(1);
    expect(person(after, can).rubric).toBe(0);
    const twin = club.person("Ece");
    club.call("program.member.move", {
      contact: twin.id,
      from: null,
      to: group.id,
      on: TODAY,
      reason: "Kayıt",
    });
    const both = club.call<Sheet>("assessment.enter", {
      ...place,
      rows: [
        { contact: can.id, scores: { k4: 70 } },
        { contact: twin.id, scores: {}, result: "passed" },
      ],
    });
    // Two of the old rubric are read from one place.
    expect(both.rubrics).toHaveLength(2);
    const html = paper(club, "report-card", person(both, can).evaluation ?? "");
    expect(html).toContain("Dinleme");
    expect(
      club.why("assessment.template:save", {
        id: marks.id,
        version: moved.version,
        scale_min: 10,
        scale_max: 5,
      })
    ).toContain("En yüksek puan");
    const { id, version } = club.get("assessment.template", marks.id);
    club.call("assessment.template:remove", { id, version });
    expect(club.page("assessment.template").total).toBe(0);
    expect(
      club.why("assessment.enter", { ...place, rows: [{ contact: can.id }] })
    ).not.toBe("");
  });

  it("shows the period before beside this one's, and those there at its end", () => {
    const club = openClub();
    const { ada, can, group, marks, period } = course(club);
    const before = club.add("program.period", {
      name: "Yaz",
      starts_on: "2026-06-01",
      ends_on: "2026-08-31",
    });
    const coming = club.add("program.period", {
      name: "Bahar",
      starts_on: "2027-02-01",
      ends_on: "2027-06-30",
    });
    const place = { template: marks.id, group: group.id };
    // Nobody was in the group in the summer.
    expect(sheet(club, { ...place, period: before.id }).people).toEqual([]);
    expect(sheet(club, { ...place, period: coming.id }).people).toHaveLength(2);
    const { assessments } = club.engine().services;
    assessments.evaluations.saveMany({
      templateId: marks.id as never,
      period: {
        type: "membership.period",
        id: before.id,
        startsOn: "2026-06-01",
        label: "Yaz",
      },
      evaluatedOn: "2026-08-30",
      rows: [
        { subject: { type: "party.contact", id: ada.id }, scores: { k1: 41 } },
      ],
    });
    const saved = club.call<Sheet>("assessment.enter", {
      ...place,
      period: period.id,
      rows: [{ contact: ada.id, scores: { k1: 60 } }],
    });
    const html = paper(
      club,
      "report-card",
      person(saved, ada).evaluation ?? ""
    );
    expect(html).toContain("Yaz");
    expect(html).toContain("41");
    expect(person(saved, can).evaluation).toBeNull();
    // Without a group the card has neither its name nor its teacher.
    const [summer] = club
      .call<Page>("assessment.cards", { contact: ada.id })
      .rows.slice(1) as [Row];
    expect(paper(club, "report-card", summer.id)).not.toContain("A1 Akşam");
  });

  it("stays as it was in a closed period", () => {
    const club = openClub();
    const { ada, group, marks, period } = course(club);
    const place = { template: marks.id, group: group.id, period: period.id };
    const rows = [{ contact: ada.id, scores: { k1: 60 } }];
    club.call("assessment.enter", { ...place, rows });
    const lonely = club.add("program.period", {
      name: "Yaz",
      starts_on: "2026-06-01",
      ends_on: "2026-08-31",
    });
    club.call("assessment.enter", {
      ...place,
      period: club.add("program.period", {
        name: "Bahar",
        starts_on: "2027-02-01",
        ends_on: "2027-06-30",
      }).id,
      rows,
    });
    const spring = club
      .page("program.period")
      .rows.find((row) => row["name"] === "Bahar") as Row;
    expect(
      club.why("program.period:remove", {
        id: spring.id,
        version: spring.version,
      })
    ).toContain("Notu girilmiş dönem silinmez");
    club.call("program.period:remove", {
      id: lonely.id,
      version: lonely.version,
    });
    const { data } = club.engine();
    data.db
      .prepare("UPDATE membership_period SET closed_at = ? WHERE id = ?")
      .run("2026-12-22T09:00:00.000Z", period.id);
    expect(sheet(club, place).periods.some(({ isClosed }) => isClosed)).toBe(
      true
    );
    expect(
      club.refusal("assessment.enter", {
        ...place,
        rows: [{ ...rows[0], version: 1, scores: { k1: 61 } }],
      })
    ).toBe("PERIOD_LOCKED");
    // Two cards of one person are still made one.
    const twin = club.person("Ada K.");
    club.call("party.duplicates.merge", {
      keep: twin.id,
      merge: ada.id,
      version: club
        .call<{ id: string; version: number }[]>("party.duplicates.find", {
          name: "Ada",
        })
        .find(({ id }) => id === ada.id)?.version,
    });
    expect(
      club.call<Page>("assessment.cards", { contact: twin.id }).total
    ).toBe(2);
  });
});

describe("the next level", () => {
  it("is offered by the marks and the attendance, made at once and taken back", () => {
    const club = openClub();
    const { a2, ada, can, group, marks, period } = course(club);
    const place = { group: group.id, period: period.id };
    const propose = (values = {}): Proposal =>
      club.call("assessment.levels.propose", { ...place, ...values });
    expect(propose()).toMatchObject({
      level: "A1",
      next: "A2",
      people: [
        { name: "Ada", score: null, why: "Notu girilmemiş" },
        { name: "Can", score: null, why: "Notu girilmemiş" },
      ],
    });
    const enter = (rows: readonly Record<string, unknown>[]): Sheet =>
      club.call("assessment.enter", { ...place, template: marks.id, rows });
    const whys = (): unknown[] => propose().people.map(({ why }) => why);
    const first = enter([
      { contact: ada.id, scores: { k1: 90, k2: 90, k3: 90 } },
      { contact: can.id, scores: { k1: 30, k2: 30, k3: 30 } },
    ]);
    expect(whys()).toEqual(["En az devam %70", "Geçme notu 60"]);
    club.call("schedule.session.save", {
      group: group.id,
      startsAt: `${TODAY}T10:00`,
      duration: 90,
    });
    const [lesson] = club.call<Page>("attendance.sessions", {
      view: "today",
    }).rows as unknown as [Row];
    club.call("attendance.mark", {
      session: lesson.id,
      contact: ada.id,
      status: "present",
    });
    expect(propose().people[0]).toMatchObject({
      score: 90,
      attendancePct2: 10_000,
      why: null,
    });
    enter([
      {
        contact: can.id,
        version: person(first, can).version,
        scores: { k1: 90, k2: 90, k3: 90 },
        result: "failed",
      },
    ]);
    expect(whys()[1]).toBe("Kaldı");
    const failed = sheet(club, { ...place, template: marks.id });
    enter([
      {
        contact: can.id,
        version: person(failed, can).version,
        result: "absent",
      },
    ]);
    expect(whys()[1]).toBe("Değerlendirmeye girmedi");
    // One more template in the same period: each is judged by one evaluation of theirs.
    const other = template(club, { name: "Ara karne" });
    club.call("assessment.enter", {
      ...place,
      template: other.id,
      rows: [{ contact: ada.id, scores: { k1: 90, k2: 90, k3: 90 } }],
    });
    expect(propose().people.map(({ score }) => score)).toEqual([90, null]);
    const move = (): readonly string[] =>
      club.call("assessment.levels.move", {
        ...place,
        contacts: [ada.id, can.id],
      });
    const moves = move();
    expect(moves).toHaveLength(2);
    expect(move()).toEqual([]);
    const levelOf = ({ id }: Row): unknown =>
      club.call<{ level: unknown }>("assessment.person", { contact: id }).level;
    expect(levelOf(ada)).toBe("A2");
    club.call("assessment.levels.reverse", { moves });
    expect(levelOf(ada)).toBeNull();
    const last = club.add("program.group", { name: "A2", level: a2.id });
    expect(propose({ group: last.id }).next).toBeNull();
    expect(
      club.why("assessment.levels.move", {
        ...place,
        group: last.id,
        contacts: [ada.id],
      })
    ).toContain("son seviye;");
    const plain = club.add("program.group", { name: "Kulüp" });
    expect(
      club.why("assessment.levels.propose", { ...place, group: plain.id })
    ).toContain("seviye seçilmemiş");
  });

  it("asks nothing where the level asks nothing", () => {
    const club = openClub();
    const { a1, ada, group, period } = course(club);
    club.change("program.level", a1, {
      pass_score: null,
      min_attendance_pct2: null,
    });
    const place = { group: group.id, period: period.id };
    expect(
      club.call<Proposal>("assessment.levels.propose", place).people[0]
    ).toMatchObject({ why: null });
    club.call("assessment.levels.move", { ...place, contacts: [ada.id] });
    expect(
      club
        .engine()
        .data.db.prepare("SELECT basis FROM membership_level_move")
        .get()
    ).toEqual({ basis: "Elle" });
  });
});

describe("certificates", () => {
  it("are given for what happened, found by their code and cancelled with a reason", () => {
    const club = openClub();
    const { ada, group, marks, period } = course(club);
    const service = club.add("catalog.service", {
      name: "İngilizce A1",
      kind: "term_course",
      price: 0,
      revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
      billing_period: "installments",
    });
    const { enrollment } = club.call<{ enrollment: string }>(
      "enrollment.wizard.submit",
      {
        person: { id: ada.id },
        service: service.id,
        group: group.id,
        startsOn: "2026-12-01",
        isSure: true,
      }
    );
    const why = (kind: string, id = enrollment): string =>
      club.why("assessment.certificate.issue", { enrollment: id, kind });
    expect(why("diploma")).toContain("türünü seçin");
    expect(why("attendance", NOWHERE)).toContain("Kayıt bulunamadı");
    expect(why("attendance")).toContain("hiç gelmemiş");
    expect(why("level")).toContain("bir seviye yok");
    club.call("schedule.session.save", {
      group: group.id,
      startsAt: `${TODAY}T10:00`,
      duration: 90,
    });
    const [lesson] = club.call<Page>("attendance.sessions", {
      view: "today",
    }).rows as unknown as [Row];
    club.call("attendance.mark", {
      session: lesson.id,
      contact: ada.id,
      status: "late",
    });
    const place = { template: marks.id, group: group.id, period: period.id };
    club.call("assessment.enter", {
      ...place,
      rows: [{ contact: ada.id, scores: { k1: 80, k2: 80, k3: 80 } }],
    });
    const issue = (kind: string): string =>
      club.call<{ id: string }>("assessment.certificate.issue", {
        enrollment,
        kind,
      }).id;
    const came = issue("attendance");
    const level = issue("level");
    const text = paper(club, "certificate", came);
    for (const said of ["KATILIM BELGESİ", "1 saat 30 dakika ders", "KB00001"])
      expect(text).toContain(said);
    expect(paper(club, "certificate", level)).toContain("80 puanla geçmiştir");
    // Looked at, a certificate follows the card; printed, it stays as it was given.
    const third = issue("attendance");
    const seen = (): string =>
      club.call<{ html: string }>("outputs.render", {
        output: "certificate",
        record: third,
      }).html;
    const { name } = club.get("party.contact", ada.id);
    const rename = (to: unknown): Row =>
      club.change("party.contact", club.get("party.contact", ada.id), {
        name: to,
      });
    expect(seen()).toContain(String(name));
    rename("Ada Yılmazer");
    expect(seen()).toContain("Ada Yılmazer");
    club.call("outputs.keep", {
      items: [{ output: "certificate", record: third }],
    });
    rename(name);
    expect(seen()).toContain("Ada Yılmazer");
    club.call("assessment.certificate.cancel", { id: third, reason: "Deneme" });
    const list = (search?: string): readonly Given[] =>
      club.call<{ rows: readonly Given[] }>("assessment.certificates", {
        ...(search === undefined ? {} : { search }),
      }).rows;
    expect(list()).toHaveLength(3);
    const [found] = list("KB00001") as [Given];
    expect(found.code).toMatch(/^\d{8}$/);
    expect(list(found.code).map(({ id }) => id)).toEqual([came]);
    const cancel = (reason: string): string =>
      club.why("assessment.certificate.cancel", { id: came, reason });
    expect(cancel("")).toContain("Nedenini yazın");
    expect(cancel("Ad yanlış yazılmış")).toBe("");
    expect(cancel("Yine")).toContain("zaten iptal");
    expect(list("KB00001")[0]?.cancelReason).toBe("Ad yanlış yazılmış");
    expect(
      club.why("party.contact:remove", {
        id: ada.id,
        version: club.get("party.contact", ada.id).version,
      })
    ).toContain("Notu girilmiş");
    club.call("schedule.session.save", {
      group: group.id,
      startsAt: `${TODAY}T12:00`,
      duration: 30,
    });
    const [, half] = club.call<Page>("attendance.sessions", { view: "today" })
      .rows as unknown as [Row, Row];
    club.call("attendance.mark", {
      session: half.id,
      contact: ada.id,
      status: "present",
    });
    const [marked] = sheet(club, place).people;
    expect(paper(club, "report-card", marked?.evaluation as string)).toContain(
      "2 dersin 2 tanesine geldi"
    );
    const draft = issue("attendance");
    expect(paper(club, "certificate", draft)).toContain("2 saat ders");
    club.call("assessment.certificate.cancel", { id: draft, reason: "Fazla" });
    expect(() => paper(club, "certificate", draft)).toThrow("basılmaz");
  });

  it("gives no certificate in a program that has none", () => {
    const club = openClub({ spec: { certificateKinds: [] } });
    const { ada } = course(club);
    const service = club.add("catalog.service", {
      name: "Kurs",
      kind: "term_course",
      price: 0,
      revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
      billing_period: "installments",
    });
    const { enrollment } = club.call<{ enrollment: string }>(
      "enrollment.wizard.submit",
      {
        person: { id: ada.id },
        service: service.id,
        startsOn: "2026-12-01",
        endsOn: "2026-12-20",
        isSure: true,
      }
    );
    for (const { value: kind } of CERTIFICATE_KINDS)
      expect(
        club.why("assessment.certificate.issue", { enrollment, kind })
      ).toContain("türünü seçin");
  });

  it("says no score where the result was given by hand, and none where none is given", () => {
    const club = openClub({ spec: { certificateKinds: ["level"] } });
    const { ada, group, marks, period } = course(club);
    const service = club.add("catalog.service", {
      name: "Kurs",
      kind: "term_course",
      price: 0,
      revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
      billing_period: "installments",
    });
    const { enrollment } = club.call<{ enrollment: string }>(
      "enrollment.wizard.submit",
      {
        person: { id: ada.id },
        service: service.id,
        startsOn: "2026-12-01",
        endsOn: "2026-12-20",
        isSure: true,
      }
    );
    // Passing in a group without a level is no level passed.
    const hobby = club.add("program.group", { name: "Kulüp" });
    club.call("program.member.move", {
      contact: ada.id,
      to: hobby.id,
      on: "2026-12-01",
    });
    club.call("assessment.enter", {
      template: template(club, { name: "Kulüp karnesi" }).id,
      group: hobby.id,
      period: period.id,
      rows: [{ contact: ada.id, result: "passed" }],
    });
    expect(
      club.why("assessment.certificate.issue", { enrollment, kind: "level" })
    ).toContain("bir seviye yok");
    club.call("assessment.enter", {
      template: marks.id,
      group: group.id,
      period: period.id,
      rows: [{ contact: ada.id, result: "passed" }],
    });
    expect(
      club.why("assessment.certificate.issue", {
        enrollment,
        kind: "attendance",
      })
    ).toContain("türünü seçin");
    const { id } = club.call<{ id: string }>("assessment.certificate.issue", {
      enrollment,
      kind: "level",
    });
    const byHand = sheet(club, { template: marks.id, group: group.id });
    expect(
      paper(club, "report-card", byHand.people[0]?.evaluation as string)
    ).not.toContain("Ortalama");
    const html = paper(club, "certificate", id);
    expect(html).toContain("değerlendirmesini geçmiştir");
    expect(html).toContain("01.12.2026 – 20.12.2026");
  });
});

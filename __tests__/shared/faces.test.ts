import { EXEMPTION_OPTIONS } from "@handijitcom/domain-commercial-document";
import { journalEventSql } from "@handijitcom/data/sqlite";
import {
  ENGINE_TERMS,
  hasFlatDues,
  hasFlats,
  isExported,
  isImported,
  membershipReports,
  reportGroups,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { ProgramFace } from "@handijitcom/engine-membership-courses-and-dues";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { helpOf } from "../../lib/react/help";
import { toursOf } from "../../lib/react/tours";
import { FACES, WHOLE } from "../support/programs";

type FaceId = keyof typeof FACES;

const reportsOf = (face: ProgramFace) =>
  membershipReports({
    face,
    today: () => "2026-12-26",
    settlePlans: () => 0,
    journalEvent: journalEventSql(),
    journalPacked: () => "[]",
  });

const MONEY = [
  "debtors",
  "charges-and-payments",
  "payments",
  "cash-day",
  "income-and-expense",
];
const ENROLLED = ["active-members", "joined-and-left", "refunds", "discounts"];
const RIGHTS = ["rights-left", "frozen"];
const LESSONS = ["attendance-money", "attendance", "group-fill"];
const LEADS = ["lead-conversion", "waiting-list"];
const LAST = ["document-expiry", "journal"];
const COURSE = [
  ...MONEY,
  ...ENROLLED,
  ...RIGHTS,
  ...LESSONS,
  ...LEADS,
  ...LAST,
  "lessons-given",
];
const SPORT = [
  ...COURSE,
  "budget",
  "gate-entries",
  "match-budget",
  "resolutions",
  "equipment-held",
];

/** The whole list of each: one report more is as wrong as one less. */
const REPORTS: Readonly<Record<FaceId, readonly string[]>> = {
  nursery: [
    ...MONEY,
    ...ENROLLED,
    ...RIGHTS,
    ...LESSONS,
    ...LEADS,
    ...LAST,
    "handover-arrivals",
    "evaluations",
  ],
  course: [...COURSE, "evaluations", "certificates"],
  crammer: [...COURSE, "exam-results", "exam-topics"],
  study: [...COURSE, "handover-arrivals", "exam-results", "exam-topics"],
  site: [
    ...MONEY,
    ...ENROLLED,
    ...LAST,
    "unit-debts",
    "budget",
    "expense-shares",
    "funds",
    "resolutions",
    "faults",
    "building-handover",
  ],
  club: SPORT,
  gym: SPORT,
};

/** Words that are of another business, by whose they are not. */
const FOREIGN: Readonly<Record<FaceId, RegExp>> = {
  nursery:
    /\bdaire|malik|kiracı|sayaç|antrenman|deneme|turnike|sertifika|belge vermek|doğrulama kod/iu,
  course: /\bdaire|malik|kiracı|sayaç|antrenman|yemek|öğün|turnike/iu,
  crammer: /\bdaire|malik|kiracı|sayaç|antrenman|yemek|öğün|turnike/iu,
  study: /\bdaire|malik|kiracı|sayaç|antrenman|yemek|öğün|turnike/iu,
  site: /dondur|ders|kalan hak|hakkı azal|yoklama|antren|sporcu|öğrenci|yemek|öğün|turnike/iu,
  // "Deneme dersi" is what an applicant's first visit is called everywhere.
  club: /\bdaire|malik|kiracı|sayaç|yemek|öğün|(?<!deneme )\bders/iu,
  gym: /\bdaire|malik|kiracı|sayaç|yemek|öğün|antrenman/iu,
};

/** Every text of a definition, whatever it is kept under. */
const textsIn = (face: ProgramFace, value: unknown): readonly string[] =>
  typeof value === "string"
    ? [face.text(value)]
    : Array.isArray(value)
      ? value.flatMap((each) => textsIn(face, each))
      : typeof value === "object" && value !== null
        ? "term" in value
          ? [face.term(value.term as string)]
          : Object.values(value).flatMap((each) => textsIn(face, each))
        : [];

/** What the program says of its reports, in its help and tours, and on the forms and files of its records. */
const said = (face: ProgramFace): readonly string[] => [
  ...reportsOf(face).flatMap((report) =>
    textsIn(face, [
      report.title,
      report.description,
      report.keywords,
      report.columns.map(({ label }) => label),
      report.groupings?.map(({ label }) => label),
      report.filters?.map((filter) => [
        filter.label,
        "options" in filter ? filter.options : [],
      ]),
    ])
  ),
  ...toursOf(face).flatMap(({ title, summary, steps }) => [
    title,
    summary ?? "",
    ...steps.flatMap((step) => [step.title, step.content as string]),
  ]),
  ...helpOf(face).flatMap(({ title, summary, body, keywords }) => [
    title,
    summary ?? "",
    ...(keywords ?? []),
    renderToStaticMarkup(body as ReactNode),
  ]),
  ...face.records
    .filter(({ id }) => id === "service" || id === "enrollment")
    .flatMap(({ fields }) =>
      Object.values(fields).flatMap((field) => [
        ...textsIn(face, field.label),
        ...textsIn(face, field.help),
      ])
    ),
];

describe.each(Object.entries(FACES) as [FaceId, ProgramFace][])(
  "the program of a %s",
  (id, face) => {
    it("has the reports its own screens write, and no other", () => {
      expect(
        reportsOf(face)
          .map((report) => report.id)
          .toSorted()
      ).toEqual(REPORTS[id].toSorted());
    });

    it("says no word of another business", () => {
      expect(said(face).filter((text) => FOREIGN[id].test(text))).toEqual([]);
    });
  }
);

/** The engine's own words a sector may say its own way, by the start they show in any form. */
const ENGINE_WORDS: Readonly<Record<string, RegExp>> = {
  person: /(?<!\p{L})üye/iu,
  group: /(?<!\p{L})gru[pb]/iu,
  lesson: /(?<!\p{L}|deneme )ders(?!lik|hane)/iu,
  period: /(?<!\p{L})dönem/iu,
  level: /(?<!\p{L})seviye/iu,
  staff: /(?<!\p{L})eğitmen/iu,
  lead: /(?<!\p{L})aday/iu,
  partner: /(?<!\p{L})sponsor/iu,
};
/** Those the program calls otherwise, unless another word of its own holds them ("Grup dersi"). */
const notItsOwn = (face: ProgramFace): readonly RegExp[] => {
  const own = Object.entries(face.terms)
    .filter(([key, text]) => ENGINE_TERMS.words[key] !== text)
    .map(([, text]) => text);
  return Object.entries(ENGINE_WORDS)
    .filter(
      ([key, word]) =>
        face.term(key) !== ENGINE_TERMS.words[key] &&
        !own.some((text) => word.test(text))
    )
    .map(([, word]) => word);
};
/** Right in every program: a way of selling, its law's contract, a kind of period, a billed one. */
const EVERYWHERE: readonly string[] = [
  "Üyelik",
  "Üyelik sözleşmesi",
  "Dönem",
  "Aidatta bir dönemin ücreti. Boşsa hizmetin fiyatıdır.",
  // GİB's own names of the exemptions, word for word.
  ...EXEMPTION_OPTIONS.map(({ label }) => label),
];
/** The headings of the reports, and every label, hint and choice of the records the program opens. */
const written = (face: ProgramFace): readonly string[] => [
  ...reportGroups(face.term)
    .filter(({ id }) => face.isModuleOn(id))
    .map(({ label }) => label),
  ...reportsOf(face).flatMap(({ title, description, columns }) =>
    textsIn(face, [title, description, columns.map(({ label }) => label)])
  ),
  ...face.records
    .filter(({ module }) => face.isModuleOn(module))
    .flatMap(({ fields }) =>
      Object.values(fields).flatMap((field) =>
        textsIn(face, [
          field.label,
          field.help,
          "options" in field
            ? (field.options as readonly { label: unknown }[]).map(
                ({ label }) => label
              )
            : [],
        ])
      )
    ),
];

describe.each(Object.entries(FACES) as [FaceId, ProgramFace][])(
  "the words of a %s",
  (_id, face) => {
    it("are never the engine's where it has its own", () => {
      const others = notItsOwn(face);
      const texts = written(face).filter((text) => !EVERYWHERE.includes(text));
      expect(
        texts.filter((text) => others.some((word) => word.test(text)))
      ).toEqual([]);
      expect(
        texts.filter(
          (text) => text.includes("{term:") || text.includes("{lower:")
        )
      ).toEqual([]);
    });
  }
);

it("starts dues in flats only where nobody is enrolled in a group", () => {
  const ofFlats = Object.entries(FACES).filter(([, face]) => hasFlatDues(face));
  expect(ofFlats.map(([id]) => id)).toEqual(["site"]);
  expect(hasFlatDues(WHOLE)).toBe(false);
  // Neither the help nor a tour sends anyone to a screen the program does not open.
  for (const [id, face] of Object.entries(FACES)) {
    const words = [
      ...helpOf(face).map(({ title }) => title),
      ...toursOf(face).map(({ title }) => title),
    ].join(" ");
    expect(/Yeni [^ ]+( tanımı)? yap/u.test(words), id).toBe(id !== "site");
    expect(words.includes("Dairelere aidat başlat"), id).toBe(id === "site");
  }
});

it("speaks of certificates where they are given", () => {
  expect(said(FACES.course).join(" ")).toMatch(
    /karne ve belge vermek.*sertifika.*doğrulama kodunu arayarak/isu
  );
});

describe("what a program can count", () => {
  it("has rights and freezes only where a roll is taken or a door stands", () => {
    expect(
      Object.entries(FACES)
        .filter(([, { hasRights }]) => !hasRights)
        .map(([id]) => id)
    ).toEqual(["site"]);
    expect(
      Object.entries(FACES)
        .filter(([, face]) => hasFlats(face))
        .map(([id]) => id)
    ).toEqual(["site"]);
  });

  it("takes them out of the forms, the lists, the import and the export together", () => {
    const [service, enrollment] = ["service", "enrollment"].map((id) =>
      FACES.site.records.find((record) => record.id === id)
    );
    const written = JSON.stringify([service, enrollment]);
    expect(isExported(service ?? {})).toBe(true);
    expect(isImported(enrollment ?? {})).toBe(true);
    for (const field of [
      "entitlement",
      "freeze",
      "remaining",
      "is_low",
      "frozen",
      "cancel_window_min",
      "windows",
      "absence_credit",
      "arrival_charge",
    ])
      expect(written).not.toContain(field);
    expect(JSON.stringify(FACES.gym.records)).toContain("freeze_allowance");
  });

  it("calls the refund of a day a meal only where meals are kept", () => {
    const titleOf = (face: ProgramFace) =>
      reportsOf(face).find(({ id }) => id === "attendance-money")?.title;
    expect(titleOf(FACES.nursery)).toBe("Yemek iadesi ve yarım gün");
    for (const id of ["course", "crammer", "study", "club", "gym"] as const)
      expect(titleOf(FACES[id])).toBe("Devamsızlık iadesi ve günlük ücret");
  });
});

import { journalEventSql } from "@handijitcom/data/sqlite";
import {
  hasFlats,
  isExported,
  isImported,
  membershipReports,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { ProgramFace } from "@handijitcom/engine-membership-courses-and-dues";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { helpOf } from "../../lib/react/help";
import { toursOf } from "../../lib/react/tours";
import { FACES } from "../support/programs";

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
    "certificates",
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
  nursery: /\bdaire|malik|kiracı|sayaç|antrenman|deneme|turnike/iu,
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
    ? [value]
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

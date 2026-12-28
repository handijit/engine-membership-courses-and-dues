import {
  defineMembershipProgram,
  LOG_KINDS,
  MODULE_LIST,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  MembershipProgramSpec,
  ProgramFace,
} from "@handijitcom/engine-membership-courses-and-dues";

const define = (
  spec: Omit<MembershipProgramSpec, "glyph" | "id" | "name">
): ReturnType<typeof defineMembershipProgram> =>
  defineMembershipProgram({
    id: "test",
    name: "Test",
    glyph: "program-frame",
    ...spec,
  });

/** Every module and menu item, with flats and rooms: it has every report. */
const WHOLE: ProgramFace = define({});

const without = (...gone: readonly string[]): readonly string[] =>
  MODULE_LIST.filter((module) => !gone.includes(module));

/** A class, as a nursery and a crammer say their group. */
const CLASS = {
  group: "Sınıf",
  "group.plural": "Sınıflar",
  "group.acc": "sınıfı",
  "group.gen": "sınıfın",
  "group.dat": "sınıfa",
  "group.abl": "sınıftan",
};
const CLASSROOM = {
  unit: "Derslik",
  "unit.plural": "Derslikler",
  "unit.acc": "dersliği",
};

/** The four programs of the engine, each with what decides its screens (their `*.sector.ts`). */
const NURSERY = define({
  roles: ["child", "guardian"],
  unitKinds: ["classroom", "hall"],
  modules: without(
    "commission",
    "gate",
    "exams",
    "equipment",
    "match",
    "board",
    "facility",
    "contracts",
    "allocation",
    "fund"
  ),
  menu: [
    "today",
    "flow",
    "logbook",
    "people",
    "groups",
    "assessment",
    "leads",
    "enrollments",
    "dues",
    "cash",
    "services",
    "staff",
    "reports",
  ],
  logKinds: LOG_KINDS.filter(({ value }) => value !== "homework"),
  certificateKinds: [],
  terms: {
    person: "Çocuk",
    "person.plural": "Çocuklar",
    "person.acc": "çocuğu",
    "person.gen": "çocuğun",
    staff: "Öğretmen",
    "staff.plural": "Öğretmenler",
    "staff.acc": "öğretmeni",
    lead: "Ön kayıt",
    "lead.plural": "Ön kayıtlar",
    "lead.acc": "ön kaydı",
    assessment: "Gelişim raporları",
    dues: "Aidat ve tahsilat",
    ...CLASS,
    ...CLASSROOM,
  },
});

const COURSE_MODULES = [
  "gate",
  "equipment",
  "match",
  "board",
  "facility",
  "contracts",
  "allocation",
  "fund",
] as const;
const courseMenu = (
  ...own: readonly ("assessment" | "exams" | "flow")[]
): NonNullable<MembershipProgramSpec["menu"]> => [
  "today",
  "people",
  "enrollments",
  "leads",
  "units",
  "schedule",
  "attendance",
  "groups",
  ...own,
  "dues",
  "cash",
  "services",
  "staff",
  "reports",
];
const COURSES = define({
  roles: ["student", "guardian"],
  unitKinds: ["classroom", "hall"],
  modules: without(...COURSE_MODULES),
  menu: courseMenu("flow", "exams", "assessment"),
  logKinds: [{ value: "homework", label: "Ödev" }],
  terms: {
    person: "Öğrenci",
    "person.plural": "Öğrenciler",
    "person.acc": "öğrenciyi",
    "person.gen": "öğrencinin",
    ...CLASSROOM,
  },
  setup: {
    label: "İşletmenin türü",
    kinds: [
      {
        value: "course",
        label: "Kurs",
        modules: without(
          ...COURSE_MODULES,
          "exams",
          "handover",
          "logbook",
          "routes"
        ),
        menu: courseMenu("assessment"),
      },
      {
        value: "crammer",
        label: "Dershane",
        modules: without(
          ...COURSE_MODULES,
          "assessment",
          "handover",
          "logbook",
          "routes"
        ),
        menu: courseMenu("exams"),
        terms: CLASS,
      },
      {
        value: "study",
        label: "Etüt merkezi",
        modules: without(...COURSE_MODULES, "assessment"),
        menu: courseMenu("flow", "exams"),
        terms: { logbook: "Ödev girişi" },
      },
    ],
  },
});

const SITE = define({
  roles: ["owner", "tenant"],
  unitKinds: ["apartment", "block", "storage"],
  assembly: "share",
  modules: without(
    "program",
    "schedule",
    "attendance",
    "leads",
    "commission",
    "handover",
    "logbook",
    "routes",
    "assessment",
    "exams",
    "equipment",
    "match",
    "term"
  ),
  menu: [
    "today",
    "units",
    "people",
    "enrollments",
    "dues",
    "cash",
    "requests",
    "visitors",
    "meetings",
    "contracts",
    "services",
    "staff",
    "reports",
  ],
  terms: {
    person: "Sakin",
    "person.plural": "Sakinler",
    "person.acc": "sakini",
    "person.gen": "sakinin",
    unit: "Daire",
    "unit.plural": "Daireler",
    "unit.acc": "daireyi",
    company: "Site",
    enrollment: "Aidat tanımı",
    "enrollment.plural": "Aidat tanımları",
    "enrollment.acc": "aidat tanımını",
    "enrollment.gen": "aidat tanımının",
    account: "Ödeyen",
    "account.plural": "Ödeyenler",
    "account.acc": "ödeyeni",
    "account.gen": "ödeyenin",
    notice: "İhtar",
    staff: "Görevli",
    "staff.plural": "Görevliler",
    "staff.acc": "görevliyi",
    partner: "Firma",
    "partner.plural": "Firmalar",
    "partner.acc": "firmayı",
    partnerScope: "Firmanın üstlendikleri",
  },
});

const SPORT = define({
  roles: ["member", "athlete", "guardian"],
  unitKinds: ["hall", "field", "storage"],
  modules: without(
    "handover",
    "logbook",
    "routes",
    "assessment",
    "exams",
    "facility",
    "fund",
    "term"
  ),
  menu: [
    "today",
    "gate",
    "people",
    "enrollments",
    "schedule",
    "attendance",
    "groups",
    "matches",
    "equipment",
    "units",
    "leads",
    "dues",
    "cash",
    "services",
    "staff",
    "contracts",
    "meetings",
    "reports",
  ],
  terms: {
    company: "Kulüp",
    enrollment: "Üyelik",
    "enrollment.plural": "Üyelikler",
    "enrollment.acc": "üyeliği",
    "enrollment.gen": "üyeliğin",
    unit: "Tesis",
    "unit.plural": "Tesisler",
    "unit.acc": "tesisi",
    dues: "Aidat ve tahsilat",
    entitlement: "Giriş hakkı",
    staff: "Antrenör",
    "staff.plural": "Antrenörler",
    "staff.acc": "antrenörü",
  },
  setup: {
    label: "İşletmenin türü",
    kinds: [
      {
        value: "club",
        label: "Spor kulübü",
        terms: {
          group: "Takım",
          "group.plural": "Takımlar",
          "group.acc": "takımı",
          "group.gen": "takımın",
          "group.dat": "takıma",
          "group.abl": "takımdan",
          person: "Sporcu",
          "person.plural": "Sporcular ve üyeler",
          "person.acc": "sporcuyu",
          "person.gen": "sporcunun",
          period: "Sezon",
          "period.plural": "Sezonlar",
          "period.acc": "sezonu",
          "period.gen": "sezonun",
          level: "Kategori",
          "level.plural": "Kategoriler",
          "level.acc": "kategoriyi",
          lesson: "Antrenman",
          "lesson.plural": "Antrenmanlar",
          "lesson.acc": "antrenmanı",
          "lesson.gen": "antrenmanın",
          schedule: "Antrenmanlar",
        },
      },
      {
        value: "gym",
        label: "Spor salonu",
        start: "gate",
        terms: {
          company: "Salon",
          group: "Grup dersi",
          "group.plural": "Grup dersleri",
          "group.acc": "grup dersini",
          "group.gen": "grup dersinin",
          "group.dat": "grup dersine",
          "group.abl": "grup dersinden",
          schedule: "Dersler",
        },
      },
    ],
  },
});

/** Every program and kind of business by a name of its own. */
const FACES = {
  nursery: NURSERY,
  course: COURSES.forKind("course"),
  crammer: COURSES.forKind("crammer"),
  study: COURSES.forKind("study"),
  site: SITE,
  club: SPORT.forKind("club"),
  gym: SPORT.forKind("gym"),
} as const satisfies Readonly<Record<string, ProgramFace>>;

export { COURSES, FACES, NURSERY, SITE, SPORT, WHOLE };

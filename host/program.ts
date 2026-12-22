import { defineMembershipProgram } from "@handijitcom/engine-membership-courses-and-dues";

/** The host's program: every module of the engine on, with a choice at the first start. */
export const PROGRAM = defineMembershipProgram({
  id: "engine-membership-courses-and-dues-host",
  name: "Han Dijit Üyelik",
  glyph: "program-frame",
  roles: ["student", "guardian", "owner", "tenant"],
  personMark: "öğrenci",
  personFields: {
    school: { kind: "text", label: "Okulu", maxLength: 120 },
    allergies: { kind: "text", label: "Alerjisi", maxLength: 300 },
  },
  unitKinds: ["classroom", "hall", "block", "apartment"],
  terms: {
    person: "Öğrenci",
    "person.plural": "Öğrenciler",
    "person.acc": "öğrenciyi",
    "person.gen": "öğrencinin",
  },
  setup: {
    label: "İşletmenin türü",
    kinds: [
      {
        value: "course",
        label: "Kurs",
        description: "Gruplar, dönemler ve seviyeler.",
      },
      {
        value: "site",
        label: "Site yönetimi",
        description: "Daireler, malikler ve kiracılar.",
        menu: [
          "today",
          "units",
          "people",
          "enrollments",
          "dues",
          "cash",
          "services",
          "staff",
          "reports",
        ],
        modules: [
          "core",
          "party",
          "staff",
          "catalog",
          "units",
          "messaging",
          "attachments",
          "enrollment",
          "billing",
          "treasury",
          "outputs",
          "dashboard",
          "transfer",
          "sample",
          "shell",
        ],
        terms: {
          person: "Sakin",
          "person.plural": "Sakinler",
          "person.acc": "sakini",
          "person.gen": "sakinin",
          unit: "Daire",
          "unit.plural": "Daireler",
          "unit.acc": "daireyi",
          notice: "İhtar",
        },
      },
    ],
  },
});

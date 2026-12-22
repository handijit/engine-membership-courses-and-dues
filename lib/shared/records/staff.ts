import { SKILL_FIELDS, STAFF_FIELDS } from "@handijitcom/domain-employee";
import { defineRecord } from "@handijitcom/engine-kit";

import { activeFilter } from "./common";

/** Personel (`staff.employee`): domain-employee's card and its branches. */
const EMPLOYEE = defineRecord({
  id: "employee",
  module: "staff",
  class: "main",
  channel: "staff.employee",
  terms: { one: "staff", many: "staff.plural" },
  fields: {
    name: STAFF_FIELDS.name,
    title: { ...STAFF_FIELDS.title, label: "Unvan", required: true },
    phone: STAFF_FIELDS.phone,
    skills: { ...STAFF_FIELDS.skills, label: { term: "skill.plural" } },
    hired_on: STAFF_FIELDS.hired_on,
    left_on: STAFF_FIELDS.left_on,
    active: STAFF_FIELDS.active,
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "title", sortable: false },
      { field: "skills", sortable: false, priority: 1 },
      { field: "phone", sortable: false, priority: 2 },
      { field: "active", sortable: false, priority: 3 },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [{ ...activeFilter, label: "Çalışıyor" }],
  },
  import: {
    key: "name",
    headers: {
      name: [
        "personel",
        "eğitmen",
        "öğretmen",
        "antrenör",
        "görevli",
        "ad soyad",
      ],
      title: ["unvan", "görev"],
      phone: ["telefon", "cep"],
      hired_on: ["işe giriş", "başlama tarihi"],
    },
  },
  export: {
    columns: ["name", "title", "phone", "hired_on", "left_on", "active"],
  },
  print: false,
});

/** Branş (`staff.skill`): what the staff teach and the groups are of. */
const SKILL = defineRecord({
  id: "skill",
  module: "staff",
  class: "main",
  channel: "staff.skill",
  terms: { one: "skill", many: "skill.plural" },
  fields: { name: SKILL_FIELDS.name, active: SKILL_FIELDS.active },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "active", sortable: false }],
    defaultSort: { field: "name", direction: "asc" },
    filters: [activeFilter],
  },
  import: false,
  export: false,
  print: false,
});

export { EMPLOYEE, SKILL };

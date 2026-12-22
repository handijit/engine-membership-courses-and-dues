/**
 * The engine's modules (engine document section 2) in their order. A program has a module or it
 * does not, fixed when it is built (or by the kind chosen at its first start); nothing in the
 * program switches one.
 */
const MODULE_LIST = [
  "core",
  "party",
  "staff",
  "catalog",
  "units",
  "messaging",
  "attachments",
  "program",
  "enrollment",
  "schedule",
  "attendance",
  "leads",
  "commission",
  "gate",
  "handover",
  "logbook",
  "routes",
  "assessment",
  "exams",
  "equipment",
  "match",
  "board",
  "facility",
  "contracts",
  "billing",
  "treasury",
  "allocation",
  "fund",
  "term",
  "outputs",
  "dashboard",
  "transfer",
  "sample",
  "shell",
] as const;

type MembershipModule = (typeof MODULE_LIST)[number];

/** The modules every program has (section 1.1): a sector's list without one does not start. */
const BASE_MODULES: readonly MembershipModule[] = Object.freeze(
  MODULE_LIST.filter(
    (module) =>
      ![
        "program",
        "schedule",
        "attendance",
        "leads",
        "commission",
        "gate",
        "handover",
        "logbook",
        "routes",
        "assessment",
        "exams",
        "equipment",
        "match",
        "board",
        "facility",
        "contracts",
        "allocation",
        "fund",
        "term",
      ].includes(module)
  )
);

/** The module a module needs: a program that has the first must have the second. */
const MODULE_NEEDS: Readonly<Record<string, string>> = Object.freeze({
  party: "core",
  staff: "party",
  catalog: "core",
  units: "party",
  messaging: "party",
  attachments: "party",
  program: "catalog",
  enrollment: "catalog",
  schedule: "program",
  attendance: "schedule",
  leads: "attendance",
  commission: "attendance",
  gate: "enrollment",
  handover: "attendance",
  logbook: "program",
  routes: "handover",
  assessment: "program",
  exams: "program",
  equipment: "party",
  match: "program",
  board: "units",
  facility: "units",
  contracts: "billing",
  billing: "enrollment",
  treasury: "billing",
  allocation: "units",
  fund: "allocation",
  term: "attendance",
  outputs: "core",
  dashboard: "core",
  transfer: "party",
});

export type { MembershipModule };
export { BASE_MODULES, MODULE_LIST, MODULE_NEEDS };

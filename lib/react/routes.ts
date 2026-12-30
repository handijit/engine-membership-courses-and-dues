import type { SettingsSectionId } from "@handijitcom/app-kit/react";

type PeopleTab =
  "active" | "debtors" | "missing" | "passive" | "all" | "document-kinds";
type UnitsTab = "debtors" | "rented" | "empty" | "all";
type GroupsTab = "open" | "planned" | "closed" | "all" | "periods" | "levels";
type DuesTab =
  "due" | "overdue" | "owing" | "all" | "families" | "legal" | "rules";
type CashTab =
  | "expenses"
  | "unshared"
  | "shared"
  | "budget"
  | "deposits"
  | "funds"
  | "moves"
  | "days"
  | "accounts"
  | "categories"
  | "keys";
type InvoicesTab = "drafts" | "missing" | "all";
type BankTab = "waiting" | "matched" | "ignored" | "all";
type ServicesTab = "active" | "all" | "discounts" | "items";
type LeadsTab =
  "new" | "contacted" | "trial" | "lost" | "all" | "queue" | "rules";
type GateTab = "desk" | "today" | "refused" | "all" | "rules";
type FlowTab =
  "expected" | "late" | "arrived" | "picked_up" | "absent" | "routes" | "rules";
type EquipmentTab = "out" | "collect" | "all" | "items";
type MatchesTab = "planned" | "played" | "all";
type MeetingsTab = "planned" | "done" | "resolutions" | "rules";
type FacilityTab =
  "open" | "assigned" | "closed" | "all" | "due" | "plans" | "kinds";
type PartnersTab = "active" | "ending" | "ended" | "all";
type ExamsTab = "current" | "all" | "rules";
type AssessmentTab = "cards" | "certificates" | "templates";
type VisitorsTab = "inside" | "today" | "all";
type AttendanceTab = "today" | "unclosed" | "all" | "makeups" | "rules";
type EnrollmentsTab =
  "active" | "ending" | "low" | "frozen" | "over" | "all" | "rules";
type StaffTab =
  "active" | "left" | "all" | "absences" | "skills" | "earnings" | "rules";

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  | { readonly view: "people"; readonly tab?: PeopleTab }
  | {
      readonly view: "person";
      readonly id: string;
      /** The page's tab (`summary`, `groups`, `account`, `documents`, or a later module's). */
      readonly tab?: string;
    }
  | { readonly view: "enrollments"; readonly tab?: EnrollmentsTab }
  | { readonly view: "enrollment"; readonly id: string }
  | {
      readonly view: "enroll";
      /** Who asked and now comes, or one with a card, and the group they come to. */
      readonly lead?: string;
      readonly contact?: string;
      readonly group?: string;
    }
  | { readonly view: "leads"; readonly tab?: LeadsTab }
  | { readonly view: "schedule" }
  | { readonly view: "attendance"; readonly tab?: AttendanceTab }
  | { readonly view: "lesson"; readonly id: string }
  | { readonly view: "sheet" }
  | { readonly view: "units"; readonly tab?: UnitsTab }
  | { readonly view: "unit"; readonly id: string; readonly tab?: string }
  | { readonly view: "groups"; readonly tab?: GroupsTab }
  | { readonly view: "term"; readonly period?: string }
  | { readonly view: "group"; readonly id: string; readonly tab?: string }
  | { readonly view: "flow"; readonly tab?: FlowTab }
  | { readonly view: "route"; readonly id: string; readonly tab?: string }
  | {
      readonly view: "logbook";
      readonly group?: string;
      readonly day?: string;
    }
  | { readonly view: "equipment"; readonly tab?: EquipmentTab }
  | { readonly view: "matches"; readonly tab?: MatchesTab }
  | { readonly view: "facility"; readonly tab?: FacilityTab }
  | { readonly view: "fault"; readonly id: string }
  | { readonly view: "contracts"; readonly tab?: PartnersTab }
  | { readonly view: "contract"; readonly id: string; readonly tab?: string }
  | { readonly view: "meetings"; readonly tab?: MeetingsTab }
  | { readonly view: "meeting"; readonly id: string; readonly tab?: string }
  /** The wizard that takes a meeting's attendance. */
  | { readonly view: "attendance-roll"; readonly id: string }
  | { readonly view: "match"; readonly id: string; readonly tab?: string }
  | { readonly view: "exams"; readonly tab?: ExamsTab }
  | { readonly view: "exam"; readonly id: string; readonly tab?: string }
  | { readonly view: "exam-questions"; readonly id: string }
  | { readonly view: "assessment"; readonly tab?: AssessmentTab }
  | {
      readonly view: "marks";
      readonly template?: string;
      readonly group?: string;
      readonly period?: string;
    }
  | { readonly view: "gate"; readonly tab?: GateTab }
  | { readonly view: "visitors"; readonly tab?: VisitorsTab }
  | { readonly view: "dues"; readonly tab?: DuesTab }
  | { readonly view: "account"; readonly id: string }
  | { readonly view: "dues-run" }
  | { readonly view: "late" }
  | { readonly view: "invoices"; readonly tab?: InvoicesTab }
  | { readonly view: "invoice"; readonly id: string }
  | { readonly view: "bank"; readonly tab?: BankTab }
  | { readonly view: "cash"; readonly tab?: CashTab }
  | { readonly view: "day-end" }
  | { readonly view: "share"; readonly expense?: string }
  | { readonly view: "meters" }
  | { readonly view: "budget"; readonly year?: string }
  | { readonly view: "fund"; readonly id: string }
  | { readonly view: "levy"; readonly fund?: string }
  | { readonly view: "services"; readonly tab?: ServicesTab }
  | { readonly view: "service"; readonly id: string }
  | { readonly view: "staff"; readonly tab?: StaffTab }
  | { readonly view: "earnings"; readonly month?: string }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  /** A page the sector adds (`SectorPage`). */
  | { readonly view: `sector:${string}`; readonly id?: string }
  | { readonly view: "settings"; readonly section?: SettingsSectionId };

/** The screens that are a form from the start: every button that opens one writes. */
const FORMS: ReadonlySet<string> = new Set<Route["view"]>([
  "attendance-roll",
  "day-end",
  "dues-run",
  "enroll",
  "import",
  "late",
  "levy",
  "share",
  "sheet",
  "term",
]);

/** Whether a page is a form, which a read-only program opens by no way. */
const isFormRoute = ({ view }: Route): boolean => FORMS.has(view);

export { isFormRoute };
export type {
  AssessmentTab,
  EquipmentTab,
  ExamsTab,
  AttendanceTab,
  BankTab,
  CashTab,
  DuesTab,
  EnrollmentsTab,
  FacilityTab,
  PartnersTab,
  FlowTab,
  GateTab,
  GroupsTab,
  InvoicesTab,
  LeadsTab,
  MatchesTab,
  MeetingsTab,
  PeopleTab,
  Route,
  ServicesTab,
  StaffTab,
  UnitsTab,
  VisitorsTab,
};

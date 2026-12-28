import type { MenuItemId } from "@handijitcom/engine-membership-courses-and-dues";
import type { ReactNode } from "react";
import {
  ArrowLeftRight,
  Award,
  BarChart,
  BoxSeam,
  Building,
  Calendar3,
  CardChecklist,
  CashCoin,
  FileEarmarkText,
  CheckSquare,
  ClipboardData,
  Collection,
  DoorOpen,
  Gear,
  House,
  JournalText,
  People,
  PersonBadge,
  PersonPlus,
  PersonWalking,
  Tags,
  Tools,
  Trophy,
  Journals,
  Wallet2,
} from "react-bootstrap-icons";

import type { Route } from "./routes";

type MenuItem = {
  readonly label: string;
  /** The engine's word it is called by, where a sector may say it its own way. */
  readonly term?: string;
  readonly route: Route;
  /** The other screens the item is current on (a record's page under its list). */
  readonly matches?: readonly Route["view"][];
  readonly icon: ReactNode;
};

/** Every item of the sidebar; the program's menu names those it has, in its order. */
const MENU: Readonly<Record<MenuItemId, MenuItem>> = {
  today: { label: "Bugün", route: { view: "today" }, icon: <House /> },
  people: {
    label: "Üyeler",
    term: "person.plural",
    route: { view: "people" },
    matches: ["person"],
    icon: <People />,
  },
  enrollments: {
    label: "Kayıtlar",
    term: "enrollment.plural",
    route: { view: "enrollments" },
    matches: ["enrollment", "enroll"],
    icon: <CardChecklist />,
  },
  leads: {
    label: "Adaylar",
    term: "lead.plural",
    route: { view: "leads" },
    icon: <PersonPlus />,
  },
  units: {
    label: "Yerler",
    term: "unit.plural",
    route: { view: "units" },
    matches: ["unit"],
    icon: <Building />,
  },
  schedule: {
    label: "Ders programı",
    term: "schedule",
    route: { view: "schedule" },
    icon: <Calendar3 />,
  },
  attendance: {
    label: "Yoklama",
    term: "attendance",
    route: { view: "attendance" },
    matches: ["lesson", "sheet"],
    icon: <CheckSquare />,
  },
  groups: {
    label: "Gruplar",
    term: "group.plural",
    route: { view: "groups" },
    matches: ["group"],
    icon: <Collection />,
  },
  flow: {
    label: "Günün akışı",
    term: "flow",
    route: { view: "flow" },
    matches: ["route"],
    icon: <ArrowLeftRight />,
  },
  logbook: {
    label: "Günlük kayıt",
    term: "logbook",
    route: { view: "logbook" },
    icon: <JournalText />,
  },
  assessment: {
    label: "Değerlendirme",
    term: "assessment",
    route: { view: "assessment" },
    matches: ["marks"],
    icon: <Award />,
  },
  exams: {
    label: "Denemeler",
    term: "exam.plural",
    route: { view: "exams" },
    matches: ["exam", "exam-questions"],
    icon: <ClipboardData />,
  },
  gate: {
    label: "Giriş",
    term: "gate",
    route: { view: "gate" },
    icon: <DoorOpen />,
  },
  visitors: {
    label: "Ziyaretçiler",
    term: "visitor.plural",
    route: { view: "visitors" },
    icon: <PersonWalking />,
  },
  matches: {
    label: "Maçlar",
    term: "match.plural",
    route: { view: "matches" },
    matches: ["match"],
    icon: <Trophy />,
  },
  meetings: {
    label: "Toplantılar ve kararlar",
    term: "meetings",
    route: { view: "meetings" },
    matches: ["meeting", "attendance-roll"],
    icon: <Journals />,
  },
  requests: {
    label: "Arıza ve bakım",
    term: "facility",
    route: { view: "facility" },
    matches: ["fault"],
    icon: <Tools />,
  },
  contracts: {
    label: "Sponsorlar",
    term: "partner.plural",
    route: { view: "contracts" },
    matches: ["contract"],
    icon: <FileEarmarkText />,
  },
  equipment: {
    label: "Malzeme",
    term: "equipment",
    route: { view: "equipment" },
    icon: <BoxSeam />,
  },
  dues: {
    label: "Borçlar ve tahsilat",
    term: "dues",
    route: { view: "dues" },
    matches: ["account", "dues-run", "late", "invoices", "invoice"],
    icon: <CashCoin />,
  },
  cash: {
    label: "Kasa ve giderler",
    term: "cash",
    route: { view: "cash" },
    matches: ["day-end", "bank", "budget"],
    icon: <Wallet2 />,
  },
  services: {
    label: "Hizmetler",
    term: "service.plural",
    route: { view: "services" },
    matches: ["service"],
    icon: <Tags />,
  },
  staff: {
    label: "Eğitmenler",
    term: "staff.plural",
    route: { view: "staff" },
    matches: ["earnings"],
    icon: <PersonBadge />,
  },
  reports: {
    label: "Raporlar",
    route: { view: "reports" },
    matches: ["report"],
    icon: <BarChart />,
  },
};

const SETTINGS_ITEM = {
  id: "settings",
  route: { view: "settings" } as Route,
  matches: ["import"] as const,
  icon: <Gear />,
};

export { MENU, SETTINGS_ITEM };

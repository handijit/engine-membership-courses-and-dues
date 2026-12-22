import type { MenuItemId } from "@handijitcom/engine-membership-courses-and-dues";
import type { ReactNode } from "react";
import {
  BarChart,
  Building,
  Collection,
  Gear,
  House,
  People,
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
    matches: ["person", "accounts", "account"],
    icon: <People />,
  },
  units: {
    label: "Yerler",
    term: "unit.plural",
    route: { view: "units" },
    matches: ["unit"],
    icon: <Building />,
  },
  groups: {
    label: "Gruplar",
    term: "group.plural",
    route: { view: "groups" },
    matches: ["group"],
    icon: <Collection />,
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
  matches: ["import", "service"] as const,
  icon: <Gear />,
};

export { MENU, SETTINGS_ITEM };

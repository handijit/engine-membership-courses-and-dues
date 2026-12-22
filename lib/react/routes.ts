import type { LICENSE_SECTION } from "@handijitcom/app-kit/program-react";

/** Ayarlar's sections. */
type SettingsSection =
  | "company"
  | "staff"
  | "units"
  | "services"
  | "revenue"
  | "discounts"
  | "periods"
  | "skills"
  | "documents"
  | "messages"
  | "import"
  | "sample"
  | "backup"
  | typeof LICENSE_SECTION;

type PeopleTab = "active" | "debtors" | "missing" | "passive" | "all";
type AccountsTab = "overdue" | "debtors" | "all";
type UnitsTab = "debtors" | "rented" | "empty" | "all";
type GroupsTab = "open" | "planned" | "closed" | "all";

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
  | { readonly view: "accounts"; readonly tab?: AccountsTab }
  | { readonly view: "account"; readonly id: string }
  | { readonly view: "units"; readonly tab?: UnitsTab }
  | { readonly view: "unit"; readonly id: string; readonly tab?: string }
  | { readonly view: "groups"; readonly tab?: GroupsTab }
  | { readonly view: "group"; readonly id: string; readonly tab?: string }
  | { readonly view: "service"; readonly id: string }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSection };

export type {
  AccountsTab,
  GroupsTab,
  PeopleTab,
  Route,
  SettingsSection,
  UnitsTab,
};

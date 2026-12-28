import type {
  GuidedTour,
  HelpArticle,
  HomeTile,
} from "@handijitcom/app-kit/react";
import type { MenuItemId } from "@handijitcom/engine-membership-courses-and-dues";
import { createContext, useContext } from "react";
import type { ReactNode } from "react";

import type { Call } from "./kit";
import type { Route } from "./routes";

/** A tab a sector or a later module adds to a record's page. */
type RecordTabSlot = {
  readonly id: string;
  readonly label: string;
  readonly render: (id: string) => ReactNode;
};

/** A page of the sector with its own place in the sidebar (`{ view: "sector:<id>", id }`). */
type SectorPage = {
  readonly id: string;
  readonly label: string;
  readonly icon: ReactNode;
  /** The engine's item it stands after; a page whose item the program has not is not shown. */
  readonly after: MenuItemId;
  /** What the general tour says of it. */
  readonly tour: string;
  /** Its list without an id, one of its records with one. */
  readonly render: (id: string | undefined) => ReactNode;
};

/** The day and the people the day's log shows. */
type LogbookSheet = {
  readonly day: string;
  readonly people: readonly string[];
  readonly onChanged: () => void;
};

/** A counted box of Bugün the sector adds: what it counts is read with the page's own. */
type HomeTileSlot = Pick<HomeTile, "id" | "label" | "tone"> & {
  /** As many as the screen it opens lists. */
  readonly countOf: (call: Call) => Promise<number>;
  readonly route: Route;
};

/** What is added to the engine's screens; a program that adds nothing gives none. */
type MembershipSlots = {
  /** Tabs of a person's page, before Hesap. */
  readonly personTabs?: readonly RecordTabSlot[];
  /** Tabs of a unit's page, after the engine's. */
  readonly unitTabs?: readonly RecordTabSlot[];
  /** Counted tiles of Bugün, after the engine's of the day's work and before those of money. */
  readonly homeTiles?: readonly HomeTileSlot[];
  /** What stands under the grid of the day's log; `onChanged` reads the grid again. */
  readonly logbook?: (sheet: LogbookSheet) => ReactNode;
  readonly pages?: readonly SectorPage[];
  /** A tour for each main task of the sector, after the engine's. */
  readonly tours?: readonly GuidedTour<Route>[];
  /** The help panel's articles of the sector's own tasks, after the engine's. */
  readonly help?: readonly HelpArticle<Route>[];
};

const SlotsContext = createContext<MembershipSlots>({});

/** The program's additions to the engine's screens. */
const useSlots = (): MembershipSlots => useContext(SlotsContext);

export type {
  HomeTileSlot,
  LogbookSheet,
  MembershipSlots,
  RecordTabSlot,
  SectorPage,
};
export { SlotsContext, useSlots };

import type { HomeTile } from "@handijitcom/app-kit/react";
import { createContext, useContext } from "react";
import type { ReactNode } from "react";

/** A tab a sector or a later module adds to a record's page. */
type RecordTabSlot = {
  readonly id: string;
  readonly label: string;
  readonly render: (id: string) => ReactNode;
};

/** What is added to the engine's screens; a program that adds nothing gives none. */
type MembershipSlots = {
  /** Tabs of a person's page, before Hesap. */
  readonly personTabs?: readonly RecordTabSlot[];
  /** Tabs of a unit's page, after the engine's. */
  readonly unitTabs?: readonly RecordTabSlot[];
  /** Counted tiles of Bugün, after the engine's. */
  readonly homeTiles?: readonly HomeTile[];
};

const SlotsContext = createContext<MembershipSlots>({});

/** The program's additions to the engine's screens. */
const useSlots = (): MembershipSlots => useContext(SlotsContext);

export type { MembershipSlots, RecordTabSlot };
export { SlotsContext, useSlots };

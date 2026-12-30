import type { ProgramBar } from "@handijitcom/app-kit/program-react";
import { BAR_FIGURES } from "@handijitcom/engine-membership-courses-and-dues";
import type {
  BarFigureId,
  ProgramFace,
} from "@handijitcom/engine-membership-courses-and-dues";

import type { Route } from "./routes";

/** The list a figure is of. */
const LISTS: Readonly<Record<BarFigureId, Route>> = {
  active: { view: "people", tab: "active" },
  ending: { view: "enrollments", tab: "ending" },
  lessons: { view: "attendance", tab: "today" },
  arrived: { view: "flow", tab: "arrived" },
  absent: { view: "flow", tab: "absent" },
  faults: { view: "facility", tab: "open" },
  receivable: { view: "dues", tab: "owing" },
  overdue: { view: "dues", tab: "overdue" },
  cash: { view: "cash", tab: "accounts" },
  bank: { view: "cash", tab: "accounts" },
};
/** The figures above none that wait for somebody. */
const WAITING: readonly BarFigureId[] = ["overdue", "faults"];

/** The figures under every page of a program, in its own words, each with the list it opens. */
const barOf = ({
  bar,
  term,
}: Pick<ProgramFace, "bar" | "term">): ProgramBar<Route> => ({
  items: bar.map((id) => ({
    id,
    label:
      id === "active"
        ? `Aktif ${term("person").toLocaleLowerCase("tr-TR")}`
        : term(`bar.${id}`),
    kind: BAR_FIGURES[id].kind,
    open: LISTS[id],
    isWarning: WAITING.includes(id),
  })),
  read: (run) => run("dashboard.bar"),
});

export { barOf };

import { formatDateTime } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton } from "../buttons";
import { ONE_LINE, name, reference, text } from "../columns";
import { attempt, textOf, today, useEngine, useOpen, useSaid } from "../kit";
import type { Filters, Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { VisitorsTab } from "../routes";

const FIELDS = ["name", "unit", "contact", "plate", "relation"] as const;

const time = (key: string, label: string) => ({
  key,
  label,
  className: ONE_LINE,
  render: (row: Row) => {
    const at = textOf(row, key);
    return at === null ? "–" : formatDateTime(at);
  },
});

/** Ziyaretçiler: who came to which flat, with their plate, and when they left. */
const VisitorsPage = ({
  tab = "inside",
}: {
  readonly tab?: VisitorsTab;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const open = useOpen();
  const said = useSaid();
  const [revision, setRevision] = useState(0);
  const again = (): void => setRevision((round) => round + 1);
  const visitors = (
    id: VisitorsTab,
    label: string,
    empty: string,
    filters: Filters
  ) =>
    listTab({
      id,
      label,
      empty,
      filters,
      source: "gate.visitor",
      record: "visitor",
      fields: FIELDS,
      placeholder: "Ad ya da plaka",
      add: { label: `Yeni ${lower("visitor")}` },
      columns: [
        name(),
        reference("unit", term("unit"), (unit) => open("unit", unit)),
        reference("contact", "Kime geldi", (person) => open("person", person)),
        text("plate", "Araç plakası"),
        text("relation", "Neden geldi"),
        time("entered_at", "Giriş"),
        time("left_at", "Çıkış"),
        {
          key: "act",
          srLabel: "İşlemler",
          align: "end" as const,
          render: (row: Row) =>
            row["inside"] === true ? (
              <RowButton
                label="Çıktı"
                onClick={() =>
                  attempt(async () => {
                    await call("gate.visitor.leave", { visitor: row.id });
                    again();
                    await said(`${textOf(row, "name") ?? ""} çıktı.`, again);
                  })
                }
              />
            ) : null,
        },
      ],
    });
  return (
    <ListScreen
      title={term("visitor.plural")}
      activeId={tab}
      routeOf={(id) => ({ view: "visitors", tab: id as VisitorsTab })}
      revision={revision}
      testId="visitors"
      tabs={[
        visitors("inside", "İçeride", "İçeride ziyaretçi yok.", {
          inside: true,
        }),
        visitors("today", "Bugün", "Bugün gelen ziyaretçi yok.", {
          day: { from: today(), to: today() },
        }),
        visitors("all", "Tümü", "Henüz ziyaretçi yazılmamış.", {}),
      ]}
    />
  );
};

export { VisitorsPage };

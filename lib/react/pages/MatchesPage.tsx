import type { ReactElement } from "react";

import {
  count,
  day,
  long,
  money,
  name,
  reference,
  text,
  yesNo,
} from "../columns";
import { useEngine, useOpen, useOption } from "../kit";
import { ListScreen, listTab } from "../list";
import type { MatchesTab } from "../routes";

const NEW = [
  "opponent",
  "group",
  "date",
  "time",
  "venue",
  "away",
  "budget",
] as const;

/** Maçlar: those to come, the nearest first, then those played. */
const MatchesPage = ({
  tab = "planned",
}: {
  readonly tab?: MatchesTab;
}): ReactElement => {
  const { lower, term } = useEngine();
  const open = useOpen();
  const optionOf = useOption();
  const matches = (id: MatchesTab, label: string, empty: string) =>
    listTab({
      id,
      label,
      empty,
      record: "match",
      // A new one is to come: how it ended is written on its page.
      fields: NEW,
      source: {
        channel: "match.match:list",
        input: {
          sort: {
            field: "date",
            direction: id === "planned" ? "asc" : "desc",
          },
          ...(id === "all" ? {} : { filters: { status: [id] } }),
        },
      },
      placeholder: "Rakip ya da yer",
      onOpen: (row) => open("match", row.id)?.(),
      add: {
        label: `Yeni ${lower("match")}`,
        onSaved: (match) => open("match", match)?.(),
      },
      columns: [
        day("date", "Tarih"),
        text("time", "Saat"),
        long(name("Rakip", "opponent")),
        long(
          reference("group", term("group"), (group) => open("group", group))
        ),
        long(text("venue", "Yer")),
        count("squad_count", "Kadro"),
        ...(id === "planned" ? [] : [text("result", "Sonuç")]),
        money("budget", "Bütçe"),
        money("spent", "Harcanan"),
        yesNo("away", "Deplasman"),
        ...(id === "all"
          ? [
              {
                key: "status",
                label: "Durum",
                render: (row: Readonly<Record<string, unknown>>) =>
                  optionOf("match", "status", row["status"]),
              },
            ]
          : []),
      ],
    });
  return (
    <ListScreen
      title={term("match.plural")}
      activeId={tab}
      routeOf={(id) => ({ view: "matches", tab: id as MatchesTab })}
      testId="matches"
      tabs={[
        matches("planned", "Yaklaşan", "Yaklaşan maç yok."),
        matches("played", "Oynandı", "Oynanmış maç yok."),
        matches("all", "Tümü", "Henüz maç eklenmemiş."),
      ]}
    />
  );
};

export { MatchesPage };

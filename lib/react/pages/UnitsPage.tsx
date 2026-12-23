import { HELD_KINDS } from "@handijitcom/engine-membership-courses-and-dues";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { badge, balance, count, name, text } from "../columns";
import { useEngine, useOption, useScreenNavigation } from "../kit";
import type { Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { UnitsTab } from "../routes";

const STATES: readonly {
  readonly id: UnitsTab;
  readonly label: string;
  readonly filters: Readonly<Record<string, unknown>>;
  readonly empty?: string;
}[] = [
  {
    id: "debtors",
    label: "Borçlu",
    filters: { owed: { from: 1 } },
    empty: "Borçlu yok.",
  },
  {
    id: "rented",
    label: "Kiracılı",
    filters: { holding: ["rented"] },
    empty: "Kiracılı yok.",
  },
  {
    id: "empty",
    label: "Boş",
    filters: { holding: ["empty"] },
    empty: "Boş yok.",
  },
  { id: "all", label: "Tümü", filters: {} },
];

const HOLDING_TONES: Readonly<Record<string, StatusTone>> = {
  rented: "info",
  owned: "info",
  empty: "neutral",
};

/** The fields a new place is asked for; a flat's share and people are asked where flats are. */
const newFields = (isHeld: boolean): readonly string[] => [
  "name",
  "kind",
  "parent",
  "capacity",
  ...(isHeld ? ["land_share", "gross_m2", "people_count"] : []),
];

/** Whether the program has places someone owns or lives in. */
const useHasFlats = (): boolean => {
  const { recordOf } = useEngine();
  const kind = recordOf("unit")?.fields["kind"];
  return (
    kind !== undefined &&
    "options" in kind &&
    kind.options.some(({ value }) => HELD_KINDS.includes(value))
  );
};

/** Daireler, derslikler, salonlar: the places, and of a flat who holds it and what it owes. */
const UnitsPage = ({
  tab = "all",
}: {
  readonly tab?: UnitsTab;
}): ReactElement => {
  const { lower, term } = useEngine();
  const navigation = useScreenNavigation();
  const optionOf = useOption();
  const hasFlats = useHasFlats();
  const states = hasFlats ? STATES : STATES.slice(-1);
  return (
    <ListScreen
      title={term("unit.plural")}
      activeId={tab}
      routeOf={(id) => ({ view: "units", tab: id as UnitsTab })}
      testId="units"
      tabs={states.map(({ id, label, filters, empty }) =>
        listTab({
          id,
          label,
          filters,
          source: "units.unit",
          record: "unit",
          fields: newFields(hasFlats),
          noun: "kayıt",
          ...(hasFlats
            ? { placeholder: `${term("apartment")}, ad ya da telefon` }
            : {}),
          empty: empty ?? `Henüz ${lower("unit")} yok.`,
          ...(empty === undefined
            ? {
                emptyHint:
                  "Tek tek ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.",
              }
            : {}),
          onOpen: (row: Row) =>
            navigation.navigate({ view: "unit", id: row.id }),
          add: {
            label: `Yeni ${lower("unit")}`,
            onSaved: (unit) => navigation.navigate({ view: "unit", id: unit }),
          },
          columns: [
            name(term("unit"), "path"),
            {
              key: "kind",
              label: "Tür",
              render: (row) => optionOf("unit", "kind", row["kind"]),
            },
            ...(hasFlats
              ? [
                  text("owner", "Malik"),
                  text("occupant", "Oturan"),
                  badge("holding", "Durum", HOLDING_TONES, (value) =>
                    optionOf("unit", "holding", value)
                  ),
                  balance("owed"),
                ]
              : [count("capacity", "Kapasite")]),
          ],
        })
      )}
    />
  );
};

export { UnitsPage, useHasFlats };

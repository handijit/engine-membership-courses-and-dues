import { useTabState } from "@handijitcom/app-kit/react";
import {
  hasFlatDues,
  hasFlats,
  HELD_KINDS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { readAll, useLoad } from "@handijitcom/app-kit/program-react";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useCardCells } from "../cells";
import {
  badge,
  balance,
  count,
  day,
  long,
  money,
  name,
  phone,
  text,
} from "../columns";
import { textOf, useEngine, useOption, useScreenNavigation } from "../kit";
import type { Filters, Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { UnitsTab } from "../routes";

const STATES: readonly {
  readonly id: UnitsTab;
  readonly label: string;
  readonly filters: Filters;
  readonly empty?: string;
}[] = [
  { id: "all", label: "Tümü", filters: {} },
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
];

/** What only a flat has (the record's own rule). */
const FLAT_FIELDS: ReadonlySet<string> = new Set([
  "land_share",
  "people_count",
]);

const HOLDING_TONES: Readonly<Record<string, StatusTone>> = {
  rented: "info",
  owned: "info",
  empty: "neutral",
};

/** The fields a new place is asked for: a flat's share and people, or how many a room holds. */
const newFields = (isHeld: boolean): readonly string[] => [
  "name",
  "kind",
  "parent",
  ...(isHeld ? ["land_share", "gross_m2", "people_count"] : ["capacity"]),
];

/** Whether the program has places someone owns or lives in. */
const useHasFlats = (): boolean => hasFlats(useEngine().profile);
/** Whether dues are flats' alone (`hasFlatDues`): they start in the one window for flats. */
const useHasFlatDues = (): boolean => hasFlatDues(useEngine().profile);

/** Daireler, derslikler, salonlar: the places, and of a flat who holds it and what it owes. */
const UnitsPage = ({
  tab = "all",
}: {
  readonly tab?: UnitsTab;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useScreenNavigation();
  const optionOf = useOption();
  const isHeld = useHasFlats();
  const [block, setBlock] = useTabState("block", "");
  const [revision, setRevision] = useState(0);
  const cardCell = useCardCells("contact", () =>
    setRevision((round) => round + 1)
  );
  const blocks = useLoad(
    () =>
      isHeld
        ? readAll<Row>(call, "units.unit:list", {
            filters: { kind: ["block"] },
          })
        : Promise.resolve([]),
    []
  );
  const states = isHeld ? STATES : STATES.slice(0, 1);
  return (
    <ListScreen
      title={term("unit.plural")}
      activeId={tab}
      routeOf={(id) => ({ view: "units", tab: id as UnitsTab })}
      testId="units"
      revision={revision}
      narrow={{
        label: optionOf("unit", "kind", "block"),
        all: "Bütün bloklar",
        options: (blocks.data ?? []).map((row) => ({
          id: row.id,
          name: textOf(row, "path") ?? "",
        })),
        value: block,
        onChange: setBlock,
      }}
      tabs={states.map(({ id, label, filters, empty }) =>
        listTab({
          id,
          label,
          filters: { ...filters, ...(block === "" ? {} : { parent: [block] }) },
          source: "units.unit",
          record: "unit",
          fields: newFields(isHeld),
          ...(isHeld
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
          // A share and its people are a flat's: a block or a store has none to type.
          isOpen: (row: Row, field: string) =>
            !FLAT_FIELDS.has(field) || HELD_KINDS.includes(String(row["kind"])),
          add: {
            label: `Yeni ${lower("unit")}`,
            onSaved: (unit) => navigation.navigate({ view: "unit", id: unit }),
          },
          columns: [
            name(term("unit"), "path"),
            ...(isHeld
              ? [
                  long(text("occupant", "Oturan")),
                  long(text("owner", "Malik")),
                  money("dues", "Aidat"),
                  balance("owed"),
                  badge("holding", "Durum", HOLDING_TONES, (value) =>
                    optionOf("unit", "holding", value)
                  ),
                  {
                    ...phone(),
                    ...cardCell<Row>("phone", {
                      of: (row) => textOf(row, "occupant_contact"),
                      value: (row) => row["phone"],
                    }),
                  },
                  day("last_payment", "Son tahsilat"),
                  count("people_count", "Kişi sayısı"),
                  count("land_share", "Arsa payı"),
                ]
              : [count("capacity", "Kapasite")]),
            {
              key: "kind",
              label: "Tür",
              render: (row) => optionOf("unit", "kind", row["kind"]),
            },
          ],
        })
      )}
    />
  );
};

export { UnitsPage, useHasFlatDues, useHasFlats };

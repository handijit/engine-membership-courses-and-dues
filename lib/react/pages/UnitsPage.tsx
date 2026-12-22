import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  formatBalance,
  ListPage,
  useNavigation,
} from "@handijitcom/app-kit/react";
import { HELD_KINDS } from "@handijitcom/engine-membership-courses-and-dues";
import { DataTable, StatusBadge } from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  countText,
  LIST_LIMIT,
  numberOf,
  textOf,
  useEngine,
  useOption,
} from "../kit";
import type { Page, Row } from "../kit";
import type { Route, UnitsTab } from "../routes";

const TABS: readonly {
  readonly id: UnitsTab;
  readonly label: string;
  readonly filters: Readonly<Record<string, unknown>>;
}[] = [
  { id: "debtors", label: "Borçlu", filters: { owed: { from: 1 } } },
  { id: "rented", label: "Kiracılı", filters: { holding: ["rented"] } },
  { id: "empty", label: "Boş", filters: { holding: ["empty"] } },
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
  const { call, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const optionOf = useOption();
  const hasFlats = useHasFlats();
  const [search, setSearch] = useState("");
  const [isAdding, setAdding] = useState(false);
  const counts = useLoad(
    () =>
      hasFlats
        ? Promise.all(
            TABS.map(({ filters }) =>
              call<Page>("units.unit:list", { filters, limit: 1 })
            )
          ).then((pages) => pages.map(({ total }) => total))
        : Promise.resolve([]),
    []
  );
  const list = useLoad(
    () =>
      call<Page>("units.unit:list", {
        filters: TABS.find(({ id }) => id === tab)?.filters ?? {},
        limit: LIST_LIMIT,
        ...(search === "" ? {} : { search }),
      }),
    [tab, search]
  );
  const add = {
    label: `Yeni ${lower("unit")}`,
    onClick: () => setAdding(true),
  };
  return (
    <>
      <ListPage
        title={term("unit.plural")}
        primaryAction={add}
        {...(hasFlats
          ? {
              tabs: {
                items: TABS.map(({ id, label }, index) => ({
                  id,
                  label,
                  count: counts.data?.[index] ?? null,
                })),
                activeId: tab,
                onChange: (id: string) => {
                  setSearch("");
                  navigation.replace({ view: "units", tab: id as UnitsTab });
                },
              },
            }
          : {})}
        search={{ value: search, onChange: setSearch, placeholder: "Ad" }}
        footer={{ count: countText(list.data, lower("unit")) }}
        isLoading={list.isLoading && list.data === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.data?.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={
          tab === "all"
            ? {
                title: `Henüz ${lower("unit")} yok.`,
                description:
                  "Tek tek ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.",
                action: add,
              }
            : {
                title:
                  tab === "debtors"
                    ? "Borçlu yok."
                    : tab === "rented"
                      ? "Kiracılı yok."
                      : "Boş yok.",
              }
        }
        testId="units"
      >
        <DataTable<Row>
          label={term("unit.plural")}
          rows={list.data?.rows ?? []}
          getRowKey={(row) => row.id}
          onRowActivate={(row) =>
            navigation.navigate({ view: "unit", id: row.id })
          }
          columns={[
            {
              key: "path",
              label: term("unit"),
              isAlwaysVisible: true,
              render: (row) => textOf(row, "path"),
            },
            {
              key: "kind",
              label: "Tür",
              render: (row) => optionOf("unit", "kind", row["kind"]),
            },
            ...(hasFlats
              ? [
                  {
                    key: "owner",
                    label: "Malik",
                    render: (row: Row) => textOf(row, "owner") ?? "–",
                  },
                  {
                    key: "occupant",
                    label: "Oturan",
                    render: (row: Row) => textOf(row, "occupant") ?? "–",
                  },
                  {
                    key: "holding",
                    label: "Durum",
                    render: (row: Row) => {
                      const holding = textOf(row, "holding");
                      return holding === null ? (
                        "–"
                      ) : (
                        <StatusBadge tone={HOLDING_TONES[holding] ?? "neutral"}>
                          {optionOf("unit", "holding", holding)}
                        </StatusBadge>
                      );
                    },
                  },
                  {
                    key: "owed",
                    label: "Hesap",
                    isNumeric: true,
                    render: (row: Row) =>
                      formatBalance(numberOf(row, "owed") ?? 0),
                  },
                ]
              : [
                  {
                    key: "capacity",
                    label: "Kapasite",
                    isNumeric: true,
                    render: (row: Row) => numberOf(row, "capacity") ?? "–",
                  },
                ]),
          ]}
        />
      </ListPage>
      {isAdding && (
        <ProgramRecordDialog
          record="unit"
          fields={newFields(hasFlats)}
          title={add.label}
          onClose={() => setAdding(false)}
          onSaved={(row) =>
            navigation.navigate({ view: "unit", id: String(row.id) })
          }
        />
      )}
    </>
  );
};

export { newFields, UnitsPage, useHasFlats };

import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  formatBalance,
  ListPage,
  Reference,
  useNavigation,
} from "@handijitcom/app-kit/react";
import { activePeople } from "@handijitcom/engine-membership-courses-and-dues";
import { DataTable, formatPhone, StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { NewPersonDialog } from "../dialogs/person";
import {
  countText,
  LIST_LIMIT,
  numberOf,
  textOf,
  useEngine,
  useOpen,
  useOption,
} from "../kit";
import type { Page, Row } from "../kit";
import type { PeopleTab, Route } from "../routes";

const TABS: readonly {
  readonly id: PeopleTab;
  readonly label: string;
  readonly filters: object;
}[] = [
  // Read with `activePeople`, as the tile of Bugün counts them.
  { id: "active", label: "Aktif", filters: {} },
  { id: "debtors", label: "Borçlu", filters: { debtor: true } },
  {
    id: "missing",
    label: "Belgesi eksik",
    filters: { missing: true, status: ["active"] },
  },
  { id: "passive", label: "Ayrılan", filters: { status: ["passive"] } },
  { id: "all", label: "Tümü", filters: {} },
];

const EMPTY: Readonly<Record<PeopleTab, string>> = {
  active: "Aktif kayıt yok.",
  debtors: "Borçlu yok.",
  missing: "Belgesi eksik olan yok.",
  passive: "Ayrılan yok.",
  all: "Henüz kayıt yok.",
};

/** Öğrenciler, üyeler, sakinler: everyone the business has a card of. */
const PeoplePage = ({
  tab = "active",
}: {
  readonly tab?: PeopleTab;
}): ReactElement => {
  const { call, has, lower, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const optionOf = useOption();
  const [search, setSearch] = useState("");
  const [isAdding, setAdding] = useState(false);
  const filtersOf = (id: PeopleTab): object =>
    id === "active"
      ? activePeople(profile.roles)
      : (TABS.find((each) => each.id === id)?.filters ?? {});
  const counts = useLoad(
    () =>
      Promise.all(
        TABS.map(({ id }) =>
          call<Page>("party.contact:list", { filters: filtersOf(id), limit: 1 })
        )
      ).then((pages) => pages.map(({ total }) => total)),
    []
  );
  const list = useLoad(
    () =>
      call<Page>("party.contact:list", {
        filters: filtersOf(tab),
        limit: LIST_LIMIT,
        ...(search === "" ? {} : { search }),
      }),
    [tab, search]
  );
  const add = {
    label: `Yeni ${lower("person")}`,
    onClick: () => setAdding(true),
  };
  const hasGroups = has("program");
  return (
    <>
      <ListPage
        title={term("person.plural")}
        primaryAction={add}
        tabs={{
          items: TABS.map(({ id, label }, index) => ({
            id,
            label,
            count: counts.data?.[index] ?? null,
          })),
          activeId: tab,
          onChange: (id) => {
            setSearch("");
            navigation.replace({ view: "people", tab: id as PeopleTab });
          },
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ad ya da telefon",
        }}
        moreActions={[
          {
            id: "accounts",
            label: `${term("account.plural")} ve borçlar`,
            onSelect: () => navigation.navigate({ view: "accounts" }),
          },
        ]}
        footer={{ count: countText(list.data, lower("person")) }}
        isLoading={list.isLoading && list.data === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.data?.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={
          tab === "active" || tab === "all"
            ? {
                title: EMPTY[tab],
                description:
                  "Tek tek ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.",
                action: add,
              }
            : { title: EMPTY[tab] }
        }
        testId="people"
      >
        <DataTable<Row>
          label={term("person.plural")}
          rows={list.data?.rows ?? []}
          getRowKey={(row) => row.id}
          onRowActivate={(row) =>
            navigation.navigate({ view: "person", id: row.id })
          }
          columns={[
            {
              key: "name",
              label: "Ad",
              isAlwaysVisible: true,
              render: (row) => textOf(row, "name"),
            },
            ...(profile.roles.length > 1
              ? [
                  {
                    key: "role",
                    label: "Rolü",
                    render: (row: Row) =>
                      optionOf("contact", "role", row["role"]) || "–",
                  },
                ]
              : []),
            hasGroups
              ? {
                  key: "group",
                  label: term("group"),
                  render: (row: Row) => {
                    const name = textOf(row, "group_name");
                    return name === null ? (
                      "–"
                    ) : (
                      <Reference
                        text={name}
                        onOpen={open("group", textOf(row, "group"))}
                      />
                    );
                  },
                }
              : {
                  key: "units",
                  label: term("unit"),
                  render: (row: Row) => textOf(row, "units") ?? "–",
                },
            {
              key: "phone",
              label: "Telefon",
              render: (row) => {
                const phone = textOf(row, "phone");
                return phone === null ? "–" : formatPhone(phone);
              },
            },
            {
              key: "documents",
              label: "Belgeler",
              render: (row) =>
                row["is_missing_document"] === true ? (
                  <StatusBadge tone="warning">Belgesi eksik</StatusBadge>
                ) : (
                  "–"
                ),
            },
            {
              key: "owed",
              label: "Hesap",
              isNumeric: true,
              render: (row) => formatBalance(numberOf(row, "owed") ?? 0),
            },
          ]}
        />
      </ListPage>
      {isAdding && <NewPersonDialog onClose={() => setAdding(false)} />}
    </>
  );
};

export { PeoplePage };

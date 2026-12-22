import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { ListPage, Reference, useNavigation } from "@handijitcom/app-kit/react";
import { DataTable, StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  countText,
  GROUP_TONES,
  LIST_LIMIT,
  textOf,
  useEngine,
  useOpen,
  useOption,
} from "../kit";
import type { Page, Row } from "../kit";
import type { GroupsTab, Route } from "../routes";

const TABS: readonly {
  readonly id: GroupsTab;
  readonly label: string;
}[] = [
  { id: "open", label: "Açık" },
  { id: "planned", label: "Açılacak" },
  { id: "closed", label: "Kapandı" },
  { id: "all", label: "Tümü" },
];

const NEW_FIELDS = [
  "name",
  "kind",
  "period",
  "level",
  "instructor",
  "room",
  "capacity",
] as const;

const filtersOf = (tab: GroupsTab): Readonly<Record<string, unknown>> =>
  tab === "all" ? {} : { status: [tab] };

/** Gruplar: the classes and teams, how full each is and who teaches it. */
const GroupsPage = ({
  tab = "open",
}: {
  readonly tab?: GroupsTab;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const optionOf = useOption();
  const [search, setSearch] = useState("");
  const [isAdding, setAdding] = useState(false);
  const counts = useLoad(
    () =>
      Promise.all(
        TABS.map(({ id }) =>
          call<Page>("program.group:list", { filters: filtersOf(id), limit: 1 })
        )
      ).then((pages) => pages.map(({ total }) => total)),
    []
  );
  const list = useLoad(
    () =>
      call<Page>("program.group:list", {
        filters: filtersOf(tab),
        limit: LIST_LIMIT,
        ...(search === "" ? {} : { search }),
      }),
    [tab, search]
  );
  const add = {
    label: `Yeni ${lower("group")}`,
    onClick: () => setAdding(true),
  };
  return (
    <>
      <ListPage
        title={term("group.plural")}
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
            navigation.replace({ view: "groups", tab: id as GroupsTab });
          },
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ad ya da kod",
        }}
        footer={{ count: countText(list.data, lower("group")) }}
        isLoading={list.isLoading && list.data === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.data?.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title:
            tab === "closed" ? "Kapanan yok." : `Henüz ${lower("group")} yok.`,
          ...(tab === "closed" ? {} : { action: add }),
        }}
        testId="groups"
      >
        <DataTable<Row>
          label={term("group.plural")}
          rows={list.data?.rows ?? []}
          getRowKey={(row) => row.id}
          onRowActivate={(row) =>
            navigation.navigate({ view: "group", id: row.id })
          }
          columns={[
            {
              key: "name",
              label: "Ad",
              isAlwaysVisible: true,
              render: (row) => textOf(row, "name"),
            },
            {
              key: "level",
              label: term("level"),
              render: (row) => textOf(row, "level_name") ?? "–",
            },
            {
              key: "instructor",
              label: term("staff"),
              render: (row) => textOf(row, "instructor_name") ?? "–",
            },
            {
              key: "room",
              label: term("classroom"),
              render: (row) => {
                const name = textOf(row, "room_name");
                return name === null ? (
                  "–"
                ) : (
                  <Reference
                    text={name}
                    onOpen={open("unit", textOf(row, "room"))}
                  />
                );
              },
            },
            {
              key: "fill",
              label: "Doluluk",
              render: (row) => textOf(row, "fill"),
            },
            {
              key: "status",
              label: "Durum",
              render: (row) => (
                <StatusBadge
                  tone={GROUP_TONES[String(row["status"])] ?? "neutral"}
                >
                  {optionOf("group", "status", row["status"])}
                </StatusBadge>
              ),
            },
          ]}
        />
      </ListPage>
      {isAdding && (
        <ProgramRecordDialog
          record="group"
          fields={NEW_FIELDS}
          title={add.label}
          onClose={() => setAdding(false)}
          onSaved={(row) =>
            navigation.navigate({ view: "group", id: String(row.id) })
          }
        />
      )}
    </>
  );
};

export { GroupsPage };

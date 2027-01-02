import { peopleOf } from "@handijitcom/engine-membership-courses-and-dues";
import type { PeopleList } from "@handijitcom/engine-membership-courses-and-dues";
import { readAll, useLoad } from "@handijitcom/app-kit/program-react";
import { useTabState } from "@handijitcom/app-kit/react";
import { StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  balance,
  day,
  inUse,
  long,
  name,
  phone,
  reference,
  text,
  yesNo,
} from "../columns";
import { NewPersonDialog } from "../dialogs/person";
import {
  numberOf,
  textOf,
  useEngine,
  useOpen,
  useOption,
  useScreenNavigation,
} from "../kit";
import type { Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { PeopleTab } from "../routes";

const STATES: readonly {
  readonly id: PeopleList;
  readonly label: string;
  readonly empty: string;
}[] = [
  { id: "active", label: "Aktif", empty: "Aktif kayıt yok." },
  {
    id: "debtors",
    label: "Borçlu",
    empty: "Borçlu yok.",
  },
  {
    id: "missing",
    label: "Belgesi eksik",
    empty: "Belgesi eksik olan yok.",
  },
  {
    id: "passive",
    label: "Ayrılan",
    empty: "Ayrılan yok.",
  },
  { id: "all", label: "Tümü", empty: "Henüz kayıt yok." },
];

/**
 * Öğrenciler, üyeler, sakinler, every tab of the business's own people (`peopleOf`). Who is only a
 * guardian or one of the staff is found by the search and on the page of whose they are.
 */
const PeoplePage = ({
  tab = "active",
}: {
  readonly tab?: PeopleTab;
}): ReactElement => {
  const { call, has, lower, profile, term } = useEngine();
  const navigation = useScreenNavigation();
  const open = useOpen();
  const optionOf = useOption();
  const [isAdding, setAdding] = useState(false);
  // A club's people are of its branches; elsewhere the search is enough.
  const isOfBranches = profile.menu.includes("matches");
  const [branch, setBranch] = useTabState("branch", "");
  const branches = useLoad(
    () =>
      isOfBranches
        ? readAll<Row>(call, "staff.skill:list")
        : Promise.resolve([]),
    []
  );
  return (
    <>
      <ListScreen
        title={term("person.plural")}
        activeId={tab}
        routeOf={(id) => ({ view: "people", tab: id as PeopleTab })}
        testId="people"
        narrow={{
          label: term("skill"),
          all: "Bütün branşlar",
          options: (branches.data ?? []).map((row) => ({
            id: row.id,
            name: textOf(row, "name") ?? "",
          })),
          value: branch,
          onChange: setBranch,
        }}
        tabs={[
          ...STATES.map(({ id, label, empty }) =>
            listTab({
              id,
              label,
              filters: {
                ...peopleOf(profile.roles, id),
                ...(branch === "" ? {} : { skill: [branch] }),
              },
              source: "party.contact",
              empty,
              ...(id === "active" || id === "all"
                ? {
                    emptyHint:
                      "Tek tek ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.",
                  }
                : {}),
              placeholder: "Ad ya da telefon",
              onOpen: (row: Row) =>
                navigation.navigate({ view: "person", id: row.id }),
              add: {
                label: `Yeni ${lower("person")}`,
                onClick: () => setAdding(true),
              },
              columns: [
                long(name()),
                has("program")
                  ? long(
                      reference("group", term("group"), (group) =>
                        open("group", group)
                      )
                    )
                  : long(text("units", term("unit"))),
                long(text("services", term("service"))),
                balance("owed"),
                day("last_payment", "Son tahsilat"),
                phone(),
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
              ],
            })
          ),
          listTab({
            id: "document-kinds",
            label: term("documentKind.plural"),
            source: "attachments.kind",
            record: "document_kind",
            empty: `Henüz ${lower("documentKind")} yok.`,
            hint: "Belge bitmeden kaç gün önce uyarılacağı burada yazar",
            add: { label: `Yeni ${lower("documentKind")}` },
            columns: [
              name("Ad", "label"),
              yesNo("required", "Herkeste olmalı"),
              yesNo("without_file", "Numara ve tarih yeter"),
              {
                key: "warn_days",
                label: "Uyarı",
                isNumeric: true,
                render: (row) =>
                  `${String(numberOf(row, "warn_days") ?? 0)} gün önce`,
              },
              inUse,
            ],
          }),
        ]}
      />
      {isAdding && <NewPersonDialog onClose={() => setAdding(false)} />}
    </>
  );
};

export { PeoplePage };

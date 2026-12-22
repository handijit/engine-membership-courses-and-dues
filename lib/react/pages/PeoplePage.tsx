import { useNavigation } from "@handijitcom/app-kit/react";
import { activePeople } from "@handijitcom/engine-membership-courses-and-dues";
import { StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  balance,
  inUse,
  name,
  phone,
  reference,
  text,
  yesNo,
} from "../columns";
import { NewPersonDialog } from "../dialogs/person";
import { numberOf, useEngine, useOpen, useOption } from "../kit";
import type { Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { PeopleTab, Route } from "../routes";

const STATES: readonly {
  readonly id: PeopleTab;
  readonly label: string;
  readonly filters: Readonly<Record<string, unknown>>;
  readonly empty: string;
}[] = [
  // Read with `activePeople`, as the tile of Bugün counts them.
  { id: "active", label: "Aktif", filters: {}, empty: "Aktif kayıt yok." },
  {
    id: "debtors",
    label: "Borçlu",
    filters: { debtor: true },
    empty: "Borçlu yok.",
  },
  {
    id: "missing",
    label: "Belgesi eksik",
    filters: { missing: true, status: ["active"] },
    empty: "Belgesi eksik olan yok.",
  },
  {
    id: "passive",
    label: "Ayrılan",
    filters: { status: ["passive"] },
    empty: "Ayrılan yok.",
  },
  { id: "all", label: "Tümü", filters: {}, empty: "Henüz kayıt yok." },
];

/** Öğrenciler, üyeler, sakinler: everyone the business has a card of, and what is asked of them. */
const PeoplePage = ({
  tab = "active",
}: {
  readonly tab?: PeopleTab;
}): ReactElement => {
  const { has, lower, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const optionOf = useOption();
  const [isAdding, setAdding] = useState(false);
  return (
    <>
      <ListScreen
        title={term("person.plural")}
        activeId={tab}
        routeOf={(id) => ({ view: "people", tab: id as PeopleTab })}
        testId="people"
        tabs={[
          ...STATES.map(({ id, label, filters, empty }) =>
            listTab({
              id,
              label,
              filters:
                id === "active"
                  ? (activePeople(profile.roles) as typeof filters)
                  : filters,
              source: "party.contact",
              noun: lower("person"),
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
                name(),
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
                has("program")
                  ? reference("group", term("group"), (group) =>
                      open("group", group)
                    )
                  : text("units", term("unit")),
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
                balance("owed"),
              ],
            })
          ),
          listTab({
            id: "document-kinds",
            label: term("documentKind.plural"),
            source: "attachments.kind",
            record: "document_kind",
            noun: lower("documentKind"),
            empty: `Henüz ${lower("documentKind")} yok.`,
            hint: "Belge bitmeden kaç gün önce uyarılacağı burada yazar",
            add: { label: `Yeni ${lower("documentKind")}` },
            columns: [
              name("Ad", "label"),
              yesNo("required", "Herkeste olmalı"),
              {
                key: "warn",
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

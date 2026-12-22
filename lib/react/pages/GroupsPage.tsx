import { useNavigation } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";

import { RowButton } from "../buttons";
import { badge, count, day, name, reference, text } from "../columns";
import { capital, GROUP_TONES, useEngine, useOpen, useOption } from "../kit";
import type { Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { GroupsTab, Route } from "../routes";

const STATES: readonly {
  readonly id: GroupsTab;
  readonly label: string;
  readonly empty?: string;
}[] = [
  { id: "open", label: "Açık" },
  { id: "planned", label: "Açılacak" },
  { id: "closed", label: "Kapandı", empty: "Kapanan yok." },
  { id: "all", label: "Tümü" },
];

const NEW_FIELDS = [
  "name",
  "service",
  "period",
  "level",
  "instructor",
  "room",
  "capacity",
] as const;

/** Gruplar: the classes and teams, how full each is, and the terms and levels they stand in. */
const GroupsPage = ({
  tab = "open",
}: {
  readonly tab?: GroupsTab;
}): ReactElement => {
  const { lower, profile, term } = useEngine();
  const canClose = profile.isModuleOn("term");
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const optionOf = useOption();
  return (
    <ListScreen
      title={term("group.plural")}
      activeId={tab}
      routeOf={(id) => ({ view: "groups", tab: id as GroupsTab })}
      testId="groups"
      moreActions={
        canClose
          ? [
              {
                id: "term",
                label: `${capital(lower("period.acc"))} kapat`,
                isWrite: true,
                onSelect: () => navigation.navigate({ view: "term" }),
              },
            ]
          : []
      }
      tabs={[
        ...STATES.map(({ id, label, empty }) =>
          listTab({
            id,
            label,
            source: "program.group",
            record: "group",
            fields: NEW_FIELDS,
            ...(id === "all" ? {} : { filters: { status: [id] } }),
            noun: lower("group"),
            empty: empty ?? `Henüz ${lower("group")} yok.`,
            placeholder: "Ad ya da kod",
            onOpen: (row: Row) =>
              navigation.navigate({ view: "group", id: row.id }),
            add: {
              label: `Yeni ${lower("group")}`,
              onSaved: (group) =>
                navigation.navigate({ view: "group", id: group }),
            },
            columns: [
              name(),
              text("level_name", term("level")),
              text("instructor_name", term("staff")),
              reference("room", term("classroom"), (room) =>
                open("unit", room)
              ),
              text("fill", "Doluluk"),
              badge("status", "Durum", GROUP_TONES, (value) =>
                optionOf("group", "status", value)
              ),
            ],
          })
        ),
        listTab({
          id: "periods",
          label: term("period.plural"),
          source: "program.period",
          record: "period",
          noun: lower("period"),
          empty: `Henüz ${lower("period")} yok.`,
          add: { label: `Yeni ${lower("period")}` },
          columns: [
            name(),
            day("starts_on", "Başlangıç"),
            day("ends_on", "Bitiş"),
            {
              key: "state",
              label: "Durum",
              render: (row) => optionOf("period", "state", row["state"]),
            },
            ...(canClose
              ? [
                  {
                    key: "act",
                    srLabel: "İşlemler",
                    align: "end" as const,
                    render: (row: Row) =>
                      row["state"] === "over" ? (
                        <RowButton
                          label="Kapat"
                          onClick={() =>
                            navigation.navigate({
                              view: "term",
                              period: row.id,
                            })
                          }
                        />
                      ) : null,
                  },
                ]
              : []),
          ],
        }),
        listTab({
          id: "levels",
          label: term("level.plural"),
          source: "program.level",
          record: "level",
          noun: lower("level"),
          empty: `Henüz ${lower("level")} yok.`,
          add: { label: `Yeni ${lower("level")}` },
          columns: [
            text("track", term("track")),
            count("order_no", "Sıra"),
            name(),
          ],
        }),
      ]}
    />
  );
};

export { GroupsPage };

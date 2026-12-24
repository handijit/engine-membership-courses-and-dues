import { StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { count, day, name, text } from "../columns";
import { followText } from "../dialogs/board";
import type { Decision } from "../dialogs/board";
import { today, useEngine, useOption, useScreenNavigation } from "../kit";
import type { Page, Row } from "../kit";
import { ListScreen, listTab, rulesTab } from "../list";
import type { MeetingsTab } from "../routes";
import { NumberRules } from "../rules";

/** The first agenda of a new meeting: its two ends, what is between them is written. */
const AGENDA = [
  { item: "Açılış ve başkanlık seçimi" },
  { item: "Dilekler ve kapanış" },
];

/** Toplantılar ve kararlar: the meetings to come, those done, and the book of resolutions. */
const MeetingsPage = ({
  tab = "planned",
}: {
  readonly tab?: MeetingsTab;
}): ReactElement => {
  const { call, print, profile, term } = useEngine();
  const navigation = useScreenNavigation();
  const optionOf = useOption();
  const isClub = profile.assembly === "person";
  const open = (id: string, at?: string): void =>
    navigation.navigate({
      view: "meeting",
      id,
      ...(at === undefined ? {} : { tab: at }),
    });
  const year = today().slice(0, 4);
  const book = (body: string, label: string) => ({
    id: `book-${body}`,
    label,
    onSelect: () =>
      void print({
        output: "resolution-book",
        record: body,
        layout: "A4",
        params: { year },
      }),
  });
  const meetings = (
    id: "planned" | "done",
    label: string,
    status: readonly string[],
    empty: string
  ) =>
    listTab({
      id,
      label,
      empty,
      record: "meeting",
      // Its minutes are written: a meeting that was held stays as it was. A board's has no kind.
      ...(id === "done"
        ? { closed: "final" as const }
        : {
            isOpen: (row: Row, field: string) =>
              field !== "kind" || row["body"] !== "board",
          }),
      fields: [
        "body",
        "kind",
        "date",
        "time",
        "place",
        "second_on",
        ...(isClub ? ["qualified"] : []),
        "agenda",
      ],
      initial: { agenda: AGENDA },
      source: (query) =>
        call<Page>("board.meeting:list", {
          ...query,
          sort: {
            field: "date",
            direction: id === "planned" ? "asc" : "desc",
          },
          filters: { status },
        }),
      placeholder: "Yer",
      onOpen: (row) => open(row.id),
      add: { label: "Yeni toplantı", onSaved: open },
      columns: [
        day("date", "Tarih"),
        text("time", "Saat"),
        {
          key: "body",
          label: "Kurul",
          readOnly: "page" as const,
          isAlwaysVisible: true,
          render: (row) => optionOf("meeting", "body", row["body"]),
        },
        {
          key: "kind",
          label: "Tür",
          render: (row) =>
            row["body"] === "board"
              ? "–"
              : [
                  optionOf("meeting", "kind", row["kind"]),
                  ...(row["round"] === 2 ? ["ikinci toplantı"] : []),
                ].join(", "),
        },
        name("Yer", "place"),
        ...(id === "planned"
          ? []
          : [
              count("present", "Katılan"),
              count("resolutions", "Karar"),
              {
                key: "status",
                label: "Durum",
                render: (row: Readonly<Record<string, unknown>>) =>
                  optionOf("meeting", "status", row["status"]),
              },
            ]),
      ],
    });
  return (
    <ListScreen
      title={term("meetings")}
      activeId={tab}
      routeOf={(id) => ({ view: "meetings", tab: id as MeetingsTab })}
      testId="meetings"
      moreActions={[
        book("general_assembly", `Genel kurul kararlarını yazdır (${year})`),
        book("board", `Yönetim kurulu kararlarını yazdır (${year})`),
      ]}
      tabs={[
        meetings(
          "planned",
          "Planlanan",
          ["planned"],
          "Planlanan toplantı yok."
        ),
        meetings(
          "done",
          "Yapılan",
          ["held", "no_quorum", "cancelled"],
          "Yapılmış toplantı yok."
        ),
        listTab<Decision>({
          id: "resolutions",
          closed: "final",
          label: "Karar defteri",
          empty: "Deftere yazılmış karar yok.",
          emptyHint: "Karar, yapılan toplantının sayfasından yazılır.",
          source: (query) =>
            call<Page<Decision>>("board.resolutions", { ...query }),
          placeholder: "No ya da karar",
          onOpen: ({ meeting }) => open(meeting, "resolutions"),
          columns: [
            { key: "no", label: "No", render: ({ no }) => no },
            {
              key: "text",
              label: "Karar",
              isAlwaysVisible: true,
              render: (row) => row.text,
            },
            {
              key: "body",
              label: "Kurul",
              render: ({ body }) => optionOf("meeting", "body", body),
            },
            {
              key: "follow",
              label: "Takip",
              render: (row) => {
                const { label, tone } = followText(row);
                return tone === null ? (
                  label
                ) : (
                  <StatusBadge tone={tone}>{label}</StatusBadge>
                );
              },
            },
          ],
        }),
        ...(isClub
          ? [
              rulesTab(
                <NumberRules
                  testId="meeting-rules"
                  label="Genel kurul"
                  rules={[
                    {
                      key: "board.organ_members",
                      label: "Yönetim ve denetim kurulunun üye sayısı",
                      hint: "Asıl üyelerin toplamı. İkinci toplantıya en az bunun iki katı üye katılmalıdır.",
                      min: 1,
                      max: 200,
                    },
                  ]}
                />
              ),
            ]
          : []),
      ]}
    />
  );
};

export { MeetingsPage };

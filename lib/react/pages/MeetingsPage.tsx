import { useLoad } from "@handijitcom/app-kit/program-react";
import { StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { count, day, name, text } from "../columns";
import { BookDialog, followText } from "../dialogs/board";
import type { Decision } from "../dialogs/board";
import { today, useEngine, useOption, useScreenNavigation } from "../kit";
import type { Row } from "../kit";
import { ListScreen, listTab, rulesTab } from "../list";
import type { MeetingsTab } from "../routes";
import { NumberRules } from "../rules";

/** The first agenda of a new meeting: its two ends, what is between them is written. */
const AGENDA = [
  { item: "Açılış ve başkanlık seçimi" },
  { item: "Dilekler ve kapanış" },
];

type Body = "general_assembly" | "board";
/** The years each organ's book has a resolution of (`board.books`). */
type Books = Readonly<Record<Body, readonly string[]>>;
/** The book whose year is being asked. */
type Book = {
  readonly body: Body;
  readonly title: string;
  readonly years: readonly string[];
  readonly first: string;
};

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
  const [asked, setAsked] = useState<Book | null>(null);
  const books = useLoad(() => call<Books>("board.books"), []);
  const thisYear = today().slice(0, 4);
  const printBook = (body: Body, year: string) =>
    print({
      output: "resolution-book",
      record: body,
      layout: "A4",
      params: { year },
    });
  // Every year with a resolution, and the one it is: on 1 January last year's book is still there.
  const book = (body: Body, title: string) => {
    const kept = books.data?.[body] ?? [];
    const years = [...new Set([thisYear, ...kept])].sort().reverse();
    return {
      id: `book-${body}`,
      label: years.length === 1 ? `${title} (${thisYear})` : title,
      onSelect: () =>
        years.length === 1
          ? printBook(body, thisYear)
          : setAsked({ body, title, years, first: kept[0] ?? thisYear }),
    };
  };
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
      source: {
        channel: "board.meeting:list",
        input: {
          sort: {
            field: "date",
            direction: id === "planned" ? "asc" : "desc",
          },
          filters: { status },
        },
      },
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
    <>
      <ListScreen
        title={term("meetings")}
        activeId={tab}
        routeOf={(id) => ({ view: "meetings", tab: id as MeetingsTab })}
        testId="meetings"
        moreActions={[
          book("general_assembly", "Genel kurul kararlarını yazdır"),
          book("board", "Yönetim kurulu kararlarını yazdır"),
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
            source: { channel: "board.resolutions" },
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
      {asked !== null && (
        <BookDialog
          title={asked.title}
          years={asked.years}
          first={asked.first}
          onClose={() => setAsked(null)}
          onPrint={(year) => printBook(asked.body, year)}
        />
      )}
    </>
  );
};

export { MeetingsPage };

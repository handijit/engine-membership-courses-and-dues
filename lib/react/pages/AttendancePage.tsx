import { useNavigation } from "@handijitcom/app-kit/react";
import { StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton } from "../buttons";
import { LessonDialog, SheetDialog } from "../dialogs/lesson";
import { useEngine, useOpen, useSaid } from "../kit";
import type { Page } from "../kit";
import { lessonTime } from "../lesson";
import { ListScreen, listTab, rulesTab } from "../list";
import type { ListTab } from "../list";
import type { AttendanceTab, Route } from "../routes";
import { NumberRules } from "../rules";
import { Reference } from "@handijitcom/app-kit/react";

/** A lesson as `attendance.sessions` lists it. */
type LessonRow = {
  readonly id: string;
  readonly name: string;
  readonly startsAt: string;
  readonly duration: number;
  readonly isClosed: boolean;
  readonly came: number;
  readonly away: number;
};
/** A missed lesson still to be made up (`attendance.makeups`). */
type Makeup = {
  readonly id: string;
  readonly contact: string;
  readonly name: string;
  readonly lesson: string;
  readonly startsAt: string;
};

const VIEWS = [
  { id: "today", label: "Bugün", empty: "Bugün ders yok." },
  { id: "unclosed", label: "Kapanmamış", empty: "Kapanmamış yoklama yok." },
  { id: "all", label: "Tümü", empty: "Henüz ders yok." },
] as const;

/** Yoklama: the lessons of today, those left open, and the lessons owed to who could not come. */
const AttendancePage = ({
  tab = "today",
}: {
  readonly tab?: AttendanceTab;
}): ReactElement => {
  const { call, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const said = useSaid();
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<Makeup | "print" | null>(null);
  const again = (): void => setRevision((round) => round + 1);
  const columns: ListTab<LessonRow>["columns"] = [
    {
      key: "time",
      label: "Gün ve saat",
      isAlwaysVisible: true,
      render: (row) => lessonTime(row.startsAt),
    },
    { key: "name", label: "Ders", render: (row) => row.name },
    { key: "came", label: "Gelen", isNumeric: true, render: (row) => row.came },
    {
      key: "away",
      label: "Gelmeyen",
      isNumeric: true,
      render: (row) => row.away,
    },
    {
      key: "state",
      label: "Yoklama",
      render: (row) =>
        row.isClosed ? (
          <StatusBadge tone="success">Kapandı</StatusBadge>
        ) : (
          <StatusBadge tone="warning">Kapanmadı</StatusBadge>
        ),
    },
  ];
  return (
    <>
      <ListScreen
        title={term("attendance")}
        activeId={tab}
        routeOf={(id) => ({ view: "attendance", tab: id as AttendanceTab })}
        revision={revision}
        testId="attendance"
        moreActions={[
          {
            id: "sheet-print",
            label: "Föy yazdır",
            onSelect: () => setDialog("print"),
          },
          {
            id: "sheet-enter",
            label: "Föyden gir",
            isWrite: true,
            onSelect: () => navigation.navigate({ view: "sheet" }),
          },
        ]}
        tabs={[
          ...VIEWS.map(({ id, label, empty }) =>
            listTab<LessonRow>({
              id,
              label,
              empty,
              ...(id === "all"
                ? {
                    emptyHint: `Dersleri ${term("schedule")} sayfasında Seri oluştur ile yazın.`,
                  }
                : {}),
              source: (query) =>
                call<Page<LessonRow>>("attendance.sessions", {
                  view: id,
                  ...query,
                }),
              noun: "ders",
              placeholder: "Ders",
              onOpen: ({ id: lesson }) =>
                navigation.navigate({ view: "lesson", id: lesson }),
              columns,
            })
          ),
          listTab<Makeup>({
            id: "makeups",
            label: "Telafi bekleyenler",
            source: async ({ search = "", limit }) => {
              const words = search.toLocaleLowerCase("tr");
              const rows = (
                await call<readonly Makeup[]>("attendance.makeups")
              ).filter(({ name }) =>
                name.toLocaleLowerCase("tr").includes(words)
              );
              return { rows: rows.slice(0, limit), total: rows.length };
            },
            noun: "ders",
            empty: "Telafi bekleyen yok.",
            columns: [
              {
                key: "name",
                label: term("person"),
                isAlwaysVisible: true,
                render: (row) => (
                  <Reference
                    text={row.name}
                    onOpen={open("person", row.contact)}
                  />
                ),
              },
              {
                key: "lesson",
                label: "Gelmediği ders",
                render: (row) => row.lesson,
              },
              {
                key: "time",
                label: "Gün ve saat",
                render: (row) => lessonTime(row.startsAt),
              },
              {
                key: "act",
                srLabel: "İşlemler",
                align: "end",
                render: (row) => (
                  <RowButton
                    label="Telafi dersi ver"
                    onClick={() => setDialog(row)}
                  />
                ),
              },
            ],
          }),
          rulesTab(
            <NumberRules
              label="Yoklama ve devamsızlık"
              testId="attendance-rules"
              rules={[
                {
                  key: "attendance.unclosed_alert_min",
                  label: "Ders bittikten kaç dakika sonra uyarılsın",
                  hint: "Yoklaması kapanmayan ders Bugün'de görünür.",
                  min: 0,
                  max: 1440,
                },
                {
                  key: "attendance.absence_threshold",
                  label: "Kaç derse gelmeyen bildirilsin",
                  min: 1,
                  max: 365,
                },
              ]}
            />
          ),
        ]}
      />
      {dialog === "print" ? (
        <SheetDialog
          title="Föy yazdır"
          submitLabel="Yazdır"
          onClose={() => setDialog(null)}
          onSubmit={({ group, from, to }) =>
            print({
              output: "attendance-sheet",
              record: group,
              params: { from, to },
            })
          }
        />
      ) : (
        dialog !== null && (
          <LessonDialog
            title={`Telafi dersi · ${dialog.name}`}
            submitLabel="Yerini ayır"
            onClose={() => setDialog(null)}
            onSubmit={async (session) => {
              await call("attendance.makeup.assign", {
                makeup: dialog.id,
                session,
              });
              again();
              await said(`${dialog.name} telafi dersine yazıldı.`, again);
            }}
          />
        )
      )}
    </>
  );
};

export { AttendancePage };

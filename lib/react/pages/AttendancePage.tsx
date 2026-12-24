import { StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton } from "../buttons";
import { LessonDialog, SheetDialog } from "../dialogs/lesson";
import { useEngine, useOpen, useSaid, useScreenNavigation } from "../kit";
import type { Page } from "../kit";
import { lessonTime, rollOf } from "../lesson";
import type { LessonPhase } from "../lesson";
import { ListScreen, listTab, rulesTab } from "../list";
import type { ListTab } from "../list";
import type { AttendanceTab } from "../routes";
import { NumberRules } from "../rules";
import { Reference } from "@handijitcom/app-kit/react";

/** A lesson as `attendance.sessions` lists it. */
type LessonRow = {
  readonly id: string;
  readonly name: string;
  readonly startsAt: string;
  readonly duration: number;
  readonly isClosed: boolean;
  readonly phase: LessonPhase;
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
  { id: "today", label: "Bugün", empty: "Bugün {lesson} yok." },
  { id: "unclosed", label: "Kapanmamış", empty: "Kapanmamış yoklama yok." },
  { id: "all", label: "Tümü", empty: "Henüz {lesson} yok." },
] as const;

/** Yoklama: the lessons of today, those left open, and the lessons owed to who could not come. */
const AttendancePage = ({
  tab = "today",
}: {
  readonly tab?: AttendanceTab;
}): ReactElement => {
  const { call, lower, print, term } = useEngine();
  const navigation = useScreenNavigation();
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
    { key: "name", label: term("lesson"), render: (row) => row.name },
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
      render: (row) => {
        const { label, tone } = rollOf(row);
        return <StatusBadge tone={tone}>{label}</StatusBadge>;
      },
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
              closed: "log",
              id,
              label,
              empty: empty.replace("{lesson}", lower("lesson")),
              ...(id === "all"
                ? {
                    emptyHint: `${term("schedule")} sayfasında Seri oluştur ile yazın.`,
                  }
                : {}),
              source: (query) =>
                call<Page<LessonRow>>("attendance.sessions", {
                  view: id,
                  ...query,
                }),
              placeholder: term("lesson"),
              onOpen: ({ id: lesson }) =>
                navigation.navigate({ view: "lesson", id: lesson }),
              columns,
            })
          ),
          listTab<Makeup>({
            closed: "log",
            id: "makeups",
            label: "Telafi bekleyenler",
            source: async ({ search = "", limit, offset = 0 }) => {
              const words = search.toLocaleLowerCase("tr");
              const rows = (
                await call<readonly Makeup[]>("attendance.makeups")
              ).filter(({ name }) =>
                name.toLocaleLowerCase("tr").includes(words)
              );
              return {
                rows: rows.slice(offset, offset + limit),
                total: rows.length,
              };
            },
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
                label: `Gelmediği ${lower("lesson")}`,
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
                    label={`Telafi ${lower("lesson.acc")} ver`}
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
                  label: `${term("lesson")} bittikten kaç dakika sonra uyarılsın`,
                  hint: `Yoklaması kapanmayan ${lower("lesson")} Bugün'de görünür.`,
                  min: 0,
                  max: 1440,
                },
                {
                  key: "attendance.absence_threshold",
                  label: "Kaç kez gelmeyen bildirilsin",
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
            title={`Telafi ${lower("lesson.acc")} · ${dialog.name}`}
            submitLabel="Yerini ayır"
            onClose={() => setDialog(null)}
            onSubmit={async (session) => {
              await call("attendance.makeup.assign", {
                makeup: dialog.id,
                session,
              });
              again();
              await said(
                `${dialog.name} için telafi ${lower("lesson.acc")} yazıldı.`,
                again
              );
            }}
          />
        )
      )}
    </>
  );
};

export { AttendancePage };

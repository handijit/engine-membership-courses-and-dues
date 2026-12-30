import { calendarDays, ProgramRefusalError } from "@handijitcom/app-kit";
import type { CalendarRangeView } from "@handijitcom/app-kit";
import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import {
  CalendarBoard,
  Page as Screen,
  useReadOnly,
  WriteButton,
  useTabState,
} from "@handijitcom/app-kit/react";
import { Select, UIVariant } from "@handijitcom/ui";
import type { CalendarEvent } from "@handijitcom/ui/calendar";
import type { ReactElement } from "react";
import { useState } from "react";

import { SeriesDialog, SessionDialog } from "../dialogs/lesson";
import { ReasonDialog } from "../dialogs/reason";
import { toast, today, useEngine, useScreenNavigation } from "../kit";
import { hourOf, mondayOf, ownerOf } from "../lesson";
import type { BoardLesson } from "../lesson";

const EVERY = "";
const OPENS = "09:00";
const CLOSES = "21:00";
/** Lessons with no room stand in their own column of the day. */
const NO_ROOM = "-";

type Move = {
  readonly lesson: BoardLesson;
  readonly startsAt: string;
  readonly duration: number;
  readonly room: string | null;
};

const minutesOf = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}:00Z`) - Date.parse(`${from}:00Z`)) / 60_000);

/** Ders programı: the lessons of the week, the day by room, each opening its attendance. */
const SchedulePage = (): ReactElement => {
  const { call, lower, print, term } = useEngine();
  const navigation = useScreenNavigation();
  const isReadOnly = useReadOnly() !== null;
  const now = today();
  const [day, setDay] = useTabState("day", now);
  const [view, setView] = useTabState<CalendarRangeView>("view", "week");
  const [group, setGroup] = useTabState("group", EVERY);
  const [dialog, setDialog] = useState<
    { readonly startsAt?: string } | "series" | null
  >(null);
  const [blocked, setBlocked] = useState<{
    readonly move: Move;
    readonly why: string;
  } | null>(null);
  const range = calendarDays(view, day, now);
  const from = range[0]?.date ?? day;
  const to = range.at(-1)?.date ?? day;
  const load = useLoad(
    () => call<readonly BoardLesson[]>("schedule.board", { from, to }),
    [from, to]
  );
  const all = load.data ?? [];
  const lessons = all.filter(
    (lesson) => group === EVERY || lesson.group === group
  );
  const groups = new Map(
    all.flatMap((lesson) =>
      lesson.group === null ? [] : [[lesson.group, lesson.title] as const]
    )
  );
  const isDay = view === "day";
  const rooms = new Map(
    lessons.map(({ room, roomName }) => [
      room ?? NO_ROOM,
      roomName ?? `${term("unit")} yok`,
    ])
  );
  const events = lessons.map((lesson): CalendarEvent => ({
    id: lesson.id,
    title: [lesson.title, lesson.instructorName, isDay ? null : lesson.roomName]
      .filter(Boolean)
      .join(", "),
    start: lesson.startsAt,
    end: lesson.endsAt,
    ...(isDay ? { resourceId: lesson.room ?? NO_ROOM } : {}),
    tone: lesson.isClosed
      ? "success"
      : lesson.phase === "over"
        ? "warning"
        : "primary",
    isCancelled: lesson.status === "cancelled",
    isLocked: isReadOnly || lesson.isClosed || lesson.status === "cancelled",
  }));
  const hours = lessons.flatMap(({ startsAt, endsAt }) => [
    hourOf(startsAt),
    hourOf(endsAt),
  ]);
  const save = async (
    { lesson, startsAt, duration, room }: Move,
    reason: string | null
  ): Promise<void> => {
    await call("schedule.session.save", {
      id: lesson.id,
      version: lesson.version,
      ...ownerOf(lesson),
      startsAt,
      duration,
      instructor: lesson.instructor,
      room,
      reason,
    });
    load.reload();
  };
  const move = (asked: Move): void => {
    save(asked, null).catch((cause: unknown) => {
      load.reload();
      if (cause instanceof ProgramRefusalError && cause.code === "CONFLICT")
        setBlocked({ move: asked, why: cause.message });
      else toast.error(sayError(cause));
    });
  };
  return (
    <>
      <Screen
        title={term("schedule")}
        testId="schedule"
        actions={
          <>
            <WriteButton
              isWrite={false}
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() =>
                print({
                  output: "timetable",
                  record: mondayOf(day),
                  ...(group === EVERY ? {} : { params: { group } }),
                })
              }
            >
              Haftalık programı yazdır
            </WriteButton>
            <WriteButton
              isNew
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() => setDialog({})}
            >
              {`Tek ${lower("lesson")} ekle`}
            </WriteButton>
            <WriteButton
              type="button"
              variant={UIVariant.PRIMARY}
              onClick={() => setDialog("series")}
            >
              Seri oluştur
            </WriteButton>
          </>
        }
        toolbar={
          <Select<string>
            label={term("group")}
            options={[
              { value: EVERY, label: "Hepsi" },
              ...[...groups].map(([value, label]) => ({ value, label })),
            ]}
            value={group}
            onChange={setGroup}
          />
        }
      >
        <CalendarBoard
          label={term("schedule")}
          view={view}
          onViewChange={setView}
          date={day}
          onDateChange={setDay}
          today={now}
          events={events}
          {...(isDay && rooms.size > 0
            ? { resources: [...rooms].map(([id, label]) => ({ id, label })) }
            : { showConflicts: false })}
          startTime={[OPENS, ...hours].sort()[0] ?? OPENS}
          endTime={[CLOSES, ...hours].sort().at(-1) ?? CLOSES}
          {...(isReadOnly
            ? {}
            : {
                onEventChange: ({ id, start, end, resourceId }) => {
                  const lesson = lessons.find((each) => each.id === id);
                  if (lesson !== undefined)
                    move({
                      lesson,
                      startsAt: start,
                      duration: minutesOf(start, end),
                      room:
                        resourceId === undefined
                          ? lesson.room
                          : resourceId === NO_ROOM
                            ? null
                            : resourceId,
                    });
                },
                onSlotSelect: ({ start }) => setDialog({ startsAt: start }),
              })}
          onEventOpen={(id) => navigation.navigate({ view: "lesson", id })}
          isLoading={load.isLoading && load.data === null}
          error={load.error}
          onRetry={load.reload}
          testId="schedule-board"
        />
      </Screen>
      {dialog === "series" ? (
        <SeriesDialog onClose={() => setDialog(null)} onSaved={load.reload} />
      ) : (
        dialog !== null && (
          <SessionDialog
            lesson={null}
            startsAt={dialog.startsAt}
            onClose={() => setDialog(null)}
            onSaved={load.reload}
          />
        )
      )}
      {blocked !== null && (
        <ReasonDialog
          title="Yine de taşınsın mı?"
          description={blocked.why}
          submitLabel="Yine de taşı"
          onClose={() => setBlocked(null)}
          onSubmit={(reason) => save(blocked.move, reason)}
        />
      )}
    </>
  );
};

export { SchedulePage };

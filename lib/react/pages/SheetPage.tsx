import { formatDay } from "@handijitcom/app-kit";
import {
  EditableGrid,
  LeaveQuestion,
  Page as Screen,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  ATTENDANCE_LETTERS,
  ATTENDANCE_MARKS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { AttendanceMark } from "@handijitcom/engine-membership-courses-and-dues";
import { Button, toast, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { SheetDialog } from "../dialogs/lesson";
import { attempt, useEngine } from "../kit";
import { hourOf } from "../lesson";
import type { Route } from "../routes";

type Sheet = {
  readonly group: string;
  readonly name: string;
  readonly sessions: readonly {
    readonly id: string;
    readonly startsAt: string;
    readonly isClosed: boolean;
  }[];
  readonly people: readonly {
    readonly contact: string;
    readonly name: string;
    readonly marks: Readonly<Record<string, string | null>>;
  }[];
};
type SheetRow = Sheet["people"][number];

const LETTER_OF: Readonly<Record<string, string>> = ATTENDANCE_LETTERS;
const LEGEND = ATTENDANCE_MARKS.map(
  ({ value, label }) => `${ATTENDANCE_LETTERS[value]}: ${label}`
).join(" · ");

/** A letter of the paper list read back; "g" is as good as "G". */
const markOf = (typed: string): AttendanceMark | undefined =>
  ATTENDANCE_MARKS.find(
    ({ value }) =>
      ATTENDANCE_LETTERS[value] === typed.trim().toLocaleUpperCase("tr")
  )?.value;

/** Föyden gir: the list marked by hand typed in, square by square, and saved at once. */
const SheetPage = (): ReactElement => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [typed, setTyped] = useState<ReadonlyMap<string, AttendanceMark>>(
    new Map()
  );
  const [isSaving, setSaving] = useState(false);
  const back = (): void => navigation.navigate({ view: "attendance" });
  if (sheet === null)
    return (
      <Screen title="Föyden gir" testId="sheet">
        <SheetDialog
          title="Hangi föy girilecek?"
          submitLabel="Föyü aç"
          onClose={back}
          onSubmit={async (asked) =>
            setSheet(await call<Sheet>("attendance.sheet", asked))
          }
        />
      </Screen>
    );
  const keyOf = (row: SheetRow, session: string): string =>
    `${row.contact} ${session}`;
  const shown = (row: SheetRow, session: string): string => {
    const status = typed.get(keyOf(row, session)) ?? row.marks[session];
    return status == null ? "" : (LETTER_OF[status] ?? "");
  };
  const save = (): Promise<void> =>
    attempt(async () => {
      setSaving(true);
      try {
        const { marked, closed } = await call<{
          marked: number;
          closed: number;
        }>("attendance.sheet.enter", {
          marks: [...typed].map(([key, status]) => {
            const [contact, session] = key.split(" ");
            return { contact, session, status };
          }),
        });
        setTyped(new Map());
        toast.success(
          `${String(marked)} işaret yazıldı, ${String(closed)} yoklama kapandı.`
        );
        // The next paper may follow at once.
        setSheet(null);
      } finally {
        setSaving(false);
      }
    });
  return (
    <Screen
      title={`Föyden gir · ${sheet.name}`}
      subtitle={LEGEND}
      testId="sheet"
      actions={
        <>
          <Button type="button" variant={UIVariant.SECONDARY} onClick={back}>
            Vazgeç
          </Button>
          <WriteButton
            type="button"
            variant={UIVariant.PRIMARY}
            disabled={typed.size === 0}
            isLoading={isSaving}
            onClick={() => void save()}
          >
            Kaydet
          </WriteButton>
        </>
      }
    >
      <LeaveQuestion isDirty={typed.size > 0} />
      <EditableGrid<SheetRow>
        label={`${sheet.name} yoklama föyü`}
        rows={sheet.people}
        rowKey={(row) => row.contact}
        empty={{ title: `Bu ${term("group").toLocaleLowerCase("tr-TR")} boş.` }}
        columns={[
          {
            key: "name",
            label: "Ad",
            width: "minmax(180px, 1fr)",
            isRowHeader: true,
            render: (row) => row.name,
          },
          ...sheet.sessions.map(({ id, startsAt, isClosed }) => ({
            key: id,
            label: `${formatDay(startsAt.slice(0, 10)).slice(0, 5)} ${hourOf(startsAt)}`,
            width: "88px",
            align: "center" as const,
            render: (row: SheetRow) =>
              id in row.marks ? shown(row, id) || "·" : "–",
            edit: {
              text: (row: SheetRow) => shown(row, id),
              parse: (text: string) => {
                const mark = markOf(text);
                return mark === undefined ? { error: LEGEND } : { value: mark };
              },
              isDisabled: (row: SheetRow) => isClosed || !(id in row.marks),
            },
          })),
        ]}
        onChange={(changes) =>
          setTyped((before) => {
            const next = new Map(before);
            for (const { row, columnKey, value } of changes)
              next.set(keyOf(row, columnKey), value as AttendanceMark);
            return next;
          })
        }
        testId="sheet-grid"
      />
    </Screen>
  );
};

export { SheetPage };

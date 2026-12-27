import { useLoad } from "@handijitcom/app-kit/program-react";
import { Wizard } from "@handijitcom/app-kit/react";
import { Alert } from "@handijitcom/ui";
import { checkCell, textCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import { quorumText } from "../dialogs/board";
import { useEngine, useSaid, useScreenNavigation } from "../kit";
import type { Row } from "../kit";
import { PickTable } from "../pick";
import type { Attendee, Roll } from "./MeetingPage";

/** What was said of one line; what is not said stays as it was kept. */
type Said = {
  readonly proxy?: string;
  readonly eligible?: boolean;
};

/** Hazirun: who came, themselves or by a proxy; whether they are enough; then it is closed. */
const RollPage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, term } = useEngine();
  const navigation = useScreenNavigation();
  const said = useSaid();
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const [notes, setNotes] = useState<Readonly<Record<string, Said>>>({});
  const [isDirty, setIsDirty] = useState(false);
  const [counted, setCounted] = useState<Roll | null>(null);
  const load = useLoad(
    async () => ({
      row: await call<Row>("board.meeting:get", id),
      roll: await call<Roll>("board.roll", { meeting: id }),
    }),
    [id]
  );
  const { row = null, roll = null } = load.data ?? {};
  // A flat without an owner is counted, yet nobody can come for it.
  const rows = (roll?.rows ?? []).filter(({ contact }) => contact !== null);
  const basis = row?.["quorum_basis"] as string;
  const isBoard = row?.["body"] === "board";
  const isClub = basis === "person" && !isBoard;
  // The board comes whole nearly always; of an assembly only those who are here are marked.
  const isKept = rows.some(({ present }) => present);
  const left =
    picked ??
    new Set(
      isBoard && !isKept
        ? []
        : rows.filter(({ present }) => !present).map(({ key }) => key)
    );
  const note = (key: string, given: Said): void => {
    setIsDirty(true);
    setNotes((before) => ({
      ...before,
      [key]: { ...before[key], ...given },
    }));
  };
  const mayCome = ({ key, eligible }: Attendee): boolean =>
    notes[key]?.eligible ?? eligible;
  const proxyOf = ({ key, proxy }: Attendee): string =>
    notes[key]?.proxy ?? proxy ?? "";
  const marks = rows.map((attendee) => {
    const { key, proxy } = attendee;
    const eligible = mayCome(attendee);
    return {
      key,
      present: !left.has(key),
      proxy: notes[key]?.proxy ?? proxy,
      eligible,
    };
  });
  const here = marks.filter(({ present }) => present).length;
  const quorum = counted?.quorum ?? null;
  const toMeeting = (meeting = id): void =>
    navigation.navigate({ view: "meeting", id: meeting });
  return (
    <Wizard
      title="Hazirun"
      finishLabel={
        quorum?.isMet === false
          ? "Çoğunluk sağlanamadı olarak kapat"
          : "Hazirunu kapat"
      }
      onCancel={() => toMeeting()}
      isDirty={isDirty}
      isLoading={load.isLoading && load.data === null}
      error={load.error}
      onRetry={load.reload}
      stepIndex={step}
      onStepChange={setStep}
      testId="attendance-roll"
      steps={[
        {
          id: "people",
          reads: [load],
          // Its button keeps the marks at once.
          isWrite: true,
          label: "Katılanlar",
          render: () => (
            <div className="hd-membership-stack">
              <p className="hd-membership-note">
                {`${String(rows.length)} kişiden ${String(here)} kişi işaretli. ${
                  basis === "share"
                    ? "Vekille katılanın vekilini yazın."
                    : "Gelenleri işaretleyin."
                }`}
              </p>
              <PickTable<Attendee>
                label="Katılanlar"
                rows={rows}
                keyOf={({ key }) => key}
                nameOf={({ name, unitCode }) =>
                  [unitCode, name].filter(Boolean).join(" ")
                }
                left={left}
                onChange={(next) => {
                  setIsDirty(true);
                  setPicked(next);
                }}
                emptyMessage={
                  isBoard
                    ? "Önce toplantı sayfasından kurul üyelerini ekleyin."
                    : "Katılabilecek kimse yok."
                }
                columns={[
                  ...(basis === "share"
                    ? [
                        {
                          key: "unit",
                          readOnly: "computed" as const,
                          label: term("apartment"),
                          render: ({ unitCode }: Attendee) => unitCode,
                        },
                      ]
                    : []),
                  {
                    key: "name",
                    readOnly: "computed" as const,
                    label: basis === "share" ? "Malik" : "Üye",
                    isAlwaysVisible: true,
                    render: ({ name }: Attendee) => name,
                  },
                  ...(basis === "share"
                    ? [
                        {
                          key: "proxy",
                          label: "Vekili",
                          edit: textCell<Attendee>({
                            maxLength: 120,
                            canEdit: ({ key }) => !left.has(key),
                            value: proxyOf,
                            onSave: ({ key }, proxy) => {
                              note(key, { proxy });
                            },
                          }),
                          render: (attendee: Attendee) =>
                            left.has(attendee.key)
                              ? "–"
                              : proxyOf(attendee) || "Kendisi geldi",
                        },
                      ]
                    : []),
                  ...(isClub
                    ? [
                        {
                          key: "owes",
                          readOnly: "computed" as const,
                          label: "Aidat",
                          render: ({ owes }: Attendee) =>
                            owes ? "Borcu var" : "Tamam",
                        },
                        {
                          key: "eligible",
                          label: "Katılma hakkı",
                          edit: checkCell<Attendee>({
                            value: mayCome,
                            onSave: ({ key }, eligible) => {
                              note(key, { eligible });
                            },
                          }),
                          render: (attendee: Attendee) =>
                            mayCome(attendee) ? "Var" : "Yok",
                        },
                      ]
                    : []),
                ]}
              />
            </div>
          ),
          // Kept as it goes on: what was marked is not lost when the program is closed.
          validate: async () => {
            if (rows.length === 0) return "Hazirunda kimse yok.";
            await call("board.attendance", { meeting: id, marks });
            setIsDirty(false);
            setCounted(await call<Roll>("board.roll", { meeting: id }));
            return null;
          },
        },
        {
          id: "quorum",
          label: "Yeter sayı",
          render: () => (
            <div className="hd-membership-stack">
              {quorum !== null && (
                <Alert tone={quorum.isMet ? "success" : "warning"}>
                  {`${quorum.isMet ? "Çoğunluk var" : "Çoğunluk yok"}: ${quorumText(quorum, basis)}.`}
                </Alert>
              )}
              {quorum !== null && (
                <p className="hd-membership-note">
                  {quorum.isMet
                    ? "Hazirun kapanınca toplantı Yapıldı olur ve kararlar yazılır."
                    : row?.["second_on"] === null
                      ? "Hazirun kapanınca toplantı, çoğunluk sağlanamadı olarak kalır."
                      : "Hazirun kapanınca ikinci toplantı, çağrıda yazan güne kendiliğinden açılır."}
                </p>
              )}
            </div>
          ),
        },
      ]}
      onFinish={async () => {
        const { status, second } = await call<{
          status: string;
          second: string | null;
        }>("board.attendance", { meeting: id, marks, isDone: true });
        toMeeting(second ?? id);
        await said(
          status === "held"
            ? "Hazirun kapatıldı; kararları yazabilirsiniz."
            : second === null
              ? "Çoğunluk sağlanamadı."
              : "Çoğunluk sağlanamadı; ikinci toplantı açıldı.",
          () => toMeeting()
        );
      }}
    />
  );
};

export { RollPage };

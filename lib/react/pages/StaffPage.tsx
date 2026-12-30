import { formatDay } from "@handijitcom/app-kit";
import { sayError } from "@handijitcom/app-kit/program-react";
import { WriteButton } from "@handijitcom/app-kit/react";
import { CommissionPeriodsCard } from "@handijitcom/domain-commission/react";
import { UIVariant } from "@handijitcom/ui";
import { dateCell, textCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton, RowButtons } from "../buttons";
import {
  badge,
  choice,
  day,
  inUse,
  money,
  name,
  percent,
  phone,
  text,
  yesNo,
} from "../columns";
import { AbsenceDialog, absenceInput, CoverDialog } from "../dialogs/absence";
import type { Absence } from "../dialogs/absence";
import { Earnings } from "../earnings";
import {
  saveCell,
  toast,
  useEngine,
  useOption,
  useSaid,
  useScreenNavigation,
} from "../kit";
import { ListScreen, listTab, rulesTab } from "../list";
import type { StaffTab } from "../routes";

/** Eğitmenler, öğretmenler, görevliler: who works here, and what they teach. */
const StaffPage = ({
  tab = "active",
}: {
  readonly tab?: StaffTab;
}): ReactElement => {
  const { call, has, lower, profile, term } = useEngine();
  const said = useSaid();
  const [changes, setChanges] = useState(0);
  const [dialog, setDialog] = useState<
    | { readonly kind: "absence"; readonly absence: Absence | null }
    | { readonly kind: "cover"; readonly absence: Absence }
    | null
  >(null);
  const reload = (): void => setChanges((round) => round + 1);
  /** What is typed in the table's cell, saved as the dialog saves it. */
  const put = (absence: Absence, over: Partial<Absence>) =>
    saveCell(async () => {
      await call("schedule.absence.save", absenceInput(absence, over));
      reload();
    });
  const remove = async ({ id, name: who }: Absence): Promise<void> => {
    try {
      await call("schedule.absence.remove", { id });
    } catch (cause) {
      toast.error(sayError(cause));
      return;
    }
    reload();
    await said(`${who}: izin silindi.`, reload);
  };
  const navigation = useScreenNavigation();
  const optionOf = useOption();
  const people = {
    source: "staff.employee",
    record: "employee",
    placeholder: "Ad, görev ya da telefon",
    add: { label: `Yeni ${lower("staff")}` },
    columns: [
      name(),
      text("title", "Unvan"),
      text("skill_names", term("skill.plural")),
      phone(),
      day("hired_on", "İşe giriş"),
      yesNo("active", "Çalışıyor"),
    ],
  } as const;
  return (
    <>
      <ListScreen
        revision={changes}
        title={term("staff.plural")}
        activeId={tab}
        routeOf={(id) => ({ view: "staff", tab: id as StaffTab })}
        testId="staff"
        tabs={[
          listTab({
            ...people,
            id: "active",
            label: "Çalışan",
            filters: { active: true },
            empty: `Henüz ${lower("staff")} yok.`,
          }),
          listTab({
            ...people,
            id: "left",
            label: "Ayrılan",
            filters: { active: false },
            empty: "Ayrılan yok.",
          }),
          listTab({
            ...people,
            id: "all",
            label: "Tümü",
            empty: `Henüz ${lower("staff")} yok.`,
          }),
          ...(profile.menu.includes("schedule")
            ? [
                listTab<Absence>({
                  id: "absences",
                  label: "İzinler",
                  source: {
                    whole: "schedule.absence.list",
                    textOf: ({ name: who, note }) => `${who} ${note ?? ""}`,
                  },
                  placeholder: "Ad ya da not",
                  empty: "Yazılmış izin yok.",
                  emptyHint: `İzin yazınca o günlerin ${lower("lesson.plural")} listelenir, başkasına verirsiniz.`,
                  add: {
                    label: "İzin yaz",
                    isNew: true,
                    onClick: () =>
                      setDialog({ kind: "absence", absence: null }),
                  },
                  onOpen: (absence) => setDialog({ kind: "absence", absence }),
                  columns: [
                    {
                      key: "name",
                      label: term("staff"),
                      isAlwaysVisible: true,
                      render: ({ name: who }) => who,
                    },
                    {
                      key: "from",
                      label: "İlk gün",
                      edit: dateCell<Absence>({
                        value: ({ from }) => from,
                        onSave: (absence, from) =>
                          from === null ? null : put(absence, { from }),
                      }),
                      render: ({ from }) => formatDay(from),
                    },
                    {
                      key: "to",
                      label: "Son gün",
                      edit: dateCell<Absence>({
                        value: ({ to }) => to,
                        onSave: (absence, to) =>
                          to === null ? null : put(absence, { to }),
                      }),
                      render: ({ to }) => formatDay(to),
                    },
                    {
                      key: "hours",
                      label: "Saat",
                      readOnly: "page",
                      render: ({ start, end }) =>
                        start === null
                          ? "Bütün gün"
                          : `${start}–${end as string}`,
                    },
                    {
                      key: "note",
                      label: "Not",
                      edit: textCell<Absence>({
                        maxLength: 200,
                        placeholder: "Not yazın",
                        value: ({ note }) => note ?? "",
                        onSave: (absence, note) =>
                          put(absence, { note: note === "" ? null : note }),
                      }),
                      render: ({ note }) => note ?? "–",
                    },
                    {
                      key: "lessons",
                      label: `Boşta kalan ${lower("lesson")}`,
                      readOnly: "computed",
                      isNumeric: true,
                      render: ({ lessons }) => lessons,
                    },
                    {
                      key: "actions",
                      srLabel: "İşlemler",
                      align: "end",
                      render: (absence) => (
                        <RowButtons>
                          {absence.lessons > 0 && (
                            <RowButton
                              label="Yerine ver"
                              onClick={() =>
                                setDialog({ kind: "cover", absence })
                              }
                            />
                          )}
                          <RowButton
                            label="Sil"
                            onClick={() => remove(absence)}
                          />
                        </RowButtons>
                      ),
                    },
                  ],
                }),
              ]
            : []),
          listTab({
            id: "skills",
            label: term("skill.plural"),
            source: "staff.skill",
            record: "skill",
            empty: `Henüz ${lower("skill")} yok.`,
            add: { label: `Yeni ${lower("skill")}` },
            columns: [name(), inUse],
          }),
          ...(has("commission")
            ? [
                {
                  ...rulesTab(
                    <Earnings>
                      <CommissionPeriodsCard
                        onOpen={({ startsOn }) =>
                          navigation.navigate({
                            view: "earnings",
                            month: startsOn.slice(0, 7),
                          })
                        }
                        toolbar={
                          <WriteButton
                            type="button"
                            variant={UIVariant.SECONDARY}
                            onClick={() =>
                              navigation.navigate({ view: "earnings" })
                            }
                          >
                            Ayın hakedişini hesapla
                          </WriteButton>
                        }
                      />
                    </Earnings>
                  ),
                  id: "earnings",
                  label: "Hakediş",
                },
                listTab({
                  id: "rules",
                  label: "Kurallar",
                  source: "commission.rule",
                  record: "pay_rule",
                  empty: "Henüz ücret kuralı yok.",
                  emptyHint: `${term("lesson")}, saat ya da kişi başına ne ödendiğini yazın; ay sonunda hakediş buradan hesaplanır.`,
                  add: { label: `Yeni ${lower("payRule")}` },
                  columns: [
                    name(),
                    badge("method", "Nasıl", {}, (value) =>
                      optionOf("pay_rule", "method", value)
                    ),
                    money("amount", "Tutar"),
                    percent("rate", "Oran"),
                    choice("employee", term("staff")),
                    inUse,
                  ],
                }),
              ]
            : []),
        ]}
      />
      {dialog?.kind === "absence" && (
        <AbsenceDialog
          absence={dialog.absence}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            reload();
            void said(`${saved.name}: izin yazıldı.`, reload);
            if (saved.lessons > 0) setDialog({ kind: "cover", absence: saved });
          }}
        />
      )}
      {dialog?.kind === "cover" && (
        <CoverDialog
          absence={dialog.absence}
          onClose={() => setDialog(null)}
          onSaved={(count, who) => {
            reload();
            void said(
              `${String(count)} ${lower("lesson")} ${who} üzerine geçti.`,
              reload
            );
          }}
        />
      )}
    </>
  );
};

export { StaffPage };

import { StatusBadge } from "@handijitcom/ui";
import { useNavigation } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton, RowButtons } from "../buttons";
import { day, inUse, name } from "../columns";
import { PlanDoneDialog, PlanHistoryDialog } from "../dialogs/facility";
import { faultColumns } from "../facility";
import { numberOf, textOf, today, useEngine, useSaid } from "../kit";
import type { Named } from "../kit";
import { ListScreen, listTab } from "../list";
import type { FacilityTab, Route } from "../routes";

/** How often: "Ayda bir", "6 ayda bir", "Yılda bir". */
const everyMonths = (months: number): string =>
  months === 1
    ? "Ayda bir"
    : months === 12
      ? "Yılda bir"
      : `${String(months)} ayda bir`;

/** Arıza ve bakım: the faults by where they stand, and what is looked after on time. */
const FacilityPage = ({
  tab = "open",
}: {
  readonly tab?: FacilityTab;
}): ReactElement => {
  const { lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const said = useSaid();
  const [plan, setPlan] = useState<{
    readonly of: Named;
    readonly at: "done" | "history";
  } | null>(null);
  const [revision, setRevision] = useState(0);
  const again = (): void => setRevision((round) => round + 1);
  const open = (id: string): void => navigation.navigate({ view: "fault", id });
  const faults = (
    id: "open" | "assigned" | "closed" | "all",
    label: string,
    empty: string
  ) =>
    listTab({
      id,
      label,
      source: "facility.request",
      record: "fault",
      ...(id === "all" ? {} : { filters: { status: [id] } }),
      noun: lower("fault"),
      placeholder: `Arıza ya da ${lower("unit")}`,
      empty,
      onOpen: (row) => open(row.id),
      add: { label: `Yeni ${lower("fault")}`, onSaved: open },
      columns: faultColumns({ hasStatus: id === "all" }),
    });
  return (
    <>
      <ListScreen
        title={term("facility")}
        activeId={tab}
        routeOf={(id) => ({ view: "facility", tab: id as FacilityTab })}
        revision={revision}
        testId="facility"
        tabs={[
          faults("open", "Açık", "Bekleyen arıza yok."),
          faults("assigned", "Atandı", "Birine atanmış arıza yok."),
          faults("closed", "Kapandı", "Kapanmış arıza yok."),
          faults("all", "Tümü", "Henüz arıza yazılmamış."),
          listTab({
            id: "plans",
            label: term("maintenance.plural"),
            source: "facility.plan",
            record: "maintenance",
            noun: lower("maintenance"),
            empty: `Henüz ${lower("maintenance")} yok.`,
            emptyHint:
              "Asansör, hidrofor ya da jeneratör gibi belli aralıkla bakılanlar; günü yaklaşınca Bugün'de görünür.",
            add: { label: `Yeni ${lower("maintenance")}` },
            columns: [
              name(),
              name("Yer", "unit_name"),
              {
                key: "months",
                label: "Aralık",
                render: (row) => everyMonths(numberOf(row, "months") ?? 1),
              },
              day("last_on", "Son yapılan"),
              {
                key: "due_on",
                label: "Sıradaki",
                render: (row) => {
                  const due = textOf(row, "due_on");
                  if (due === null) return "Kullanılmıyor";
                  const text = due.split("-").reverse().join(".");
                  return due < today() ? (
                    <StatusBadge tone="danger">{`${text}, gecikti`}</StatusBadge>
                  ) : (
                    text
                  );
                },
              },
              {
                key: "act",
                srLabel: "İşlemler",
                align: "end",
                render: (row) => {
                  const of = { id: row.id, name: String(row["name"]) };
                  return (
                    <RowButtons>
                      <RowButton
                        label="Geçmiş"
                        isWrite={false}
                        onClick={() => setPlan({ of, at: "history" })}
                      />
                      {row["active"] === true && (
                        <RowButton
                          label="Yapıldı"
                          onClick={() => setPlan({ of, at: "done" })}
                        />
                      )}
                    </RowButtons>
                  );
                },
              },
            ],
          }),
          listTab({
            id: "kinds",
            label: term("faultKind.plural"),
            source: "facility.kind",
            record: "fault_kind",
            noun: lower("faultKind"),
            empty: `Henüz ${lower("faultKind")} yok.`,
            add: { label: `Yeni ${lower("faultKind")}` },
            columns: [name("Ad", "label"), inUse],
          }),
        ]}
      />
      {plan?.at === "done" && (
        <PlanDoneDialog
          plan={plan.of}
          onClose={() => setPlan(null)}
          onSaved={() => {
            again();
            void said(`${plan.of.name}: yapıldı olarak yazıldı.`, again);
          }}
        />
      )}
      {plan?.at === "history" && (
        <PlanHistoryDialog
          plan={plan.of}
          onClose={() => setPlan(null)}
          onChanged={(text) => {
            again();
            void said(text, again);
          }}
        />
      )}
    </>
  );
};

export { FacilityPage };

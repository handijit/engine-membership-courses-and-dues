import { WriteButton } from "@handijitcom/app-kit/react";
import { CommissionPeriodsCard } from "@handijitcom/domain-commission/react";
import { UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";

import {
  badge,
  inUse,
  money,
  name,
  percent,
  phone,
  text,
  yesNo,
} from "../columns";
import { Earnings } from "../earnings";
import { useEngine, useOption, useScreenNavigation } from "../kit";
import { ListScreen, listTab, rulesTab } from "../list";
import type { StaffTab } from "../routes";

/** Eğitmenler, öğretmenler, görevliler: who works here, and what they teach. */
const StaffPage = ({
  tab = "active",
}: {
  readonly tab?: StaffTab;
}): ReactElement => {
  const { has, lower, term } = useEngine();
  const navigation = useScreenNavigation();
  const optionOf = useOption();
  const people = {
    source: "staff.employee",
    record: "employee",
    noun: lower("staff"),
    placeholder: "Ad, görev ya da telefon",
    add: { label: `Yeni ${lower("staff")}` },
    columns: [
      name(),
      text("title", "Unvan"),
      phone(),
      yesNo("active", "Çalışıyor"),
    ],
  } as const;
  return (
    <ListScreen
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
        listTab({
          id: "skills",
          label: term("skill.plural"),
          source: "staff.skill",
          record: "skill",
          noun: lower("skill"),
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
                noun: lower("payRule"),
                empty: "Henüz ücret kuralı yok.",
                emptyHint:
                  "Ders, saat ya da kişi başına ne ödendiğini yazın; ay sonunda hakediş buradan hesaplanır.",
                add: { label: `Yeni ${lower("payRule")}` },
                columns: [
                  name(),
                  badge("method", "Nasıl", {}, (value) =>
                    optionOf("pay_rule", "method", value)
                  ),
                  money("amount", "Tutar"),
                  percent("rate", "Oran"),
                  text("employee_name", term("staff")),
                  inUse,
                ],
              }),
            ]
          : []),
      ]}
    />
  );
};

export { StaffPage };

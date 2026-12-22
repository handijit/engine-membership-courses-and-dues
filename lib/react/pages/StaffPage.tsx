import type { ReactElement } from "react";

import { inUse, name, phone, text, yesNo } from "../columns";
import { useEngine } from "../kit";
import { ListScreen, listTab } from "../list";
import type { StaffTab } from "../routes";

/** Eğitmenler, öğretmenler, görevliler: who works here, and what they teach. */
const StaffPage = ({
  tab = "active",
}: {
  readonly tab?: StaffTab;
}): ReactElement => {
  const { lower, term } = useEngine();
  const people = {
    source: "staff.employee",
    record: "employee",
    noun: lower("staff"),
    placeholder: "Ad ya da telefon",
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
      ]}
    />
  );
};

export { StaffPage };

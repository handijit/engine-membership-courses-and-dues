import { ONE_SIZE } from "@handijitcom/engine-membership-courses-and-dues";
import { Reference } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";
import { useState } from "react";

import { count, name, text } from "../columns";
import { BulkIssueDialog, IssueDialog } from "../dialogs/equipment";
import type { Issue } from "../dialogs/equipment";
import { issueColumns, useIssued, useReturn } from "../equipment";
import { useEngine, useOpen } from "../kit";
import type { Page } from "../kit";
import { ListScreen, listTab } from "../list";
import type { EquipmentTab } from "../routes";

/** Malzeme: what is with whom, what is to come back, and the things themselves. */
const EquipmentPage = ({
  tab = "out",
}: {
  readonly tab?: EquipmentTab;
}): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const open = useOpen();
  const [dialog, setDialog] = useState<"one" | "group" | null>(null);
  const [revision, setRevision] = useState(0);
  const again = (): void => setRevision((round) => round + 1);
  const back = useReturn(again);
  const issued = useIssued(again);
  const issues = (
    id: "out" | "collect" | "all",
    label: string,
    empty: string,
    emptyHint?: string
  ) =>
    listTab<Issue>({
      id,
      label,
      empty,
      ...(emptyHint === undefined ? {} : { emptyHint }),
      source: (query) =>
        call<Page<Issue>>("equipment.issues", { ...query, view: id }),
      noun: "kayıt",
      placeholder: `${term("person")} ya da malzeme`,
      add: { label: "Malzeme ver", onClick: () => setDialog("one") },
      columns: [
        {
          key: "name",
          label: term("person"),
          isAlwaysVisible: true,
          render: (row) => (
            <Reference
              text={row.name}
              onOpen={open("person", row.contact) as () => void}
            />
          ),
        },
        ...issueColumns(back.start),
      ],
    });
  return (
    <>
      <ListScreen
        title={term("equipment")}
        activeId={tab}
        routeOf={(id) => ({ view: "equipment", tab: id as EquipmentTab })}
        revision={revision}
        testId="equipment"
        moreActions={
          profile.isModuleOn("program")
            ? [
                {
                  id: "group",
                  label: "Toplu malzeme dağıt",
                  isWrite: true,
                  onSelect: () => setDialog("group"),
                },
              ]
            : []
        }
        tabs={[
          issues("out", "Dağıtılan", "Dağıtılmış malzeme yok."),
          issues(
            "collect",
            "Geri alınacak",
            "Geri alınacak malzeme yok.",
            `Ayrılan ya da ${lower("enrollment")} süresi biten birinde malzeme kalırsa burada görünür.`
          ),
          issues("all", "Tümü", "Henüz malzeme verilmemiş."),
          listTab({
            id: "items",
            label: "Malzeme ve bedenler",
            source: "equipment.item",
            record: "equipment_item",
            noun: lower("equipmentItem"),
            empty: "Henüz malzeme eklenmemiş.",
            initial: { sizes: [{ size: ONE_SIZE, stock: 0 }] },
            add: { label: `Yeni ${lower("equipmentItem")}` },
            columns: [
              name(),
              text("size_names", "Bedenler"),
              count("stock", "Depoda"),
              count("held", "Dağıtılan"),
            ],
          }),
        ]}
      />
      {dialog === "one" && (
        <IssueDialog onClose={() => setDialog(null)} onSaved={issued} />
      )}
      {dialog === "group" && (
        <BulkIssueDialog onClose={() => setDialog(null)} onSaved={issued} />
      )}
      {back.dialog}
    </>
  );
};

export { EquipmentPage };

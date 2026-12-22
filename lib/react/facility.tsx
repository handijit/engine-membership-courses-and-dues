import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { FAULT_STATUSES } from "@handijitcom/engine-membership-courses-and-dues";
import { DataTable, StatusBadge, UISize, UIVariant } from "@handijitcom/ui";
import type { DataTableColumn, StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { day } from "./columns";
import { formFields, textOf, useEngine } from "./kit";
import type { Named, Page, Row } from "./kit";
import type { Route } from "./routes";

const FAULT_TONES: Readonly<Record<string, StatusTone>> = {
  open: "warning",
  assigned: "info",
  closed: "success",
  cancelled: "neutral",
};

/** Where a fault stands, by its word and its colour. */
const faultStatus = (
  row: Row
): { readonly label: string; readonly tone: StatusTone } => {
  const status = String(row["status"]);
  return {
    label: FAULT_STATUSES.find(({ value }) => value === status)?.label ?? "",
    tone: FAULT_TONES[status] ?? "neutral",
  };
};

/** The columns of a list of faults. */
const faultColumns = ({
  hasStatus,
  hasUnit = true,
}: {
  readonly hasStatus: boolean;
  readonly hasUnit?: boolean;
}): readonly DataTableColumn<Row>[] => [
  day("opened_on", "Bildirildi"),
  {
    key: "detail",
    label: "Arıza",
    isAlwaysVisible: true,
    render: (row) => textOf(row, "detail"),
  },
  ...(hasUnit
    ? [
        {
          key: "unit",
          label: "Yer",
          render: (row: Row) => textOf(row, "unit_name"),
        },
      ]
    : []),
  {
    key: "kind",
    label: "Tür",
    render: (row) => textOf(row, "fault_kind_name"),
  },
  {
    key: "assignee",
    label: "Kim bakıyor",
    render: (row) => textOf(row, "assignee") ?? "–",
  },
  ...(hasStatus
    ? [
        {
          key: "status",
          label: "Durum",
          render: (row: Row) => {
            const { label, tone } = faultStatus(row);
            return <StatusBadge tone={tone}>{label}</StatusBadge>;
          },
        },
      ]
    : []),
];

/** Arızalar: a place's own, the newest first. */
const UnitFaults = ({ unit }: { readonly unit: Named }): ReactElement => {
  const { call, lower, recordOf, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [isAdding, setAdding] = useState(false);
  const load = useLoad(
    () =>
      call<Page>("facility.request:list", {
        filters: { unit: [unit.id] },
        limit: 200,
      }),
    [unit.id]
  );
  const open = (id: string): void => navigation.navigate({ view: "fault", id });
  const label = `Yeni ${lower("fault")}`;
  return (
    <>
      <TableCard
        title={term("fault.plural")}
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            size={UISize.SMALL}
            onClick={() => setAdding(true)}
          >
            {label}
          </WriteButton>
        }
      >
        <DataTable<Row>
          label={term("fault.plural")}
          rows={load.data?.rows ?? []}
          getRowKey={({ id }) => id}
          emptyMessage={
            load.isLoading ? "Yükleniyor…" : "Burada arıza yazılmamış."
          }
          onRowActivate={({ id }) => open(id)}
          columns={[...faultColumns({ hasStatus: true, hasUnit: false })]}
        />
      </TableCard>
      {isAdding && (
        <ProgramRecordDialog
          record="fault"
          row={null}
          fields={formFields(recordOf("fault"))}
          initial={{ unit: unit.id, unit_name: unit.name }}
          title={label}
          onClose={() => setAdding(false)}
          onSaved={(row) => open(String(row.id))}
        />
      )}
    </>
  );
};

export { faultColumns, faultStatus, UnitFaults };

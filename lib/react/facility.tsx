import { ProgramRecordDialog } from "@handijitcom/app-kit/program-react";
import { TableCard, WriteButton } from "@handijitcom/app-kit/react";
import { FAULT_STATUSES } from "@handijitcom/engine-membership-courses-and-dues";
import { DataTable, StatusBadge, UISize, UIVariant } from "@handijitcom/ui";
import type { DataTableColumn, StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useRecordColumns } from "./cells";
import { count, day, text } from "./columns";
import {
  formFields,
  textOf,
  useEngine,
  useHistory,
  useScreenNavigation,
} from "./kit";
import type { Named, Row } from "./kit";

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

/** Whether a fault may still be put right: one that is closed stays as it was closed. */
const isOpenFault = (row: Row): boolean =>
  row["status"] !== "closed" && row["status"] !== "cancelled";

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
    key: "fault_kind",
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
  count("days", "Geçen gün", "0"),
  text("reporter_name", "Bildiren"),
];

/** Arızalar: a place's own, the newest first. */
const UnitFaults = ({
  unit,
  reporter,
}: {
  readonly unit: Named;
  /** Who lives there: a new fault is theirs until another is written. */
  readonly reporter: Named | null;
}): ReactElement => {
  const { lower, recordOf, term } = useEngine();
  const navigation = useScreenNavigation();
  const [isAdding, setAdding] = useState(false);
  const load = useHistory<Row>("facility.request:list", {
    filters: { unit: [unit.id] },
  });
  const open = (id: string): void => navigation.navigate({ view: "fault", id });
  const label = `Yeni ${lower("fault")}`;
  const columns = useRecordColumns(
    "fault",
    faultColumns({ hasStatus: true, hasUnit: false }),
    {
      onOpen: ({ id }) => open(id),
      isOpen: isOpenFault,
      onChanged: load.reload,
    }
  );
  return (
    <>
      <TableCard
        {...load.footer}
        title={term("fault.plural")}
        toolbar={
          <WriteButton
            isNew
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
          rows={load.rows}
          getRowKey={({ id }) => id}
          emptyMessage={
            load.error ??
            (load.isLoading ? "Yükleniyor…" : "Burada arıza yazılmamış.")
          }
          onRowActivate={({ id }) => open(id)}
          columns={columns}
        />
      </TableCard>
      {isAdding && (
        <ProgramRecordDialog
          record="fault"
          row={null}
          fields={formFields(recordOf("fault"))}
          initial={{
            unit: unit.id,
            unit_name: unit.name,
            ...(reporter === null
              ? {}
              : { reporter: reporter.id, reporter_name: reporter.name }),
          }}
          title={label}
          onClose={() => setAdding(false)}
          onSaved={(row) => open(String(row.id))}
        />
      )}
    </>
  );
};

export { faultColumns, faultStatus, isOpenFault, UnitFaults };

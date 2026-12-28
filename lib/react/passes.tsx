import { TableCard } from "@handijitcom/app-kit/react";
import { DataTable, formatDateTime, StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { ONE_LINE } from "./columns";
import { useHistory } from "./kit";

/** A pass of the door (`gate.passes`). */
type Pass = {
  readonly id: string;
  readonly at: string;
  readonly direction: "in" | "out";
  readonly isAllowed: boolean;
  readonly message: string;
  readonly warning: string | null;
  readonly contact: string | null;
  readonly name: string | null;
  readonly isTakenBack: boolean;
  readonly override: string | null;
};

const PASS_COLUMNS: readonly DataTableColumn<Pass>[] = [
  {
    key: "at",
    readOnly: "log",
    label: "Gün ve saat",
    isAlwaysVisible: true,
    className: ONE_LINE,
    render: ({ at }) => formatDateTime(at),
  },
  {
    key: "result",
    readOnly: "log",
    label: "Sonuç",
    render: ({ direction, isAllowed, isTakenBack }) => (
      <StatusBadge
        tone={isTakenBack ? "neutral" : isAllowed ? "success" : "danger"}
      >
        {isTakenBack
          ? "Geri alındı"
          : !isAllowed
            ? "Giriş reddedildi"
            : direction === "in"
              ? "Girdi"
              : "Çıktı"}
      </StatusBadge>
    ),
  },
  {
    key: "why",
    readOnly: "log",
    label: "Açıklama",
    render: ({ isAllowed, message, override, warning }) =>
      override ?? (isAllowed ? (warning ?? "–") : message),
  },
];

/** Girişler: when a person came and went, and why they were refused. */
const PassTable = ({ person }: { readonly person: string }): ReactElement => {
  const page = useHistory<Pass>("gate.passes", { contact: person });
  return (
    <TableCard {...page.footer}>
      <DataTable<Pass>
        label="Girişler"
        rows={page.rows}
        getRowKey={(row) => row.id}
        emptyMessage={page.error ?? "Henüz girişi yok."}
        columns={[...PASS_COLUMNS]}
      />
    </TableCard>
  );
};

export type { Pass };
export { PASS_COLUMNS, PassTable };

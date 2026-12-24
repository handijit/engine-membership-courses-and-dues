import { formatDay } from "@handijitcom/app-kit";
import { TableCard } from "@handijitcom/app-kit/react";
import { DataTable } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { useHistory } from "./kit";

type LogDay = {
  readonly id: string;
  readonly day: string;
  readonly text: string;
};

/** Günlük: what was written of a person, a line a day. */
const LogTable = ({ person }: { readonly person: string }): ReactElement => {
  const page = useHistory<LogDay>("logbook.history", { contact: person });
  return (
    <TableCard {...page.footer}>
      <DataTable<LogDay>
        label="Günlük"
        rows={page.rows}
        getRowKey={(row) => row.id}
        emptyMessage={page.error ?? "Henüz günlük yazılmamış."}
        columns={[
          {
            key: "day",
            readOnly: "page",
            label: "Gün",
            isAlwaysVisible: true,
            render: ({ day }) => formatDay(day),
          },
          {
            key: "text",
            readOnly: "page",
            label: "Yazılanlar",
            render: ({ text }) => text,
          },
        ]}
      />
    </TableCard>
  );
};

export { LogTable };

import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { TableCard } from "@handijitcom/app-kit/react";
import { DataTable } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { LIST_LIMIT, useEngine } from "./kit";
import type { Page } from "./kit";

type LogDay = {
  readonly id: string;
  readonly day: string;
  readonly text: string;
};

/** Günlük: what was written of a person, a line a day. */
const LogTable = ({ person }: { readonly person: string }): ReactElement => {
  const { call } = useEngine();
  const page = useLoad(
    () =>
      call<Page<LogDay>>("logbook.history", {
        contact: person,
        limit: LIST_LIMIT,
      }),
    [person]
  );
  return (
    <TableCard>
      <DataTable<LogDay>
        label="Günlük"
        rows={[...(page.data?.rows ?? [])]}
        getRowKey={(row) => row.id}
        emptyMessage={page.error ?? "Henüz günlük yazılmamış."}
        columns={[
          {
            key: "day",
            label: "Gün",
            isAlwaysVisible: true,
            render: ({ day }) => formatDay(day),
          },
          { key: "text", label: "Yazılanlar", render: ({ text }) => text },
        ]}
      />
    </TableCard>
  );
};

export { LogTable };

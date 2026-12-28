import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { TableCard, WriteButton } from "@handijitcom/app-kit/react";
import { DataTable, toast, UISize, UIVariant } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton } from "./buttons";
import { IssueDialog, ReturnDialog } from "./dialogs/equipment";
import type { Issue } from "./dialogs/equipment";
import { attempt, useEngine, useSaid } from "./kit";
import type { Page } from "./kit";

/** Taking a thing back: at once when it is one piece, asked how many otherwise. */
const useReturn = (
  onChanged: () => void
): {
  readonly start: (issue: Issue) => void | Promise<void>;
  /** Puts a thing taken back by mistake with its person again. */
  readonly undo: (issue: Issue) => Promise<void>;
  readonly dialog: ReactElement | null;
} => {
  const { call } = useEngine();
  const said = useSaid();
  const [issue, setIssue] = useState<Issue | null>(null);
  const done = ({ item, name }: Issue, returned: string): void => {
    onChanged();
    void said(`${name}: ${item} geri alındı.`, onChanged, () =>
      call("equipment.return.reverse", { issue: returned })
    );
  };
  return {
    start: (row) =>
      row.qty > 1
        ? setIssue(row)
        : attempt(async () => {
            done(
              row,
              await call<string>("equipment.return", { issue: row.id, qty: 1 })
            );
          }),
    undo: ({ id, item, name }) =>
      attempt(async () => {
        await call("equipment.return.reverse", { issue: id });
        onChanged();
        toast.success(`${item} yeniden ${name} üzerinde.`);
      }),
    dialog:
      issue === null ? null : (
        <ReturnDialog
          issue={issue}
          onClose={() => setIssue(null)}
          onSaved={(returned) => done(issue, returned)}
        />
      ),
  };
};

/** Says what was handed out, with its own "Geri al". */
const useIssued = (
  onChanged: () => void
): ((text: string, issues: readonly string[]) => void) => {
  const { call } = useEngine();
  const said = useSaid();
  return (text, issues) => {
    onChanged();
    void said(text, onChanged, () =>
      call("equipment.issue.reverse", { issues })
    );
  };
};

/** The columns of what was handed out, but whom it was given to. */
const issueColumns = (
  onReturn: (issue: Issue) => void | Promise<void>,
  onUndo: (issue: Issue) => void | Promise<void>
): readonly DataTableColumn<Issue>[] => [
  {
    key: "item",
    readOnly: "final",
    label: "Malzeme",
    isAlwaysVisible: true,
    render: ({ item }) => item,
  },
  {
    key: "size",
    readOnly: "final",
    label: "Beden",
    render: ({ size }) => size,
  },
  {
    key: "qty",
    readOnly: "final",
    label: "Adet",
    isNumeric: true,
    render: ({ qty }) => qty,
  },
  {
    key: "issuedOn",
    readOnly: "final",
    label: "Verildi",
    render: ({ issuedOn }) => formatDay(issuedOn),
  },
  {
    key: "returnedOn",
    readOnly: "final",
    label: "Geri alındı",
    render: ({ returnedOn }) =>
      returnedOn === null ? "–" : formatDay(returnedOn),
  },
  {
    key: "act",
    srLabel: "İşlemler",
    align: "end",
    render: (issue) =>
      issue.returnedOn === null ? (
        <RowButton label="Teslim al" onClick={() => onReturn(issue)} />
      ) : (
        <RowButton
          label="Teslim almayı geri al"
          onClick={() => onUndo(issue)}
        />
      ),
  },
];

/** Malzeme: what a person holds and what they gave back. */
const PersonEquipment = ({
  person,
  name,
}: {
  readonly person: string;
  readonly name: string;
}): ReactElement => {
  const { call, print, term } = useEngine();
  const [isGiving, setGiving] = useState(false);
  const load = useLoad(
    () =>
      call<Page<Issue>>("equipment.issues", {
        view: "all",
        contact: person,
        limit: 200,
      }),
    [person]
  );
  const back = useReturn(load.reload);
  const issued = useIssued(load.reload);
  const rows = load.data?.rows ?? [];
  return (
    <TableCard
      title={term("equipment")}
      toolbar={
        <>
          {rows.some(({ returnedOn }) => returnedOn === null) && (
            <WriteButton
              type="button"
              isWrite={false}
              variant={UIVariant.SECONDARY}
              size={UISize.SMALL}
              onClick={() =>
                print({
                  output: "issue-list",
                  record: person,
                  layout: "A4",
                })
              }
            >
              Teslim listesi yazdır
            </WriteButton>
          )}
          <WriteButton
            isNew
            type="button"
            variant={UIVariant.SECONDARY}
            size={UISize.SMALL}
            onClick={() => setGiving(true)}
          >
            Malzeme ver
          </WriteButton>
        </>
      }
    >
      <DataTable<Issue>
        label={term("equipment")}
        rows={[...rows]}
        getRowKey={({ id }) => id}
        emptyMessage={load.error ?? "Verilmiş malzeme yok."}
        columns={[...issueColumns(back.start, back.undo)]}
      />
      {isGiving && (
        <IssueDialog
          person={{ id: person, name }}
          onClose={() => setGiving(false)}
          onSaved={issued}
        />
      )}
      {back.dialog}
    </TableCard>
  );
};

export { issueColumns, PersonEquipment, useIssued, useReturn };

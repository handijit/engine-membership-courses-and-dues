import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  Select,
} from "@handijitcom/ui";
import { selectCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  DayField,
  emptyText,
  NumberField,
  RecordChoice,
  today,
  useEngine,
  useFresh,
  useSave,
} from "../kit";
import type { Named, Stay } from "../kit";

/** What was handed out (`equipment.issues`). */
type Issue = {
  readonly id: string;
  readonly contact: string;
  readonly name: string;
  readonly variant: string;
  readonly item: string;
  readonly size: string;
  readonly qty: number;
  readonly issuedOn: string;
  readonly returnedOn: string | null;
};
type Size = {
  readonly id: string;
  readonly size: string;
  readonly stock: number;
};

const NOBODY = "none";
const sizeText = ({ size, stock }: Size): string =>
  `${size} (depoda ${String(stock)})`;

/** The sizes of the item picked, never the last one's; one size alone is picked by itself. */
const useSizes = (item: Named | null) => {
  const { call } = useEngine();
  const load = useFresh(
    async () =>
      item === null
        ? []
        : call<readonly Size[]>("equipment.sizes", { item: item.id }),
    [item?.id]
  );
  return { load, sizes: load.data ?? [] };
};

/** Malzeme ver: one thing to one person. */
const IssueDialog = ({
  person: given,
  onClose,
  onSaved,
}: {
  /** Whom it is given to, when the dialog opens from their card. */
  readonly person?: Named;
  readonly onClose: () => void;
  readonly onSaved: (text: string, issues: readonly string[]) => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const [person, setPerson] = useState<Named | null>(given ?? null);
  const [item, setItem] = useState<Named | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [qty, setQty] = useState("1");
  const [day, setDay] = useState(today());
  const { load, sizes } = useSizes(item);
  const variant = picked ?? (sizes.length === 1 ? (sizes[0] as Size).id : null);
  const save = useSave(["contact", "item", "variant", "qty", "day"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={
        given === undefined ? "Malzeme ver" : `Malzeme ver · ${given.name}`
      }
      submitLabel="Malzeme ver"
      isSubmitting={save.isSaving}
      reads={[load]}
      error={save.error}
      onSubmit={async () => {
        let issues: readonly string[] = [];
        const isDone = await save.run(
          async () => {
            issues = await call<readonly string[]>("equipment.issue", {
              day,
              rows: [{ contact: person?.id, variant, qty: Number(qty) }],
            });
          },
          {
            contact: person === null && `${term("person")} seçin.`,
            item: item === null && "Malzeme seçin.",
            variant: item !== null && variant === null && "Beden seçin.",
            qty: Number(qty) < 1 && "En az 1 yazın.",
          }
        );
        if (!isDone) return;
        onClose();
        onSaved(
          `${(person as Named).name}: ${(item as Named).name} verildi.`,
          issues
        );
      }}
      size="compact"
      testId="issue-dialog"
    >
      <FormGrid>
        {given === undefined && (
          <FormGridItem span={12}>
            <RecordChoice
              channel="party.contact"
              label={term("person")}
              isRequired
              filters={{ status: ["active"] }}
              value={person}
              onChange={setPerson}
              error={save.fieldError("contact")}
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <RecordChoice
            channel="equipment.item"
            label={term("equipmentItem")}
            placeholder="Ad"
            isRequired
            value={item}
            onChange={(row) => {
              setItem(row);
              setPicked(null);
            }}
            error={save.fieldError("item")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Beden" isRequired error={save.fieldError("variant")}>
            {(props) => (
              <Select<string>
                {...props}
                label="Beden"
                isDisabled={item === null}
                placeholder={item === null ? "Önce malzeme seçin" : "Seçin"}
                options={sizes.map((size) => ({
                  value: size.id,
                  label: sizeText(size),
                }))}
                value={variant ?? ""}
                onChange={setPicked}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <NumberField
            label="Adet"
            value={qty}
            onChange={setQty}
            error={save.fieldError("qty")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="Verildiği gün"
            value={day}
            max={today()}
            onChange={setDay}
            error={save.fieldError("day")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Toplu malzeme dağıt: one thing to a group, each in their own size. */
const BulkIssueDialog = ({
  onClose,
  onSaved,
}: {
  readonly onClose: () => void;
  readonly onSaved: (text: string, issues: readonly string[]) => void;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const [group, setGroup] = useState<Named | null>(null);
  const [item, setItem] = useState<Named | null>(null);
  const [picked, setPicked] = useState<Readonly<Record<string, string>>>({});
  const { load, sizes } = useSizes(item);
  const members = useFresh(
    async () =>
      group === null
        ? []
        : (
            await call<readonly Stay[]>("program.group.members", {
              group: group.id,
            })
          ).filter(({ isNow }) => isNow),
    [group?.id]
  );
  const only = sizes.length === 1 ? (sizes[0] as Size).id : NOBODY;
  const sizeOf = (contact: string): string => picked[contact] ?? only;
  const rows = (members.data ?? []).flatMap(({ contact }) =>
    sizeOf(contact) === NOBODY ? [] : [{ contact, variant: sizeOf(contact) }]
  );
  const save = useSave(["group", "item"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Toplu malzeme dağıt"
      submitLabel={
        rows.length === 0 ? "Dağıt" : `${String(rows.length)} kişiye dağıt`
      }
      isSubmitting={save.isSaving}
      reads={[load, members]}
      error={save.error}
      onSubmit={async () => {
        let issues: readonly string[] = [];
        const isDone = await save.run(
          async () => {
            issues = await call<readonly string[]>("equipment.issue", { rows });
          },
          {
            group: group === null && `${term("group")} seçin.`,
            item: item === null && "Malzeme seçin.",
            rows:
              group !== null &&
              item !== null &&
              rows.length === 0 &&
              "En az bir kişinin bedenini seçin.",
          }
        );
        if (!isDone) return;
        onClose();
        onSaved(
          `${String(rows.length)} kişiye ${(item as Named).name} verildi.`,
          issues
        );
      }}
      testId="bulk-issue-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <RecordChoice
            channel="program.group"
            label={term("group")}
            placeholder="Ad"
            isRequired
            filters={{ status: ["open"] }}
            value={group}
            onChange={(row) => {
              setGroup(row);
              setPicked({});
            }}
            error={save.fieldError("group")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <RecordChoice
            channel="equipment.item"
            label={term("equipmentItem")}
            placeholder="Ad"
            isRequired
            value={item}
            onChange={(row) => {
              setItem(row);
              setPicked({});
            }}
            error={save.fieldError("item")}
          />
        </FormGridItem>
        {group !== null && item !== null && (
          <FormGridItem span={12}>
            <DataTable<Stay>
              label="Kime hangi beden"
              rows={[...(members.data ?? [])]}
              getRowKey={({ contact }) => contact}
              emptyMessage={emptyText(members, `Bu ${lower("group")} boş.`)}
              columns={[
                {
                  key: "name",
                  readOnly: "page",
                  label: term("person"),
                  isAlwaysVisible: true,
                  render: ({ name }) => name,
                },
                {
                  key: "size",
                  label: "Beden",
                  edit: selectCell<Stay, string>({
                    options: [
                      { value: NOBODY, label: "Verilmeyecek" },
                      ...sizes.map((size) => ({
                        value: size.id,
                        label: sizeText(size),
                      })),
                    ],
                    value: ({ contact }) => sizeOf(contact),
                    onSave: ({ contact }, size) => {
                      setPicked((before) => ({
                        ...before,
                        [contact]: size ?? NOBODY,
                      }));
                    },
                  }),
                  render: ({ contact }) => {
                    const size = sizes.find(({ id }) => id === sizeOf(contact));
                    return size === undefined ? "Verilmeyecek" : sizeText(size);
                  },
                },
              ]}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Geri al: how many of them came back, and when. */
const ReturnDialog = ({
  issue,
  onClose,
  onSaved,
}: {
  readonly issue: Issue;
  readonly onClose: () => void;
  /** The row of what came back. */
  readonly onSaved: (returned: string) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [qty, setQty] = useState(String(issue.qty));
  const [day, setDay] = useState(today());
  const save = useSave(["qty", "day"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Malzemeyi teslim al · ${issue.name}`}
      submitLabel="Teslim al"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        let returned = "";
        const isDone = await save.run(
          async () => {
            returned = await call<string>("equipment.return", {
              issue: issue.id,
              qty: Number(qty),
              day,
            });
          },
          { qty: Number(qty) < 1 && "En az 1 yazın." }
        );
        if (!isDone) return;
        onClose();
        onSaved(returned);
      }}
      size="compact"
      testId="return-dialog"
    >
      <p>
        {issue.item} · {issue.size}, üzerinde {issue.qty} tane
      </p>
      <FormGrid>
        <FormGridItem span={6}>
          <NumberField
            label="Gelen adet"
            value={qty}
            onChange={setQty}
            error={save.fieldError("qty")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="Geldiği gün"
            value={day}
            min={issue.issuedOn}
            max={today()}
            onChange={setDay}
            error={save.fieldError("day")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { Issue };
export { BulkIssueDialog, IssueDialog, ReturnDialog };

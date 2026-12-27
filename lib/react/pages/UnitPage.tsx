import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  formatBalance,
  RecordPage,
  Reference,
  TableCard,
} from "@handijitcom/app-kit/react";
import { HELD_KINDS } from "@handijitcom/engine-membership-courses-and-dues";
import {
  ConfirmDialog,
  DataTable,
  formatPhone,
  StatusBadge,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useCardCells } from "../cells";
import { HolderDialog, UnitMoveDialog } from "../dialogs/holder";
import type { HolderRole } from "../dialogs/holder";
import { UnitFaults } from "../facility";
import { Facts } from "../facts";
import {
  attempt,
  capital,
  numberOf,
  textOf,
  useEngine,
  useOpen,
  useOption,
  useScreenNavigation,
} from "../kit";
import type { Named, Row } from "../kit";
import { useSlots } from "../slots";

/** One who holds the flat or held it (`units.history`). */
type Holding = {
  readonly id: string;
  readonly role: HolderRole;
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
  readonly account: string;
  readonly from: string;
  readonly to: string | null;
  readonly isNow: boolean;
  readonly balance: number;
};

type Dialog =
  | { readonly kind: "edit" | "move" | "remove" }
  | { readonly kind: "holder"; readonly role: HolderRole };

/** Daire, derslik: the place, and of a flat who owned and lived in it since when. */
const UnitPage = ({
  id,
  tab,
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const navigation = useScreenNavigation();
  const optionOf = useOption();
  const open = useOpen();
  const slots = useSlots();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const load = useLoad(
    async () => ({
      row: await call<Row>("units.unit:get", id),
      history: await call<readonly Holding[]>("units.history", { unit: id }),
    }),
    [id]
  );
  const cardCell = useCardCells("contact", load.reload);
  const { row = null, history = [] } = load.data ?? {};
  const isFlat = HELD_KINDS.includes(String(row?.["kind"]));
  const named: Named = {
    id,
    name: row === null ? term("unit") : String(row["path"]),
  };
  const now = history.filter(({ isNow }) => isNow);
  const holderOf = (role: HolderRole): Named | null => {
    const found = now.find((each) => each.role === role);
    return found === undefined ? null : { id: found.contact, name: found.name };
  };
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    load.reload();
  };
  const changeOf = (role: HolderRole) => ({
    label:
      holderOf(role) === null
        ? `${term(`role.${role}`)} ekle`
        : `${term(`role.${role}`)} değiştir`,
    isNew: holderOf(role) === null,
    isWrite: true,
    onSelect: () => setDialog({ kind: "holder", role }),
  });
  const owed = row === null ? 0 : (numberOf(row, "owed") ?? 0);
  const fields = [
    "kind",
    ...(isFlat ? ["land_share", "gross_m2", "people_count"] : ["capacity"]),
    "note",
  ];
  const first = changeOf(holderOf("owner") === null ? "owner" : "tenant");
  return (
    <>
      <RecordPage
        title={named.name}
        {...(row === null
          ? {}
          : {
              ...(isFlat
                ? {
                    status: {
                      label: owed === 0 ? "Hesabı kapalı" : formatBalance(owed),
                      tone:
                        owed > 0 ? ("warning" as const) : ("success" as const),
                    },
                  }
                : {}),
              meta: [
                optionOf("unit", "kind", row["kind"]),
                optionOf("unit", "holding", row["holding"]),
                textOf(row, "occupant"),
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: term("unit.plural"),
          onClick: () => navigation.navigate({ view: "units" }),
        }}
        {...(isFlat
          ? {
              nextStep: {
                label: first.label,
                isNew: first.isNew,
                isWrite: true,
                onClick: first.onSelect,
              },
            }
          : {})}
        actions={[
          {
            id: "edit",
            label: "Düzenle",
            isWrite: true,
            onSelect: () => setDialog({ kind: "edit" }),
          },
          ...(isFlat && holderOf("owner") !== null
            ? [{ id: "owner", ...changeOf("owner") }]
            : []),
          ...(isFlat && now.length > 0
            ? [
                {
                  id: "move",
                  label: `Başka ${lower("apartment")} için taşı`,
                  isWrite: true,
                  onSelect: () => setDialog({ kind: "move" }),
                },
              ]
            : []),
          {
            id: "remove",
            label: `${capital(lower("unit.acc"))} sil`,
            isDanger: true,
            isWrite: true,
            onSelect: () => setDialog({ kind: "remove" }),
          },
        ]}
        {...(tab === undefined ? {} : { activeTabId: tab })}
        onTabChange={(next) =>
          navigation.replace({ view: "unit", id, tab: next })
        }
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId="unit"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              row === null ? null : (
                <>
                  <Facts
                    title="Bilgiler"
                    record="unit"
                    row={row}
                    fields={fields}
                    onEdit={() => setDialog({ kind: "edit" })}
                  />
                  {isFlat && (
                    <TableCard title="Malik ve kiracılar">
                      <DataTable<Holding>
                        label="Malik ve kiracılar"
                        rows={history}
                        getRowKey={(each) => each.id}
                        emptyMessage="Henüz malik yazılmamış."
                        columns={[
                          {
                            key: "name",
                            readOnly: "page",
                            label: "Ad",
                            isAlwaysVisible: true,
                            render: (each) => (
                              <Reference
                                text={each.name}
                                onOpen={open("person", each.contact)}
                              />
                            ),
                          },
                          {
                            key: "role",
                            readOnly: "page",
                            label: "Rolü",
                            render: (each) => term(`role.${each.role}`),
                          },
                          {
                            key: "phone",
                            label: "Telefon",
                            ...cardCell<Holding>("phone", {
                              of: ({ contact }) => contact,
                              value: ({ phone }) => phone,
                            }),
                            render: (each) =>
                              each.phone === null
                                ? "–"
                                : formatPhone(each.phone),
                          },
                          {
                            key: "from",
                            readOnly: "log",
                            label: "Başlangıç",
                            render: (each) => formatDay(each.from),
                          },
                          {
                            key: "to",
                            readOnly: "log",
                            label: "Bitiş",
                            render: (each) =>
                              each.to === null ? (
                                <StatusBadge tone="info">Sürüyor</StatusBadge>
                              ) : (
                                formatDay(each.to)
                              ),
                          },
                          {
                            key: "balance",
                            readOnly: "computed",
                            label: "Hesap",
                            isNumeric: true,
                            render: (each) => (
                              <Reference
                                text={
                                  each.balance === 0
                                    ? "Hesabı kapalı"
                                    : formatBalance(each.balance)
                                }
                                onOpen={open("account", each.account)}
                              />
                            ),
                          },
                        ]}
                      />
                    </TableCard>
                  )}
                </>
              ),
          },
          ...(profile.isModuleOn("facility")
            ? [
                {
                  id: "faults",
                  label: term("fault.plural"),
                  frame: "cards" as const,
                  content: row === null ? null : <UnitFaults unit={named} />,
                },
              ]
            : []),
          ...(slots.unitTabs ?? []).map(({ render, ...slot }) => ({
            ...slot,
            frame: "cards" as const,
            content: render(id),
          })),
        ]}
      />
      {row === null || dialog === null ? null : dialog.kind === "edit" ? (
        <ProgramRecordDialog
          record="unit"
          row={row}
          fields={["name", "parent", ...fields.slice(1)]}
          title={named.name}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "holder" ? (
        <HolderDialog
          unit={named}
          role={dialog.role}
          current={holderOf(dialog.role)}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "move" ? (
        <UnitMoveDialog
          unit={named}
          people={[
            ...new Map(
              now.map(({ contact, name }) => [contact, { id: contact, name }])
            ).values(),
          ]}
          onClose={close}
          onSaved={changed}
        />
      ) : (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${named.name} silinsin mi?`}
          description={`Listeden kalkar. Malik ya da kiracı kaydı olan ${lower("unit")} silinmez.`}
          confirmLabel="Sil"
          onClose={close}
          onConfirm={() =>
            attempt(async () => {
              await call("units.unit:remove", { id, version: row.version });
              navigation.navigate({ view: "units" });
              toast.success(`${named.name} silindi.`);
            })
          }
        />
      )}
    </>
  );
};

export { UnitPage };

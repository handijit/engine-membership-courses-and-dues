import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { RecordPage, Reference, TableCard } from "@handijitcom/app-kit/react";
import {
  ConfirmDialog,
  DataTable,
  formatPhone,
  StatusBadge,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ONE_LINE } from "../columns";
import { useCardCells } from "../cells";
import { MemberDialog } from "../dialogs/member";
import { Facts } from "../facts";
import {
  attempt,
  capital,
  GROUP_TONES,
  textOf,
  useEngine,
  useOpen,
  useOption,
  useScreenNavigation,
} from "../kit";
import type { Named, Row, Stay } from "../kit";
import { StayActions } from "./PersonPage";

const PLACE_FIELDS = [
  "name",
  "period",
  "service",
  "skill",
  "level",
  "instructor",
  "room",
] as const;
const RULE_FIELDS = [
  "code",
  "kind",
  "capacity",
  "staff_ratio",
  "birth_year_from",
  "birth_year_to",
  "status",
] as const;

type Dialog =
  | { readonly kind: "place" | "rules" | "add" | "remove" }
  | { readonly kind: "move" | "leave"; readonly stay: Stay };

/** Grup: who is in it since when, who teaches it, where and for whom it is. */
const GroupPage = ({
  id,
  tab = "members",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, has, lower, profile, term } = useEngine();
  const placeFields = [
    ...PLACE_FIELDS,
    ...(has("handover") ? ["arrives_at"] : []),
  ];
  const navigation = useScreenNavigation();
  const open = useOpen();
  const optionOf = useOption();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const load = useLoad(
    async () => ({
      row: await call<Row>("program.group:get", id),
      stays: await call<readonly Stay[]>("program.group.members", {
        group: id,
      }),
    }),
    [id]
  );
  const cardCell = useCardCells("contact", load.reload);
  const { row = null, stays = [] } = load.data ?? {};
  const named: Named = {
    id,
    name: row === null ? term("group") : String(row["name"]),
  };
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    load.reload();
  };
  const isClosed = row?.["status"] === "closed";
  const add = {
    label: `${term("person")} ekle`,
    onClick: () => setDialog({ kind: "add" }),
  };
  return (
    <>
      <RecordPage
        title={named.name}
        {...(row === null
          ? {}
          : {
              status: {
                label: optionOf("group", "status", row["status"]),
                tone: GROUP_TONES[String(row["status"])] ?? "neutral",
              },
              meta: [
                textOf(row, "period_name"),
                textOf(row, "level_name"),
                textOf(row, "instructor_name"),
                `Doluluk ${textOf(row, "fill") ?? "0"}`,
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: term("group.plural"),
          onClick: () => navigation.navigate({ view: "groups" }),
        }}
        {...(isClosed
          ? {}
          : { nextStep: { ...add, isNew: true, isWrite: true } })}
        actions={[
          {
            id: "edit",
            label: "Düzenle",
            isWrite: true,
            onSelect: () => setDialog({ kind: "place" }),
          },
          ...(profile.menu.includes("assessment")
            ? [
                {
                  id: "marks",
                  label: "Not gir",
                  onSelect: () =>
                    navigation.navigate({ view: "marks", group: id }),
                },
              ]
            : []),
          {
            id: "remove",
            label: `${capital(lower("group.acc"))} sil`,
            isDanger: true,
            isWrite: true,
            onSelect: () => setDialog({ kind: "remove" }),
          },
        ]}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "group", id, tab: next })
        }
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId="group"
        tabs={[
          {
            id: "members",
            label: term("person.plural"),
            count: stays.filter(({ isNow }) => isNow).length,
            frame: "cards",
            content: (
              <TableCard>
                <DataTable<Stay>
                  label={term("person.plural")}
                  rows={stays}
                  getRowKey={(stay) => stay.id}
                  emptyMessage="Henüz kimse yok."
                  columns={[
                    {
                      key: "name",
                      readOnly: "page",
                      label: "Ad",
                      isAlwaysVisible: true,
                      render: (stay) => (
                        <Reference
                          text={stay.name}
                          onOpen={open("person", stay.contact)}
                        />
                      ),
                    },
                    {
                      key: "phone",
                      label: "Telefon",
                      ...cardCell<Stay>("phone", {
                        of: ({ contact }) => contact,
                        value: ({ phone }) => phone,
                      }),
                      className: ONE_LINE,
                      render: (stay) =>
                        stay.phone === null ? "–" : formatPhone(stay.phone),
                    },
                    {
                      key: "birth",
                      label: "Doğum tarihi",
                      ...cardCell<Stay>("birth_date", {
                        of: ({ contact }) => contact,
                        value: ({ birthDate }) => birthDate,
                      }),
                      render: (stay) =>
                        stay.birthDate === null
                          ? "–"
                          : formatDay(stay.birthDate),
                    },
                    {
                      key: "from",
                      readOnly: "log",
                      label: "Başlangıç",
                      render: (stay) => formatDay(stay.from),
                    },
                    {
                      key: "to",
                      readOnly: "log",
                      label: "Bitiş",
                      render: (stay) =>
                        stay.to === null ? (
                          <StatusBadge tone="info">Sürüyor</StatusBadge>
                        ) : (
                          formatDay(stay.to)
                        ),
                    },
                    {
                      key: "actions",
                      srLabel: "İşlemler",
                      isPrintHidden: true,
                      render: (stay) => (
                        <StayActions
                          stay={stay}
                          onMove={() => setDialog({ kind: "move", stay })}
                          onLeave={() => setDialog({ kind: "leave", stay })}
                        />
                      ),
                    },
                  ]}
                />
              </TableCard>
            ),
          },
          {
            id: "summary",
            label: "Bilgiler",
            frame: "cards",
            content:
              row === null ? null : (
                <>
                  <Facts
                    title="Yeri ve zamanı"
                    record="group"
                    row={row}
                    fields={placeFields.slice(1)}
                    openers={{ room: open("unit", textOf(row, "room")) }}
                    onEdit={() => setDialog({ kind: "place" })}
                  />
                  <Facts
                    title="Kontenjan ve yaş"
                    record="group"
                    row={row}
                    fields={RULE_FIELDS}
                    onEdit={() => setDialog({ kind: "rules" })}
                  />
                </>
              ),
          },
        ]}
      />
      {row === null || dialog === null ? null : dialog.kind === "place" ||
        dialog.kind === "rules" ? (
        <ProgramRecordDialog
          record="group"
          row={row}
          fields={dialog.kind === "place" ? placeFields : RULE_FIELDS}
          title={named.name}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "add" ? (
        <MemberDialog
          person={null}
          from={null}
          to={named}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "move" || dialog.kind === "leave" ? (
        <MemberDialog
          person={{ id: dialog.stay.contact, name: dialog.stay.name }}
          from={named}
          to={null}
          isLeaving={dialog.kind === "leave"}
          onClose={close}
          onSaved={changed}
        />
      ) : (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${named.name} silinsin mi?`}
          description={`Yalnız hiç kimsenin eklenmediği ${lower("group")} silinir; ötekinin durumunu Kapandı yapın.`}
          confirmLabel="Sil"
          onClose={close}
          onConfirm={() =>
            attempt(async () => {
              await call("program.group:remove", { id, version: row.version });
              navigation.navigate({ view: "groups" });
              toast.success(`${named.name} silindi.`);
            })
          }
        />
      )}
    </>
  );
};

export { GroupPage };

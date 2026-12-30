import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { RecordPage, TableCard } from "@handijitcom/app-kit/react";
import {
  ConfirmDialog,
  DataTable,
  formatMoney,
  StatusBadge,
} from "@handijitcom/ui";
import { dateCell } from "@handijitcom/ui/table-cells";
import { hasFlatDues } from "@handijitcom/engine-membership-courses-and-dues";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton } from "../buttons";
import { CollectFor } from "../dialogs/collect";
import {
  CancelDialog,
  discountCell,
  discountText,
  EndFreezeDialog,
  ExtraDialog,
  FreezeDialog,
  RenewDialog,
} from "../dialogs/enrollment";
import { ReasonDialog } from "../dialogs/reason";
import { Facts } from "../facts";
import {
  attempt,
  saveCell,
  textOf,
  toast,
  today,
  useEngine,
  useOpen,
  useOption,
  useScreenNavigation,
} from "../kit";
import type { Named, Row } from "../kit";
import { useDebtSaid } from "../debts";
import { isOfDues, useRebate } from "../rebate";
import { ENROLLMENT_TONES, renewalDay } from "./EnrollmentsPage";

type Freeze = {
  readonly id: string;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly endedOn: string | null;
  readonly usedDays: number;
  readonly reason: string | null;
  readonly status: string;
};
type Right = {
  readonly id: string;
  readonly granted: number;
  readonly used: number;
  readonly remaining: number;
  readonly startsOn: string;
  readonly effectiveExpiresOn: string | null;
  readonly cancelled: boolean;
};
type PlanLine = {
  readonly id: string;
  readonly movement: string;
  readonly label: string;
  readonly dueOn: string;
  readonly amount: number;
  readonly open: number;
  /** What of it a cancellation or a freeze took off: nobody paid that. */
  readonly takenOff: number;
  /** Of a period after the leaving: paid, it was counted in the refund. */
  readonly isUnused: boolean;
};
type EnrollmentEvent = {
  readonly id: string;
  readonly kind: string;
  readonly on: string;
  readonly days: number | null;
  readonly reason: string | null;
};
/** `enrollment.detail`. */
type Detail = {
  readonly row: Row;
  readonly lines: readonly PlanLine[];
  readonly rights: readonly Right[];
  readonly freezes: readonly Freeze[];
  readonly discounts: readonly {
    readonly id: string;
    readonly name: string;
    readonly amount: number;
  }[];
  readonly refund: Readonly<Record<string, unknown>> | null;
  readonly events: readonly EnrollmentEvent[];
};

const EVENTS: Readonly<Record<string, string>> = {
  join: "Başladı",
  extend: "Uzatıldı",
  add_rights: "Hak eklendi",
  leave: "Ayrıldı",
};
const EXTRAS = ["extend", "add_rights"];

type Dialog =
  | "freeze"
  | "extend"
  | "rights"
  | "cancel"
  | "restore"
  | "renew"
  | "collect"
  | "take-back"
  | { readonly end: Freeze }
  | { readonly drop: Freeze }
  | { readonly undo: EnrollmentEvent };

/** Kayıt, üyelik: what is taken and until when, its plan, its rights and what happened to it. */
const EnrollmentPage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, print, profile, term } = useEngine();
  const navigation = useScreenNavigation();
  const open = useOpen();
  const optionOf = useOption();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const load = useLoad(
    () => call<Detail>("enrollment.detail", { enrollment: id }),
    [id]
  );
  const rebate = useRebate(load.reload);
  const debtSaid = useDebtSaid();
  const data = load.data;
  const row = data?.row ?? null;
  const state = row === null ? "" : String(row["state"]);
  const named: Named = {
    id,
    name: row === null ? "" : (textOf(row, "contact_name") ?? ""),
  };
  const account: Named = {
    id: row === null ? "" : String(row["account"]),
    name: named.name,
  };
  const isOpen = state !== "" && state !== "cancelled";
  const owes = (data?.lines ?? []).some((line) => line.open > 0);
  const close = (): void => setDialog(null);
  const hasRights = (data?.rights ?? []).length > 0;
  const isOfFlats = hasFlatDues(profile);
  const act = (kind: Dialog & string, label: string, isDanger = false) => ({
    id: kind,
    label,
    isWrite: true,
    ...(isDanger ? { isDanger } : {}),
    onSelect: () => setDialog(kind),
  });
  return (
    <>
      <RecordPage
        title={
          row === null
            ? term("enrollment")
            : `${named.name} · ${textOf(row, "service_name") ?? ""}`
        }
        {...(row === null
          ? {}
          : {
              reference: textOf(row, "number") ?? "",
              status: {
                label: optionOf("enrollment", "state", row["state"]),
                tone: ENROLLMENT_TONES[state] ?? "neutral",
              },
              meta: [
                textOf(row, "group_name") ?? textOf(row, "unit_name"),
                `${formatDay(String(row["starts_on"]))} – ${row["ends_on"] === null ? "süresiz" : formatDay(String(row["ends_on"]))}`,
                row["contract_no"] === null
                  ? null
                  : `Sözleşme ${String(row["contract_no"])}`,
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: term("enrollment.plural"),
          onClick: () => navigation.navigate({ view: "enrollments" }),
        }}
        {...(row === null || state === "cancelled"
          ? {}
          : owes
            ? {
                nextStep: {
                  label: "Tahsil et",
                  isWrite: true,
                  onClick: () => setDialog("collect"),
                },
              }
            : row["is_ending"] === true ||
                row["is_low"] === true ||
                state === "ended"
              ? {
                  nextStep: {
                    label: "Yenile",
                    isWrite: true,
                    onClick: () => setDialog("renew"),
                  },
                }
              : {})}
        actions={
          row === null
            ? []
            : [
                ...(row["contract_no"] === null
                  ? []
                  : [
                      {
                        id: "contract",
                        label: "Sözleşmeyi yazdır",
                        onSelect: () =>
                          print({ output: "contract", record: id }),
                      },
                    ]),
                ...(isOfFlats
                  ? []
                  : [
                      {
                        id: "form",
                        label: "Kayıt formunu yazdır",
                        onSelect: () =>
                          print({ output: "enrollment-form", record: id }),
                      },
                    ]),
                ...(isOpen
                  ? [
                      ...(profile.hasRights ? [act("freeze", "Dondur")] : []),
                      ...(row["ends_on"] === null
                        ? []
                        : [act("extend", "Uzat")]),
                      ...(hasRights ? [act("rights", "Hak ekle")] : []),
                      act("renew", "Yenile"),
                      act("cancel", "İptal ve iade"),
                      act("take-back", "Yanlış kaydı geri al", true),
                    ]
                  : [act("restore", "İptali geri al")]),
              ]
        }
        isLoading={load.isLoading && data === null}
        error={load.error}
        onRetry={load.reload}
        testId="enrollment"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              data === null || row === null ? null : (
                <>
                  <Facts
                    title="Bilgiler"
                    record="enrollment"
                    row={row}
                    // What an enrolment has none of (a course's flat, a flat's group) is not drawn.
                    fields={[
                      "contact",
                      "service",
                      "group",
                      "unit",
                      // The price is in a card of its own, where its discount is typed.
                      ...(["paid", "owed"] as const).filter(
                        (sum) => row[sum] !== 0
                      ),
                      "remaining",
                    ].filter((field) => (row[field] ?? null) !== null)}
                    openers={{
                      contact: open("person", textOf(row, "contact")),
                      service: open("service", textOf(row, "service")),
                      group: open("group", textOf(row, "group")),
                      unit: open("unit", textOf(row, "unit")),
                    }}
                  />
                  {row["unit"] === null && (
                    <TableCard title="Ücret">
                      <DataTable<Row>
                        label="Ücret"
                        rows={[row]}
                        getRowKey={(each) => each.id}
                        columns={[
                          {
                            key: "price",
                            readOnly: "computed",
                            label: "Liste fiyatı",
                            isMoney: true,
                            isAlwaysVisible: true,
                            render: (each) =>
                              formatMoney(each["list_price"] as number),
                          },
                          { ...rebate.column, isAlwaysVisible: true },
                          {
                            key: "net",
                            readOnly: "computed",
                            label: isOfDues(row)
                              ? "Bundan sonra yazılacak"
                              : "Ücret",
                            isMoney: true,
                            render: (each) =>
                              formatMoney(each["net_amount"] as number),
                          },
                        ]}
                      />
                    </TableCard>
                  )}
                  {row["unit"] !== null && (
                    <TableCard title="Aidat">
                      <DataTable<Row>
                        label="Aidat"
                        rows={[row]}
                        getRowKey={(each) => each.id}
                        columns={[
                          {
                            key: "price",
                            readOnly: "computed",
                            label: "Tam aidat",
                            isMoney: true,
                            isAlwaysVisible: true,
                            render: (each) =>
                              formatMoney(each["list_price"] as number),
                          },
                          {
                            key: "discount",
                            label: "İndirim (%)",
                            isNumeric: true,
                            isAlwaysVisible: true,
                            edit: discountCell<Row>({
                              canEdit: () => isOpen,
                              value: (each) =>
                                each["discount_pct2"] as number | null,
                              onSave: (each, pct2) =>
                                saveCell(async () => {
                                  await call("enrollment.units.discount", {
                                    enrollment: each.id,
                                    pct2,
                                  });
                                  load.reload();
                                }),
                            }),
                            render: (each) =>
                              discountText(
                                each["discount_pct2"] as number | null
                              ),
                          },
                          {
                            key: "net",
                            readOnly: "computed",
                            label: "Bundan sonra yazılacak",
                            isMoney: true,
                            render: (each) =>
                              formatMoney(each["net_amount"] as number),
                          },
                        ]}
                      />
                    </TableCard>
                  )}
                  {data.refund !== null && (
                    <TableCard title="İptal ve iade">
                      <DataTable<Readonly<Record<string, unknown>>>
                        label="İptal ve iade"
                        rows={[data.refund]}
                        getRowKey={(refund) => String(refund["id"])}
                        columns={[
                          {
                            key: "on",
                            readOnly: "final",
                            label: "Ayrıldığı gün",
                            isAlwaysVisible: true,
                            render: (refund) =>
                              formatDay(String(refund["refund_on"])),
                          },
                          {
                            key: "paid",
                            readOnly: "final",
                            label: "Ödenen",
                            isMoney: true,
                            render: (refund) =>
                              formatMoney(refund["paid"] as number),
                          },
                          {
                            key: "kept",
                            readOnly: "final",
                            label: "Kalan",
                            isMoney: true,
                            render: (refund) =>
                              formatMoney(refund["kept"] as number),
                          },
                          {
                            key: "refund",
                            readOnly: "final",
                            label: "İade",
                            isMoney: true,
                            render: (refund) =>
                              formatMoney(refund["refund_amount"] as number),
                          },
                          {
                            key: "reason",
                            readOnly: "final",
                            label: "Neden",
                            render: (refund) => String(refund["reason"]),
                          },
                        ]}
                      />
                    </TableCard>
                  )}
                  <TableCard title="Ödeme planı">
                    <DataTable<PlanLine>
                      label="Ödeme planı"
                      rows={[...data.lines]}
                      getRowKey={(line) => line.id}
                      emptyMessage="Henüz borç yazılmamış."
                      columns={[
                        {
                          key: "label",
                          readOnly: "final",
                          label: "Borç",
                          isAlwaysVisible: true,
                          render: (line) => line.label,
                        },
                        {
                          key: "due",
                          label: "Son ödeme",
                          // A line that is paid has nothing left to be due.
                          edit: dateCell<PlanLine>({
                            canEdit: ({ open }) => open > 0,
                            value: ({ dueOn }) => dueOn,
                            onSave: (
                              { movement, amount, dueOn: was },
                              dueOn
                            ) =>
                              dueOn === null
                                ? "Son ödeme gününü seçin."
                                : saveCell(async () => {
                                    await call("billing.setDue", {
                                      movement,
                                      dueOn,
                                    });
                                    load.reload();
                                    await debtSaid(
                                      `Son ödeme günü ${formatDay(dueOn)} oldu.`,
                                      {
                                        debt: movement,
                                        before: { amount, dueOn: was },
                                        left: { amount, dueOn },
                                      },
                                      load.reload
                                    );
                                  }),
                          }),
                          render: (line) => formatDay(line.dueOn),
                        },
                        {
                          key: "amount",
                          readOnly: "final",
                          label: "Tutar",
                          isMoney: true,
                          render: (line) => formatMoney(line.amount),
                        },
                        {
                          key: "open",
                          readOnly: "computed",
                          label: "Durum",
                          render: (line) =>
                            line.amount < 0 ? (
                              "–"
                            ) : line.open === 0 ? (
                              line.takenOff === line.amount ? (
                                <StatusBadge tone="neutral">
                                  {state === "cancelled"
                                    ? "İptal edildi"
                                    : "Düşüldü"}
                                </StatusBadge>
                              ) : line.isUnused ? (
                                <StatusBadge tone="neutral">
                                  Ödendi, sonra iptal edildi
                                </StatusBadge>
                              ) : (
                                <StatusBadge tone="success">
                                  {line.takenOff === 0
                                    ? "Ödendi"
                                    : `Ödendi, ${formatMoney(line.takenOff)} düşüldü`}
                                </StatusBadge>
                              )
                            ) : (
                              <StatusBadge
                                tone={line.dueOn < today() ? "danger" : "info"}
                              >
                                {`${formatMoney(line.open)} kaldı`}
                              </StatusBadge>
                            ),
                        },
                      ]}
                    />
                  </TableCard>
                  {row["unit"] === null && data.discounts.length > 0 && (
                    <TableCard title={term("discount.plural")}>
                      <DataTable<Detail["discounts"][number]>
                        label={term("discount.plural")}
                        rows={[...data.discounts]}
                        getRowKey={(each) => each.id}
                        columns={[
                          {
                            key: "name",
                            readOnly: "final",
                            label: "Ad",
                            isAlwaysVisible: true,
                            render: (each) => each.name,
                          },
                          {
                            key: "amount",
                            readOnly: "final",
                            label: "Tutar",
                            isMoney: true,
                            render: (each) => formatMoney(each.amount),
                          },
                        ]}
                      />
                    </TableCard>
                  )}
                  {hasRights && (
                    <TableCard title="Haklar">
                      <DataTable<Right>
                        label="Haklar"
                        rows={data.rights.filter(({ cancelled }) => !cancelled)}
                        getRowKey={(right) => right.id}
                        columns={[
                          {
                            key: "starts",
                            readOnly: "computed",
                            label: "Başlangıç",
                            isAlwaysVisible: true,
                            render: (right) => formatDay(right.startsOn),
                          },
                          {
                            key: "ends",
                            readOnly: "computed",
                            label: "Son gün",
                            render: (right) =>
                              right.effectiveExpiresOn === null
                                ? "–"
                                : formatDay(right.effectiveExpiresOn),
                          },
                          {
                            key: "granted",
                            readOnly: "computed",
                            label: "Verilen",
                            isNumeric: true,
                            render: (right) => right.granted,
                          },
                          {
                            key: "used",
                            readOnly: "computed",
                            label: "Kullanılan",
                            isNumeric: true,
                            render: (right) => right.used,
                          },
                          {
                            key: "left",
                            readOnly: "computed",
                            label: "Kalan",
                            isNumeric: true,
                            render: (right) => right.remaining,
                          },
                        ]}
                      />
                    </TableCard>
                  )}
                </>
              ),
          },
          {
            id: "history",
            label: profile.hasRights
              ? "Dondurma ve değişiklikler"
              : "Değişiklikler",
            frame: "cards",
            content:
              data === null ? null : (
                <>
                  {profile.hasRights && (
                    <TableCard title="Dondurmalar">
                      <DataTable<Freeze>
                        label="Dondurmalar"
                        rows={data.freezes.filter(
                          ({ status }) => status !== "cancelled"
                        )}
                        getRowKey={(freeze) => freeze.id}
                        emptyMessage="Hiç dondurulmamış."
                        columns={[
                          {
                            key: "from",
                            readOnly: "log",
                            label: "İlk gün",
                            isAlwaysVisible: true,
                            render: (freeze) => formatDay(freeze.startsOn),
                          },
                          {
                            key: "to",
                            readOnly: "log",
                            label: "Son gün",
                            render: (freeze) =>
                              formatDay(freeze.endedOn ?? freeze.endsOn),
                          },
                          {
                            key: "days",
                            readOnly: "computed",
                            label: "Gün",
                            isNumeric: true,
                            render: (freeze) => freeze.usedDays,
                          },
                          {
                            key: "reason",
                            readOnly: "final",
                            label: "Neden",
                            render: (freeze) => freeze.reason ?? "–",
                          },
                          {
                            key: "act",
                            srLabel: "İşlemler",
                            align: "end",
                            render: (freeze) =>
                              isOpen && (
                                <span className="hd-membership-actions">
                                  {(freeze.endedOn ?? freeze.endsOn) >=
                                    today() && (
                                    <RowButton
                                      label="Erken bitir"
                                      onClick={() => setDialog({ end: freeze })}
                                    />
                                  )}
                                  <RowButton
                                    label="Geri al"
                                    onClick={() => setDialog({ drop: freeze })}
                                  />
                                </span>
                              ),
                          },
                        ]}
                      />
                    </TableCard>
                  )}
                  <TableCard title="Değişiklikler">
                    <DataTable<EnrollmentEvent>
                      label="Değişiklikler"
                      rows={[...data.events]}
                      getRowKey={(event) => event.id}
                      emptyMessage="Değişiklik yok."
                      columns={[
                        {
                          key: "on",
                          readOnly: "final",
                          label: "Gün",
                          isAlwaysVisible: true,
                          render: (event) => formatDay(event.on),
                        },
                        {
                          key: "kind",
                          readOnly: "log",
                          label: "Ne oldu",
                          render: (event) =>
                            `${EVENTS[event.kind] ?? ""}${event.days === null ? "" : ` (${String(event.days)} gün)`}`,
                        },
                        {
                          key: "reason",
                          readOnly: "final",
                          label: "Neden",
                          render: (event) => event.reason ?? "–",
                        },
                        {
                          key: "act",
                          srLabel: "İşlemler",
                          align: "end",
                          render: (event) =>
                            isOpen &&
                            EXTRAS.includes(event.kind) && (
                              <RowButton
                                label="Geri al"
                                onClick={() => setDialog({ undo: event })}
                              />
                            ),
                        },
                      ]}
                    />
                  </TableCard>
                </>
              ),
          },
        ]}
      />
      {rebate.dialog}
      {dialog === null || row === null ? null : dialog === "collect" ? (
        <CollectFor
          account={account}
          {...(row === null ? {} : { contact: String(row["contact"]) })}
          onClose={close}
          onCollected={() => {
            close();
            load.reload();
          }}
        />
      ) : dialog === "freeze" ? (
        <FreezeDialog
          enrollment={named}
          onClose={close}
          onSaved={load.reload}
        />
      ) : dialog === "extend" || dialog === "rights" ? (
        <ExtraDialog
          kind={dialog}
          enrollment={named}
          onClose={close}
          onSaved={load.reload}
        />
      ) : dialog === "cancel" ? (
        <CancelDialog
          enrollment={named}
          onClose={close}
          onSaved={load.reload}
        />
      ) : dialog === "renew" ? (
        <RenewDialog
          enrollments={[id]}
          startsOn={renewalDay(row)}
          title={`Yenile · ${named.name}`}
          onClose={close}
          onRenewed={([made]) => {
            close();
            if (made === undefined) load.reload();
            else navigation.navigate({ view: "enrollment", id: made });
          }}
        />
      ) : dialog === "restore" ? (
        <ReasonDialog
          title="İptal geri alınsın mı?"
          description={`İade ve kasadan çıkan para geri alınır${profile.hasRights ? ", kalan haklar geri gelir" : ""}.`}
          submitLabel="İptali geri al"
          onClose={close}
          onSubmit={async (reason) => {
            await call("enrollment.cancel.reverse", { enrollment: id, reason });
            load.reload();
            toast.success("İptal geri alındı.");
          }}
        />
      ) : dialog === "take-back" ? (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title="Yanlış kayıt geri alınsın mı?"
          description={`Yalnız ödemesi alınmamış${profile.hasRights ? " ve hakkı kullanılmamış" : ""} kayıt geri alınır; borcu da silinir. Ötekini İptal ve iade ile kapatın.`}
          confirmLabel="Kaydı geri al"
          onClose={close}
          onConfirm={() =>
            attempt(async () => {
              await call("enrollment.takeBack", { enrollments: [id] });
              navigation.replace({ view: "enrollments" });
              toast.success("Kayıt geri alındı.");
            })
          }
        />
      ) : "end" in dialog ? (
        <EndFreezeDialog
          enrollment={named}
          freeze={dialog.end.id}
          startsOn={dialog.end.startsOn}
          onClose={close}
          onSaved={load.reload}
        />
      ) : "drop" in dialog ? (
        <ReasonDialog
          title="Dondurma geri alınsın mı?"
          description="Bitiş eski gününe döner."
          submitLabel="Geri al"
          onClose={close}
          onSubmit={async (reason) => {
            await call("enrollment.freeze.cancel", {
              enrollment: id,
              freeze: dialog.drop.id,
              reason,
            });
            load.reload();
            toast.success("Dondurma geri alındı.");
          }}
        />
      ) : (
        <ReasonDialog
          title={`${EVENTS[dialog.undo.kind] ?? ""}: geri alınsın mı?`}
          description={`Yazılan borcu ve verilen günler${profile.hasRights ? " ya da haklar" : ""} da geri alınır.`}
          submitLabel="Geri al"
          onClose={close}
          onSubmit={async (reason) => {
            await call("enrollment.extra.reverse", {
              event: dialog.undo.id,
              reason,
            });
            load.reload();
            toast.success("Geri alındı.");
          }}
        />
      )}
    </>
  );
};

export { EnrollmentPage };

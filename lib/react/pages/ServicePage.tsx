import { formatPct } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
  useVatRateHint,
} from "@handijitcom/app-kit/program-react";
import { RecordPage, TableCard } from "@handijitcom/app-kit/react";
import { WEEKDAYS } from "@handijitcom/engine-membership-courses-and-dues";
import { ConfirmDialog, DataTable, formatMoney } from "@handijitcom/ui";
import { dateCell, selectCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import { Facts } from "../facts";
import {
  attempt,
  capital,
  numberOf,
  toast,
  useEngine,
  useFieldSave,
  useKnownFields,
  useOption,
  useScreenNavigation,
} from "../kit";
import type { Row } from "../kit";

const PARTS = {
  price: [
    "name",
    "kind",
    "price",
    "revenue_item",
    "billing_period",
    "max_installments",
    "vat_pct2",
    "exemption_code",
  ],
  right: [
    "duration_days",
    "entitlement_unit",
    "entitlement_amount",
    "expires_after_days",
    "freeze_allowance_days",
    "freeze_allowance_count",
    "cancel_window_min",
  ],
  use: [
    "unit_type",
    "level",
    "refund_regime",
    "absence_credit",
    "arrival_charge",
    "windows",
  ],
  sale: ["code", "valid_from", "valid_to", "active"],
} as const;

/** What the form keeps in its closed "Diğer bilgiler". */
const VAT_FIELDS = ["vat_pct2", "exemption_code"] as const;

type Part = keyof typeof PARTS;
type Window = {
  readonly weekday: string;
  readonly starts_at: string;
  readonly ends_at: string;
};

/** Hizmet: its price, what it gives and for how long, where and when it is used. */
const ServicePage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const known = useKnownFields("service");
  /** The fields of a card the program's own service has. */
  const partOf = (part: Part): readonly string[] => known(PARTS[part]);
  const navigation = useScreenNavigation();
  const optionOf = useOption();
  const [dialog, setDialog] = useState<Part | "remove" | null>(null);
  const load = useLoad(() => call<Row>("catalog.service:get", id), [id]);
  const row = load.data;
  const name = row === null ? term("service") : String(row["name"]);
  const toList = (): void => navigation.navigate({ view: "services" });
  const saveService = useFieldSave("catalog.service", load.reload);
  const putWindow = (
    window: Window,
    values: Partial<Window>
  ): Promise<string | null> =>
    saveService(row as Row, {
      windows: ((row as Row)["windows"] as readonly Window[]).map((each) =>
        each === window ? { ...each, ...values } : each
      ),
    });
  const hourCell = (edge: "starts_at" | "ends_at") =>
    dateCell<Window>({
      type: "time",
      value: (each) => each[edge],
      onSave: (each, hour) =>
        hour === null ? "Saati yazın." : putWindow(each, { [edge]: hour }),
    });
  const isRateOfItem = row?.["is_vat_of_item"] === true;
  /** The rate that holds while the service has none of its own, and whose it is. */
  const vatElse =
    row === null
      ? ""
      : `${formatPct(numberOf(row, "vat_else") as never)}, ${isRateOfItem ? "ücret kaleminden" : "Firma ayarından"}`;
  const companyHint = useVatRateHint();
  const vatHint = isRateOfItem ? `Boş bırakılırsa ${vatElse}.` : companyHint;
  const card = (title: string, part: Exclude<Part, "use">): ReactElement => (
    <Facts
      title={title}
      record="service"
      row={row as Row}
      fields={partOf(part).filter((field) => field !== "name")}
      blanks={{ vat_pct2: vatElse }}
      onEdit={() => setDialog(part)}
    />
  );
  return (
    <>
      <RecordPage
        title={name}
        {...(row === null
          ? {}
          : {
              status:
                row["active"] === true
                  ? { label: "Satışta", tone: "info" as const }
                  : { label: "Satışta değil", tone: "neutral" as const },
              meta: `${optionOf("service", "kind", row["kind"])} · ${formatMoney(numberOf(row, "price"))} · ${optionOf("service", "billing_period", row["billing_period"])}`,
            })}
        back={{ label: term("service.plural"), onClick: toList }}
        actions={[
          {
            id: "remove",
            label: `${capital(lower("service.acc"))} sil`,
            isDanger: true,
            isWrite: true,
            onSelect: () => setDialog("remove"),
          },
        ]}
        isLoading={load.isLoading && row === null}
        error={load.error}
        onRetry={load.reload}
        testId="service"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              row === null ? null : (
                <>
                  {card("Fiyat ve ödeme", "price")}
                  {card(profile.hasRights ? "Süre ve haklar" : "Süre", "right")}
                  <Facts
                    title="Kullanım ve iade"
                    record="service"
                    row={row}
                    fields={partOf("use").filter(
                      (field) => field !== "windows"
                    )}
                    onEdit={() => setDialog("use")}
                  />
                  {((row["windows"] ?? []) as readonly Window[]).length > 0 && (
                    <TableCard title="Giriş saatleri">
                      <DataTable<Window>
                        label="Giriş saatleri"
                        rows={row["windows"] as readonly Window[]}
                        getRowKey={(each) =>
                          `${each.weekday} ${each.starts_at}`
                        }
                        columns={[
                          {
                            key: "day",
                            label: "Gün",
                            edit: selectCell<Window, string>({
                              options: WEEKDAYS.map((day) => ({ ...day })),
                              value: ({ weekday }) => weekday,
                              onSave: (each, weekday) =>
                                weekday === null
                                  ? null
                                  : putWindow(each, { weekday }),
                            }),
                            isAlwaysVisible: true,
                            render: (each) =>
                              WEEKDAYS.find(
                                ({ value }) => value === each.weekday
                              )?.label ?? "",
                          },
                          {
                            key: "from",
                            label: "Başlangıç",
                            edit: hourCell("starts_at"),
                            render: (each) => each.starts_at,
                          },
                          {
                            key: "to",
                            label: "Bitiş",
                            edit: hourCell("ends_at"),
                            render: (each) => each.ends_at,
                          },
                        ]}
                      />
                    </TableCard>
                  )}
                  {card("Satış", "sale")}
                </>
              ),
          },
        ]}
      />
      {row === null || dialog === null ? null : dialog === "remove" ? (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${name} silinsin mi?`}
          description="Listeden kalkar. Kullanılan hizmet silinmez; satışını durdurun."
          confirmLabel="Sil"
          onClose={() => setDialog(null)}
          onConfirm={() =>
            attempt(async () => {
              await call("catalog.service:remove", {
                id,
                version: row.version,
              });
              navigation.replace({ view: "services" });
              toast.success(`${name} silindi.`);
            })
          }
        />
      ) : (
        <ProgramRecordDialog
          record="service"
          row={row}
          fields={partOf(dialog)}
          more={VAT_FIELDS}
          {...(vatHint === undefined ? {} : { hints: { vat_pct2: vatHint } })}
          title={name}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            load.reload();
          }}
        />
      )}
    </>
  );
};

export { ServicePage };

import { ProgramRefusalError } from "@handijitcom/app-kit";
import type { Discount } from "@handijitcom/app-kit";
import { discountCell } from "@handijitcom/app-kit/react";
import { ConfirmDialog } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import {
  rebateOf,
  rebateText,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { ReactElement } from "react";
import { useState } from "react";

import { attempt, saveCell, useEngine, useSaid } from "./kit";
import type { Row } from "./kit";

const PERIODIC = ["monthly", "quarterly", "yearly"];
/** Whether an enrolment is asked for period by period: its discount is of the periods to come. */
const isOfDues = (row: Row): boolean =>
  PERIODIC.includes(String(row["billing"]));

/** A flat has a discount of its own, and one carried over owes an opening debt and no plan. */
const canRebate = (row: Row): boolean =>
  row["state"] !== "cancelled" &&
  row["unit"] === null &&
  (isOfDues(row) || row["billing_plan"] !== null);

/**
 * The "İskonto" column of enrolments, typed in place on the list and on the page alike: "250" or
 * "%10". Past half of what MEB lets be taken off it is asked first (`dialog`).
 */
const useRebate = (
  reload: () => void
): {
  readonly column: DataTableColumn<Row>;
  readonly dialog: ReactElement | null;
} => {
  const { call } = useEngine();
  const said = useSaid();
  const [asked, setAsked] = useState<{
    readonly row: Row;
    readonly discount: Discount | null;
    readonly why: string;
  } | null>(null);
  const save = async (
    row: Row,
    discount: Discount | null,
    isSure: boolean
  ): Promise<void> => {
    await call("enrollment.discount", { enrollment: row.id, discount, isSure });
    reload();
    await said(
      discount === null
        ? "İskonto kaldırıldı."
        : isOfDues(row)
          ? "İskonto bundan sonra yazılacak aidatlardan düşülür."
          : "İskonto kalan borçtan düşüldü.",
      reload,
      () =>
        call("enrollment.discount", {
          enrollment: row.id,
          discount: rebateOf(row),
          isSure: true,
        })
    );
  };
  return {
    column: {
      key: "rebate",
      label: "İskonto",
      isNumeric: true,
      edit: discountCell<Row>({
        canEdit: canRebate,
        placeholder: "250 ya da %10",
        value: rebateOf,
        onSave: (row, discount) =>
          saveCell(async () => {
            try {
              await save(row, discount, false);
            } catch (cause) {
              if (
                !(cause instanceof ProgramRefusalError) ||
                cause.code !== "BLOCKED"
              )
                throw cause;
              setAsked({ row, discount, why: cause.message });
            }
          }),
      }),
      render: (row) => rebateText(row) ?? "–",
    },
    dialog:
      asked === null ? null : (
        <ConfirmDialog
          isOpen
          title="Kurum personelinin çocuğu mu?"
          description={asked.why}
          confirmLabel="Evet, iskontoyu uygula"
          onClose={() => setAsked(null)}
          onConfirm={() =>
            attempt(async () => {
              await save(asked.row, asked.discount, true);
              setAsked(null);
            })
          }
        />
      ),
  };
};

export { isOfDues, useRebate };

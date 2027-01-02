import { formatDay } from "@handijitcom/app-kit";
import { addDays } from "@handijitcom/date";
import {
  METER_KINDS,
  SHARE_PAYERS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { SharePayer } from "@handijitcom/engine-membership-courses-and-dues";
import {
  DataTable,
  Field,
  formatMoney,
  FormGridItem,
  Select,
  StatusBadge,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { RowButton, RowButtons } from "./buttons";
import { today, useEngine } from "./kit";
import type { Row } from "./kit";

/** A flat's share of what is asked (`allocation.run.preview`, `fund.levy.preview`). */
type ShareLine = {
  readonly unit: string;
  readonly name: string;
  readonly payer: string | null;
  readonly basis: string;
  readonly amount: number;
};
type SharePreview = {
  readonly token: string;
  readonly total: number;
  readonly lines: readonly ShareLine[];
  readonly runs: number;
};
/** A sharing written before (`allocation.run.list`). */
type PostedShare = {
  readonly id: string;
  readonly label: string;
  readonly on: string;
  readonly keyName: string;
  readonly total: number;
  readonly count: number;
  readonly open: number;
  readonly isTakenBack: boolean;
};
type Round = { readonly to: string; readonly from: string };

/** The columns of the sharings written: what was asked, what is still unpaid. */
const postedColumns = ({
  onPrint,
  onTakeBack,
}: {
  readonly onPrint: (row: PostedShare) => Promise<void>;
  readonly onTakeBack: (row: PostedShare) => void;
}): readonly DataTableColumn<PostedShare>[] => [
  {
    key: "on",
    readOnly: "final",
    label: "Tarih",
    render: ({ on }) => formatDay(on),
  },
  {
    // A long text takes a second line: the amounts after it stay in sight at 1280 pixels.
    key: "label",
    isWrapped: true,
    readOnly: "final",
    label: "Ne için",
    isAlwaysVisible: true,
    render: ({ label }) => label,
  },
  {
    key: "key",
    isWrapped: true,
    readOnly: "final",
    label: "Dağıtım",
    render: ({ keyName }) => keyName,
  },
  {
    key: "count",
    readOnly: "final",
    label: "Ödeyen",
    isNumeric: true,
    render: ({ count }) => count,
  },
  {
    key: "total",
    readOnly: "final",
    label: "Tutar",
    isMoney: true,
    render: ({ total }) => formatMoney(total),
  },
  {
    key: "open",
    readOnly: "computed",
    label: "Ödenmeyen",
    render: ({ isTakenBack, open }) =>
      isTakenBack ? (
        <StatusBadge tone="neutral">Geri alındı</StatusBadge>
      ) : (
        formatMoney(open)
      ),
  },
  {
    key: "act",
    srLabel: "İşlemler",
    align: "end",
    render: (row) => (
      <RowButtons>
        <RowButton
          label="Dökümü yazdır"
          isWrite={false}
          onClick={() => onPrint(row)}
        />
        {!row.isTakenBack && (
          <RowButton label="Geri al" onClick={() => onTakeBack(row)} />
        )}
      </RowButtons>
    ),
  },
];

/** The last day to pay a share: a week from now unless it is written otherwise. */
const dueDay = (): string => addDays(today(), 7);

/** What a mixed key is made of; a plain one says it with its name. */
const mixOf = (key: Row | undefined): string => {
  const parts = String(key?.["parts"] ?? "");
  return parts.includes("%") ? parts : "";
};

/** How it is shared and who is asked, side by side in a form's grid. */
const ShareFields = ({
  keys,
  value,
  onChange,
  payer,
  onPayer,
}: {
  readonly keys: readonly Row[];
  readonly value: string;
  readonly onChange: (key: string) => void;
  readonly payer: SharePayer;
  readonly onPayer: (payer: SharePayer) => void;
}): ReactElement => (
  <>
    <FormGridItem span={6}>
      <Field
        label="Nasıl dağıtılsın"
        isRequired
        hint={mixOf(keys.find(({ id }) => id === value))}
      >
        {(props) => (
          <Select<string>
            {...props}
            label="Nasıl dağıtılsın"
            options={keys.map((row) => ({
              value: row.id,
              label: String(row["name"]),
            }))}
            value={value}
            onChange={onChange}
          />
        )}
      </Field>
    </FormGridItem>
    <FormGridItem span={6}>
      <Field
        label="Kimden istensin"
        hint="Kirada olmayan dairede ikisi de maliktir."
      >
        {(props) => (
          <Select<SharePayer>
            {...props}
            label="Kimden istensin"
            options={SHARE_PAYERS.map((option) => ({ ...option }))}
            value={payer}
            onChange={onPayer}
          />
        )}
      </Field>
    </FormGridItem>
  </>
);

/** Each flat's share before it is written. */
const ShareTable = ({
  lines,
}: {
  readonly lines: readonly ShareLine[];
}): ReactElement => {
  const { term } = useEngine();
  return (
    <DataTable<ShareLine>
      label="Paylar"
      rows={lines}
      getRowKey={({ unit }) => unit}
      emptyMessage="Pay yok."
      columns={[
        {
          key: "name",
          readOnly: "computed",
          label: term("apartment"),
          isAlwaysVisible: true,
          render: ({ name }) => name,
        },
        {
          key: "payer",
          isWrapped: true,
          readOnly: "computed",
          label: "Ödeyen",
          render: ({ amount, payer }) =>
            payer ??
            (amount > 0 ? (
              <StatusBadge tone="danger">Maliki yazılmamış</StatusBadge>
            ) : (
              "–"
            )),
        },
        {
          key: "basis",
          isWrapped: true,
          readOnly: "computed",
          label: "Nasıl hesaplandı",
          render: ({ basis }) => basis,
        },
        {
          key: "amount",
          readOnly: "computed",
          label: "Pay",
          isMoney: true,
          render: ({ amount }) => formatMoney(amount),
        },
      ]}
    />
  );
};

/** What a new sharing starts with: the owners' shares, as the law has it when nothing is agreed. */
const firstKey = (keys: readonly Row[]): string =>
  (
    keys.find((row) => row["land_part"] === 10_000 && row["block"] === null) ??
    keys[0]
  )?.id ?? "";

/** Which meter a key is shared by; null when it is by none. */
const meterOf = (keys: readonly Row[], key: string): string | null =>
  (keys.find(({ id }) => id === key)?.["meter"] ?? null) as string | null;

const meterName = (kind: string): string =>
  METER_KINDS.find(({ value }) => value === kind)?.label ?? "";

export type { PostedShare, Round, ShareLine, SharePreview };
export {
  dueDay,
  firstKey,
  meterName,
  meterOf,
  postedColumns,
  ShareFields,
  ShareTable,
};

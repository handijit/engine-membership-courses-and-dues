import { formatDay, formatPct } from "@handijitcom/app-kit";
import { formatBalance, Reference } from "@handijitcom/app-kit/react";
import { formatMoney, formatPhone, StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn, StatusTone } from "@handijitcom/ui";

import { numberOf, textOf } from "./kit";
import type { Row } from "./kit";

type Column = DataTableColumn<Row>;

/** A text of the row, a dash when it has none. */
const text = (key: string, label: string): Column => ({
  key,
  label,
  render: (row) => textOf(row, key) ?? "–",
});
/** What a row is called: always drawn. */
const name = (label = "Ad", key = "name"): Column => ({
  key,
  label,
  isAlwaysVisible: true,
  render: (row) => textOf(row, key),
});
const day = (key: string, label: string): Column => ({
  key,
  label,
  render: (row) => {
    const value = textOf(row, key);
    return value === null ? "–" : formatDay(value);
  },
});
const phone = (key = "phone"): Column => ({
  key,
  label: "Telefon",
  render: (row) => {
    const value = textOf(row, key);
    return value === null ? "–" : formatPhone(value);
  },
});
const money = (key: string, label: string): Column => ({
  key,
  label,
  isMoney: true,
  render: (row) => formatMoney(numberOf(row, key) ?? 0),
});
const percent = (key: string, label: string): Column => ({
  key,
  label,
  isNumeric: true,
  render: (row) => {
    const rate = numberOf(row, key);
    return rate === null ? "–" : formatPct(rate as never);
  },
});
const count = (key: string, label: string, none = "–"): Column => ({
  key,
  label,
  isNumeric: true,
  render: (row) => numberOf(row, key) ?? none,
});
const yesNo = (key: string, label: string): Column => ({
  key,
  label,
  render: (row) => (row[key] === true ? "Evet" : "Hayır"),
});
/** Whether a row of a small list is still offered. */
const inUse: Column = {
  key: "active",
  label: "Kullanımda",
  render: (row) => (row["active"] === false ? "Hayır" : "Evet"),
};
/** What an account owes or is owed. */
const balance = (key = "balance"): Column => ({
  key,
  label: "Hesap",
  isNumeric: true,
  render: (row) => formatBalance(numberOf(row, key) ?? 0),
});
/** Another record's name, opening its page. */
const reference = (
  key: string,
  label: string,
  open: (id: string | null) => (() => void) | undefined,
  shown = `${key}_name`
): Column => ({
  key,
  label,
  render: (row) => {
    const said = textOf(row, shown);
    const onOpen = open(textOf(row, key));
    return said === null ? (
      "–"
    ) : (
      <Reference text={said} {...(onOpen === undefined ? {} : { onOpen })} />
    );
  },
});
/** A state as a badge, by the tone of each value. */
const badge = (
  key: string,
  label: string,
  tones: Readonly<Record<string, StatusTone>>,
  sayOf: (value: unknown) => string
): Column => ({
  key,
  label,
  render: (row) => {
    const value = row[key];
    return value === null || value === undefined ? (
      "–"
    ) : (
      <StatusBadge tone={tones[String(value)] ?? "neutral"}>
        {sayOf(value)}
      </StatusBadge>
    );
  },
});

export {
  badge,
  balance,
  count,
  day,
  inUse,
  money,
  name,
  percent,
  phone,
  reference,
  text,
  yesNo,
};

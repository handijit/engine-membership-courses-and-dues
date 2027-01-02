import { formatDay, formatPct } from "@handijitcom/app-kit";
import { formatBalance, Reference } from "@handijitcom/app-kit/react";
import { formatMoney, formatPhone, StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn, StatusTone } from "@handijitcom/ui";

import { numberOf, textOf } from "./kit";
import type { Row } from "./kit";

type Column = DataTableColumn<Row>;

/** The class of a column whose cells are read whole on one line: a phone, a day with its hour. */
const ONE_LINE = "hd-membership-line";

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
/** Of words without an end: it takes a second line, and the amounts after it stay in sight at 1280 pixels. */
const long = (column: Column): Column => ({ ...column, isWrapped: true });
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
  className: ONE_LINE,
  render: (row) => {
    const value = textOf(row, key);
    return value === null ? "–" : formatPhone(value);
  },
});
/** An amount; a dash where there is none, but for what a till or a fund holds (`none`: its zero). */
const money = (key: string, label: string, none = "–"): Column => ({
  key,
  label,
  isMoney: true,
  render: (row) => {
    const amount = numberOf(row, key) ?? 0;
    return amount === 0 ? none : formatMoney(amount);
  },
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
/** A choice of a record that has no page of its own, said by its name and edited in the cell. */
const choice = (key: string, label: string, shown = `${key}_name`): Column => ({
  key,
  label,
  render: (row) => textOf(row, shown) ?? "–",
});
/** Another record's name, opening its page; which one it is is changed in the row's own form. */
const reference = (
  key: string,
  label: string,
  open: (id: string | null) => (() => void) | undefined,
  shown = `${key}_name`
): Column => ({
  key,
  label,
  readOnly: "page",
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
  ONE_LINE,
  badge,
  balance,
  choice,
  count,
  day,
  inUse,
  long,
  money,
  name,
  percent,
  phone,
  reference,
  text,
  yesNo,
};

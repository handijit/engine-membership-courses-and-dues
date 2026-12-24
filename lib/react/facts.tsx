import { formatDay, formatPct, formatQuantity } from "@handijitcom/app-kit";
import {
  ContentCard,
  Reference,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  FormGrid,
  FormGridItem,
  formatMoney,
  formatPhone,
  ReadOnlyValue,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";

import { useEngine, useOption } from "./kit";
import type { Row } from "./kit";

type FactsProps = {
  readonly title: string;
  /** The record the fields are of, by its definition's id. */
  readonly record: string;
  readonly row: Row;
  readonly fields: readonly string[];
  /** What a referred record's name opens, by field. */
  readonly openers?: Readonly<Record<string, (() => void) | undefined>>;
  /** What a field left empty reads as, by field (the rate that then holds). */
  readonly blanks?: Readonly<Record<string, string>>;
  /** Opens the card's form. */
  readonly onEdit?: () => void;
};

/** Fields as they are read: each by its own kind, a reference by its name. */
const Facts = ({
  title,
  record,
  row,
  fields,
  openers = {},
  blanks = {},
  onEdit,
}: FactsProps): ReactElement => {
  const { profile, recordOf } = useEngine();
  const optionOf = useOption();
  const definition = recordOf(record);
  const valueOf = (name: string): ReactNode => {
    const value = row[name];
    const field = definition?.fields[name];
    if (field === undefined || value === null || value === undefined)
      return null;
    switch (field.kind) {
      case "boolean":
        return value === true ? "Evet" : "Hayır";
      case "choice":
        return optionOf(record, name, value);
      case "date":
        return formatDay(value as string);
      case "phone":
        return formatPhone(value as string);
      case "ref":
        return (
          <Reference
            text={String(row[`${name}_name`] ?? "")}
            {...(openers[name] === undefined ? {} : { onOpen: openers[name] })}
          />
        );
      case "number":
        return field.scale === "kurus"
          ? formatMoney(value as number)
          : field.scale === "pct2"
            ? formatPct(value as never)
            : formatQuantity(value as never, 2);
      default:
        return String(value);
    }
  };
  return (
    <ContentCard
      title={title}
      {...(onEdit === undefined
        ? {}
        : {
            actions: (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.SMALL}
                onClick={onEdit}
              >
                Düzenle
              </WriteButton>
            ),
          })}
    >
      <FormGrid>
        {fields.map((name) => {
          const label = definition?.fields[name]?.label;
          return (
            <FormGridItem key={name} span={4}>
              <ReadOnlyValue
                label={label === undefined ? "" : profile.text(label)}
                value={valueOf(name) ?? blanks[name]}
              />
            </FormGridItem>
          );
        })}
      </FormGrid>
    </ContentCard>
  );
};

export { Facts };

import { ProgramRecordDialog } from "@handijitcom/app-kit/program-react";
import { formatMoney } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton } from "./buttons";
import { RecordChoice, useEngine, useKnownFields } from "./kit";
import type { Named, Row } from "./kit";

/** What a new service is asked for. */
const NEW_FIELDS = [
  "name",
  "kind",
  "price",
  "revenue_item",
  "billing_period",
  "entitlement_unit",
  "entitlement_amount",
  "vat_pct2",
  "exemption_code",
] as const;
/** What the forms keep in their closed "Diğer bilgiler". */
const VAT_FIELDS = ["vat_pct2", "exemption_code"] as const;

/** Writes a record where one is chosen, and chooses it: what is typed around it stays. */
const AddHere = ({
  record,
  label,
  onAdded,
  ...form
}: Pick<
  Parameters<typeof ProgramRecordDialog>[0],
  "fields" | "initial" | "more" | "record"
> & {
  readonly label: string;
  readonly onAdded: (added: Named) => void;
}): ReactElement => {
  const [isAdding, setAdding] = useState(false);
  return (
    <>
      <div className="hd-membership-add">
        <RowButton label={label} onClick={() => setAdding(true)} />
      </div>
      {isAdding && (
        <ProgramRecordDialog
          {...form}
          record={record}
          row={null}
          title={label}
          onClose={() => setAdding(false)}
          onSaved={(row) => {
            setAdding(false);
            onAdded({ id: String(row.id), name: String(row["name"]) });
          }}
        />
      )}
    </>
  );
};

/** Its price beside its name; one without a price says none. */
const priceOf = (row: Row): string | null => {
  const price = Number(row["price"] ?? 0);
  return price > 0 ? formatMoney(price) : null;
};

/** A service chosen, or written there and then: what is typed around it stays. */
const ServiceChoice = ({
  value,
  onChange,
  error,
  hint,
}: {
  readonly value: Named | null;
  readonly onChange: (service: Named | null) => void;
  readonly error?: string | undefined;
  readonly hint?: string;
}): ReactElement => {
  const { lower, term } = useEngine();
  const known = useKnownFields("service");
  return (
    <>
      <RecordChoice
        channel="catalog.service"
        label={term("service")}
        detailOf={priceOf}
        value={value}
        onChange={onChange}
        filters={{ active: true }}
        placeholder="Ad"
        error={error}
        {...(hint === undefined ? {} : { hint })}
        isRequired
      />
      <AddHere
        record="service"
        label={`Yeni ${lower("service")}`}
        fields={known(NEW_FIELDS)}
        more={VAT_FIELDS}
        onAdded={onChange}
      />
    </>
  );
};

export { AddHere, NEW_FIELDS, ServiceChoice, VAT_FIELDS };

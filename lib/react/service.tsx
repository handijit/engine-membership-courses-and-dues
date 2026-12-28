import { ProgramRecordDialog } from "@handijitcom/app-kit/program-react";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton } from "./buttons";
import { RecordChoice, useEngine, useKnownFields } from "./kit";
import type { Named } from "./kit";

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
  const [isAdding, setAdding] = useState(false);
  const label = `Yeni ${lower("service")}`;
  return (
    <>
      <RecordChoice
        channel="catalog.service"
        label={term("service")}
        value={value}
        onChange={onChange}
        filters={{ active: true }}
        placeholder="Ad"
        error={error}
        {...(hint === undefined ? {} : { hint })}
        isRequired
      />
      <RowButton label={label} onClick={() => setAdding(true)} />
      {isAdding && (
        <ProgramRecordDialog
          record="service"
          row={null}
          fields={known(NEW_FIELDS)}
          more={VAT_FIELDS}
          title={label}
          onClose={() => setAdding(false)}
          onSaved={(row) => {
            setAdding(false);
            onChange({ id: String(row.id), name: String(row["name"]) });
          }}
        />
      )}
    </>
  );
};

export { NEW_FIELDS, ServiceChoice, VAT_FIELDS };

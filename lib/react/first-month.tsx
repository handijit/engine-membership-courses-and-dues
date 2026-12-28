import type { FirstMonth } from "@handijitcom/engine-membership-courses-and-dues";
import { ChipGroup, Field, formatMoney } from "@handijitcom/ui";
import type { ReactElement } from "react";

/** What a month begun in its middle comes to by each choice. */
type FirstMonthPrices = {
  readonly label: string;
  readonly days: number;
  readonly whole: number;
};

/** İlk ay: by the days left of it, whole, or not at all, each with what it comes to. */
const FirstMonthField = ({
  prices: { label, days, whole },
  value,
  onChange,
  hint,
}: {
  readonly prices: FirstMonthPrices;
  readonly value: FirstMonth;
  readonly onChange: (first: FirstMonth) => void;
  readonly hint?: string;
}): ReactElement => (
  <Field label={`İlk ay (${label})`} {...(hint === undefined ? {} : { hint })}>
    {(props) => (
      <ChipGroup<FirstMonth>
        {...props}
        label={`İlk ay (${label})`}
        options={[
          { value: "days", label: `Kalan günler ${formatMoney(days)}` },
          { value: "whole", label: `Tam ay ${formatMoney(whole)}` },
          { value: "none", label: "Bu ay yazılmasın" },
        ]}
        value={value}
        onChange={(next) => onChange(next ?? value)}
      />
    )}
  </Field>
);

export type { FirstMonthPrices };
export { FirstMonthField };

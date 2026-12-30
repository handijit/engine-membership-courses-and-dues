import { discountText } from "@handijitcom/app-kit";
import type { Discount } from "@handijitcom/app-kit";
import type { Kurus, Pct2 } from "@handijitcom/decimal";

/** An enrolment's discount as its row keeps it; null: none. */
const rebateOf = (row: Readonly<Record<string, unknown>>): Discount | null => {
  const [amount, pct2] = [row["rebate_amount"], row["rebate_pct2"]] as [
    Kurus | null,
    Pct2 | null,
  ];
  if (pct2 !== null) return { rate: pct2 };
  return amount === null ? null : { amount };
};

/** The same as it is typed and printed: "250,00", "%10"; null for none. */
const rebateText = (row: Readonly<Record<string, unknown>>): string | null =>
  discountText(rebateOf(row)) || null;

export { rebateOf, rebateText };

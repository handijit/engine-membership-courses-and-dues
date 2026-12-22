/** How money comes in: cash to the till, a card to the POS, a transfer to the bank. */
const PAY_METHODS = Object.freeze([
  { value: "cash", label: "Nakit" },
  { value: "card", label: "Kart" },
  { value: "wire_transfer", label: "Havale / EFT" },
] as const);

type PayMethod = (typeof PAY_METHODS)[number]["value"];

export type { PayMethod };
export { PAY_METHODS };

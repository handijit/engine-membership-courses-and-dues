import type { ContractState } from "@handijitcom/engine-membership-courses-and-dues";

/** Where a contract stands, by its words and its colour. */
const contractStatus = (
  state: ContractState,
  daysLeft: number
): {
  readonly label: string;
  readonly tone: "success" | "warning" | "neutral";
} =>
  state === "active"
    ? { label: "Etkin", tone: "success" }
    : state === "ending"
      ? {
          label:
            daysLeft === 0 ? "Bugün bitiyor" : `${String(daysLeft)} gün kaldı`,
          tone: "warning",
        }
      : {
          label: state === "ended" ? "Bitti" : "Sonlandırıldı",
          tone: "neutral",
        };

export { contractStatus };

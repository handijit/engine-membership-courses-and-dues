import { useEngine, useSaid } from "./kit";

/** What a debt can be put right in. */
type DebtTerms = { readonly amount: number; readonly dueOn: string };
/** A debt that was changed: what it was (null: not there) and what it was left as (null: deleted). */
type DebtChange = {
  /** Its charge, or any movement of it. */
  readonly debt: string;
  readonly before: DebtTerms | null;
  readonly left: DebtTerms | null;
};

/**
 * Says what was done to a debt, with "Geri al" beside it. One changed again since then, from
 * another page or another computer, stays as it is and the message says so.
 */
const useDebtSaid = (): ((
  text: string,
  change: DebtChange,
  onUndone: () => void
) => Promise<void>) => {
  const { call } = useEngine();
  const said = useSaid();
  return (text, { debt, before, left }, onUndone) =>
    said(text, onUndone, () =>
      call("billing.charge.undo", { debt, before, left })
    );
};

export type { DebtChange, DebtTerms };
export { useDebtSaid };

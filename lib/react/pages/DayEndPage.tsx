import { CashCloseWizard } from "@handijitcom/domain-treasury/react";
import type { CashClosePort } from "@handijitcom/domain-treasury/react";
import type { ReactElement } from "react";

import { useEngine, useScreenNavigation } from "../kit";

/** Gün sonu: the till counted once, the difference explained, the day closed. */
const DayEndPage = (): ReactElement => {
  const { call, print, printMerged } = useEngine();
  const navigation = useScreenNavigation();
  return (
    <CashCloseWizard
      port={{
        read: () =>
          call<Awaited<ReturnType<CashClosePort["read"]>>>(
            "treasury.session.read"
          ),
        // Asking for the till opens its day.
        open: () => Promise.resolve(),
        close: (counts, yes) =>
          call("treasury.session.close", {
            counts: counts.map((count) => ({ ...count, ...yes })),
          }),
        print: (sessions) =>
          sessions.length === 1
            ? print({ output: "cash-close", record: sessions[0] as string })
            : printMerged(
                sessions.map((record) => ({ output: "cash-close", record }))
              ),
      }}
      onDone={() => navigation.navigate({ view: "cash", tab: "days" })}
    />
  );
};

export { DayEndPage };

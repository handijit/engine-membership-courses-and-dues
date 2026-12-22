import { useNavigation } from "@handijitcom/app-kit/react";
import { CashCloseWizard } from "@handijitcom/domain-treasury/react";
import type { CashClosePort } from "@handijitcom/domain-treasury/react";
import type { ReactElement } from "react";

import { useEngine } from "../kit";
import type { Route } from "../routes";

/** Gün sonu: the till counted once, the difference explained, the day closed. */
const DayEndPage = (): ReactElement => {
  const { call, print, printMerged } = useEngine();
  const navigation = useNavigation<Route>();
  return (
    <CashCloseWizard
      port={{
        read: () =>
          call<Awaited<ReturnType<CashClosePort["read"]>>>(
            "treasury.session.read"
          ),
        // Asking for the till opens its day.
        open: () => Promise.resolve(),
        close: (counts) => call("treasury.session.close", { counts }),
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

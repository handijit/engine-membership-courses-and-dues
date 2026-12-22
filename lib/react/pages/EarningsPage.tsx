import { CommissionPeriodWizard } from "@handijitcom/domain-commission/react";
import type { ReactElement } from "react";

import { Earnings } from "../earnings";
import { useScreenNavigation } from "../kit";

/** Ayın hakedişini hesapla: the month, what each earned by which lessons, then the approval. */
const EarningsPage = ({ month }: { readonly month?: string }): ReactElement => {
  const navigation = useScreenNavigation();
  return (
    <Earnings>
      <CommissionPeriodWizard
        {...(month === undefined ? {} : { month })}
        onClose={() => navigation.navigate({ view: "staff", tab: "earnings" })}
      />
    </Earnings>
  );
};

export { EarningsPage };

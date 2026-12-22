import { useNavigation } from "@handijitcom/app-kit/react";
import {
  COMMISSION_SCREEN_TEXTS,
  CommissionProvider,
} from "@handijitcom/domain-commission/react";
import {
  asEarnings,
  EARNING_TEXTS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { ReactElement, ReactNode } from "react";

import { useEngine } from "./kit";
import type { Route } from "./routes";

const worded = asEarnings(COMMISSION_SCREEN_TEXTS);
const TEXTS: typeof COMMISSION_SCREEN_TEXTS = {
  ...worded,
  wizard: {
    ...worded.wizard,
    monthHint:
      "Yoklaması kapanmış dersler, Kurallar sekmesindeki ücretlerle hesaplanır.",
    peopleHint: "Her kişinin hakedişi ve dayandığı dersler.",
    empty:
      "Bu ay hakediş doğuran ders yok. Yoklaması kapanmış dersleri ve Kurallar sekmesini kontrol edin.",
    running:
      "Bu ay henüz bitmedi; onaydan sonra kapanan dersin hakedişi bu aya yazılmaz.",
    warnings: "Hakediş yazılmayan dersler",
    warning: "{reason}: {count} ders",
  },
};

/** domain-commission's screens in the program's words and on its pages. */
const Earnings = ({
  children,
}: {
  readonly children: ReactNode;
}): ReactElement => {
  const { call, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  return (
    <CommissionProvider
      call={call}
      pays
      person={term("staff")}
      job="Ders"
      jobs="Dersler"
      base="Ders ücreti"
      texts={TEXTS}
      moduleTexts={EARNING_TEXTS}
      onOpenSource={(id) => navigation.navigate({ view: "lesson", id })}
      onPrint={(period) =>
        void print({ output: "commission-statement", record: period })
      }
    >
      {children}
    </CommissionProvider>
  );
};

export { Earnings };

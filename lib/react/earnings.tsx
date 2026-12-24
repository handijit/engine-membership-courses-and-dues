import {
  COMMISSION_SCREEN_TEXTS,
  CommissionProvider,
} from "@handijitcom/domain-commission/react";
import {
  asEarnings,
  EARNING_TEXTS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { ReactElement, ReactNode } from "react";
import { useMemo } from "react";

import { useEngine, useScreenNavigation } from "./kit";

const worded = asEarnings(COMMISSION_SCREEN_TEXTS);
/** The screens' texts, a lesson said in the program's word. */
const textsOf = (
  lesson: string,
  lessons: string
): typeof COMMISSION_SCREEN_TEXTS => ({
  ...worded,
  wizard: {
    ...worded.wizard,
    monthHint: `Yoklaması kapanmış ${lessons}, Kurallar sekmesindeki ücretlerle hesaplanır.`,
    peopleHint: `Her kişinin hakedişi ve dayandığı ${lessons}.`,
    empty: `Bu ay hakediş doğuran ${lesson} yok. Yoklamaların kapandığını ve Kurallar sekmesini kontrol edin.`,
    running:
      "Bu ay henüz bitmedi; onaydan sonra kapanan yoklamanın hakedişi bu aya yazılmaz.",
    warnings: `Hakediş yazılmayan ${lessons}`,
    warning: `{reason}: {count} ${lesson}`,
  },
});

/** domain-commission's screens in the program's words and on its pages. */
const Earnings = ({
  children,
}: {
  readonly children: ReactNode;
}): ReactElement => {
  const { call, lower, print, term } = useEngine();
  const navigation = useScreenNavigation();
  const [lesson, lessons] = [lower("lesson"), lower("lesson.plural")];
  const texts = useMemo(() => textsOf(lesson, lessons), [lesson, lessons]);
  return (
    <CommissionProvider
      call={call}
      pays
      person={term("staff")}
      job={term("lesson")}
      jobs={term("lesson.plural")}
      base={`${term("lesson")} ücreti`}
      texts={texts}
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

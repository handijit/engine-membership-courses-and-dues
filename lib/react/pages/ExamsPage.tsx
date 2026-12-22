import { useLoad } from "@handijitcom/app-kit/program-react";
import { useNavigation } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";

import { count, day, name, text } from "../columns";
import { today, useEngine } from "../kit";
import type { Page, Row } from "../kit";
import { ListScreen, listTab, rulesTab } from "../list";
import type { ExamsTab, Route } from "../routes";
import { NumberRules } from "../rules";

/** What the next exam has in common with the last one: only its key is typed again. */
const CARRIED = [
  "exam_type",
  "publisher",
  "wrong_per_right",
  "choice_count",
  "sections",
] as const;

/** Denemeler: the mock exams of the term, every one of them, and the limits they are read by. */
const ExamsPage = ({
  tab = "current",
}: {
  readonly tab?: ExamsTab;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const last = useLoad(async () => {
    const [row] = (await call<Page>("exams.exam:list", { limit: 1 })).rows;
    return row === undefined ? null : call<Row>("exams.exam:get", row.id);
  }, []);
  const known = last.data;
  const list = {
    source: "exams.exam",
    record: "exam",
    noun: lower("exam"),
    initial: {
      held_on: today(),
      ...(known === null || known === undefined
        ? {}
        : Object.fromEntries(CARRIED.map((field) => [field, known[field]]))),
    },
    add: {
      label: `Yeni ${lower("exam")}`,
      onSaved: (id: string) => navigation.navigate({ view: "exam", id }),
    },
    onOpen: ({ id }: Row) => navigation.navigate({ view: "exam", id }),
    columns: [
      name(),
      text("exam_type", "Sınav türü"),
      text("publisher", "Yayın"),
      day("held_on", "Tarih"),
      count("question_count", "Soru"),
      count("result_count", "Giren", "0"),
    ],
  };
  return (
    <ListScreen
      title={term("exam.plural")}
      activeId={tab}
      routeOf={(id) => ({ view: "exams", tab: id as ExamsTab })}
      testId="exams"
      tabs={[
        listTab({
          ...list,
          id: "current",
          label: "Bu dönem",
          filters: { current: true },
          empty: `Bu dönem ${lower("exam")} yok.`,
          emptyHint:
            "Dersleri ve cevap anahtarını yazın, sonra sonuç dosyasını yükleyin.",
        }),
        listTab({
          ...list,
          id: "all",
          label: "Tümü",
          empty: `Henüz ${lower("exam")} yok.`,
        }),
        rulesTab(
          <NumberRules
            label="Rehberlik ve etüt"
            testId="exam-rules"
            rules={[
              {
                key: "exams.drop_net",
                label: "Neti kaç düşen Rehberlik listesine girsin",
                hint: "Aynı türün önceki denemesine göre.",
                min: 1,
                max: 400,
              },
              {
                key: "exams.study_miss_pct",
                label: "Bir konunun yüzde kaçını kaçıran etüde önerilsin",
                hint: "Yanlış ve boş soruların o konudaki payı.",
                min: 1,
                max: 100,
              },
            ]}
          />
        ),
      ]}
    />
  );
};

export { ExamsPage };

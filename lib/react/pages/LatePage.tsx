import { formatDay } from "@handijitcom/app-kit";
import { useNavigation, Wizard } from "@handijitcom/app-kit/react";
import { FormGrid, FormGridItem, formatMoney, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { DayField, today, useEngine } from "../kit";
import { PickTable } from "../pick";
import type { Route } from "../routes";

type LateLine = {
  readonly base: string;
  readonly name: string;
  readonly debt: string;
  readonly dueOn: string;
  readonly daysLate: number;
  readonly open: number;
  readonly amount: number;
};

/** Gecikme bedeli: what the late rules ask for the days passed, seen before it is written. */
const LatePage = (): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [on, setOn] = useState(today);
  const [lines, setLines] = useState<readonly LateLine[]>([]);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const taken = lines.filter(({ base }) => !left.has(base));
  const leave = (): void =>
    navigation.navigate({ view: "dues", tab: "overdue" });
  return (
    <Wizard
      title="Gecikme bedeli uygula"
      finishLabel={`${String(taken.length)} borca uygula`}
      onCancel={leave}
      isDirty={lines.length > 0}
      testId="late"
      steps={[
        {
          id: "day",
          label: "Gün",
          render: () => (
            <FormGrid>
              <FormGridItem span={6}>
                <DayField
                  label="Hangi güne kadar"
                  value={on}
                  onChange={setOn}
                  max={today()}
                  hint="Gecikme bu güne kadar sayılır; oran Kurallar sekmesindedir."
                />
              </FormGridItem>
            </FormGrid>
          ),
          validate: async () => {
            const read = await call<readonly LateLine[]>(
              "billing.late.preview",
              { on }
            );
            setLines(read);
            setLeft(new Set());
            return read.length === 0
              ? "Uygulanacak gecikme yok. Kural ücret kalemine bağlı değilse de burada satır çıkmaz."
              : null;
          },
        },
        {
          id: "lines",
          label: "Kontrol",
          render: () => (
            <div className="hd-membership-stack">
              <p className="hd-membership-note">
                {`${String(taken.length)} borç · toplam ${formatMoney(taken.reduce((sum, { amount }) => sum + amount, 0))}`}
              </p>
              <PickTable<LateLine>
                label="Geciken borçlar"
                rows={lines}
                keyOf={(row) => row.base}
                nameOf={(row) => row.name}
                left={left}
                onChange={setLeft}
                emptyMessage="Geciken borç yok."
                columns={[
                  {
                    key: "name",
                    label: "Borçlu",
                    isAlwaysVisible: true,
                    render: (row) => row.name,
                  },
                  { key: "debt", label: "Borç", render: (row) => row.debt },
                  {
                    key: "due",
                    label: "Son ödeme",
                    render: (row) => formatDay(row.dueOn),
                  },
                  {
                    key: "days",
                    label: "Gecikme",
                    isNumeric: true,
                    render: (row) => `${String(row.daysLate)} gün`,
                  },
                  {
                    key: "open",
                    label: "Kalan borç",
                    isMoney: true,
                    render: (row) => formatMoney(row.open),
                  },
                  {
                    key: "amount",
                    label: "Gecikme bedeli",
                    isMoney: true,
                    render: (row) => formatMoney(row.amount),
                  },
                ]}
              />
            </div>
          ),
          validate: () =>
            taken.length === 0 ? "En az bir satır seçin." : null,
        },
      ]}
      onFinish={async () => {
        const { count, total } = await call<{ count: number; total: number }>(
          "billing.late.apply",
          { on, bases: taken.map(({ base }) => base) }
        );
        toast.success(
          `${String(count)} borca ${formatMoney(total)} gecikme bedeli yazıldı.`,
          { description: "Yanlış yazılan, hesabın borçlarından geri alınır." }
        );
        leave();
      }}
    />
  );
};

export { LatePage };

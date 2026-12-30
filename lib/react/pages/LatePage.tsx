import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { Wizard } from "@handijitcom/app-kit/react";
import { formatMoney, FormGrid, FormGridItem } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useNotices } from "../dialogs/account";
import { DayField, toast, today, useEngine, useScreenNavigation } from "../kit";
import { PickTable } from "../pick";

type LateLine = {
  readonly base: string;
  readonly account: string;
  readonly isFlat: boolean;
  readonly name: string;
  readonly debt: string;
  readonly dueOn: string;
  readonly daysLate: number;
  readonly open: number;
  readonly amount: number;
};

/** Gecikme bedeli: what the late rules ask for the days passed, seen before it is written. */
const LatePage = (): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useScreenNavigation();
  const [on, setOn] = useState(today);
  const [read, setRead] = useState<readonly LateLine[] | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const notices = useNotices();
  // Up to today is what is asked nearly always: its lines are read before anything is asked.
  const first = useLoad(
    () => call<readonly LateLine[]>("billing.late.preview", { on: today() }),
    []
  );
  const lines = read ?? first.data ?? [];
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const taken = lines.filter(({ base }) => !left.has(base));
  const owing = taken.filter(({ open }) => open > 0);
  const leave = (): void =>
    navigation.navigate({ view: "dues", tab: "overdue" });
  return (
    <Wizard
      title={`${term("lateFee")} uygula`}
      finishLabel={`${String(taken.length)} borca uygula`}
      onCancel={leave}
      isDirty={read !== null || left.size > 0}
      isLoading={first.isLoading && first.data === null}
      error={first.error}
      onRetry={first.reload}
      stepIndex={step ?? ((first.data ?? []).length > 0 ? 1 : 0)}
      onStepChange={setStep}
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
            const next = await call<readonly LateLine[]>(
              "billing.late.preview",
              { on }
            );
            setRead(next);
            setLeft(new Set());
            return next.length === 0
              ? "Uygulanacak gecikme yok. Kural ücret kalemine bağlı değilse de burada satır çıkmaz."
              : null;
          },
        },
        {
          id: "lines",
          reads: [first],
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
                    readOnly: "computed",
                    label: "Borçlu",
                    isAlwaysVisible: true,
                    render: (row) => row.name,
                  },
                  {
                    key: "debt",
                    readOnly: "computed",
                    label: "Borç",
                    render: (row) => row.debt,
                  },
                  {
                    key: "due",
                    readOnly: "computed",
                    label: "Son ödeme",
                    render: (row) => formatDay(row.dueOn),
                  },
                  {
                    key: "days",
                    readOnly: "computed",
                    label: "Gecikme",
                    isNumeric: true,
                    render: (row) => `${String(row.daysLate)} gün`,
                  },
                  {
                    key: "open",
                    readOnly: "computed",
                    label: "Kalan borç",
                    isMoney: true,
                    render: (row) => formatMoney(row.open),
                  },
                  {
                    key: "amount",
                    readOnly: "computed",
                    label: term("lateFee"),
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
          `${String(count)} borca ${formatMoney(total)} ${lower("lateFee")} yazıldı.`,
          {
            description: "Yanlış yazılan, borcun kendisinden geri alınır.",
            // Who paid late since owes the compensation only: there is no overdue debt to write of.
            ...(owing.length === 0
              ? {}
              : {
                  action: {
                    label: owing.some(({ isFlat }) => isFlat)
                      ? "İhtarları yazdır"
                      : "Hatırlatmaları yazdır",
                    onClick: () =>
                      void notices(
                        owing.map(({ account, isFlat }) => ({
                          id: account,
                          isFlat,
                        }))
                      ),
                  },
                }),
          }
        );
        leave();
      }}
    />
  );
};

export { LatePage };

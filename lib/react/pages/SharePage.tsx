import { formatDay } from "@handijitcom/app-kit";
import { readAll, useLoad } from "@handijitcom/app-kit/program-react";
import { Wizard } from "@handijitcom/app-kit/react";
import { LIMITS } from "@handijitcom/domain-cost-allocation";
import type { SharePayer } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Alert,
  Field,
  formatMoney,
  FormGrid,
  FormGridItem,
  Select,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  DayField,
  LIST_LIMIT,
  useEngine,
  useSaid,
  useScreenNavigation,
} from "../kit";
import type { Page } from "../kit";
import { PickTable } from "../pick";
import {
  dueDay,
  firstKey,
  meterName,
  meterOf,
  ShareFields,
  ShareTable,
} from "../shares";
import type { Round, SharePreview } from "../shares";

/** An expense nobody was asked for yet (`allocation.expenses`). */
type OpenExpense = {
  readonly id: string;
  readonly date: string;
  readonly category: string;
  readonly description: string;
  readonly party: string | null;
  readonly amount: number;
  readonly key: string | null;
};

/** Gider dağıt: the expenses, how they are shared, and every flat's part before it is written. */
const SharePage = ({
  expense,
}: {
  readonly expense?: string;
}): ReactElement => {
  const { call, term } = useEngine();
  const navigation = useScreenNavigation();
  const said = useSaid();
  const load = useLoad(async () => {
    const [expenses, keys] = await Promise.all([
      readAll<OpenExpense>(call, "allocation.expenses"),
      call<Page>("allocation.key:list", { limit: LIST_LIMIT }),
    ]);
    const meters = [
      ...new Set(keys.rows.flatMap((row) => (row["meter"] ?? []) as string)),
    ];
    const rounds = new Map(
      await Promise.all(
        meters.map(
          async (kind) =>
            [
              kind,
              await call<readonly Round[]>("allocation.meter.rounds", { kind }),
            ] as const
        )
      )
    );
    return { expenses, keys: keys.rows, rounds };
  }, []);
  const { expenses = [], keys = [], rounds } = load.data ?? {};
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [payer, setPayer] = useState<SharePayer>("occupant");
  const [dueOn, setDueOn] = useState(dueDay);
  const [round, setRound] = useState<string | null>(null);
  const [seen, setSeen] = useState<SharePreview | null>(null);
  const [step, setStep] = useState<number | null>(null);
  // Opened from an expense's row it is about that one; otherwise nothing is chosen yet.
  const left =
    chosen ??
    new Set(expenses.flatMap(({ id }) => (id === expense ? [] : [id])));
  const taken = expenses.filter(({ id }) => !left.has(id));
  const key =
    picked ?? taken.find((row) => row.key !== null)?.key ?? firstKey(keys);
  const meter = meterOf(keys, key);
  const read = meter === null ? [] : (rounds?.get(meter) ?? []);
  // The reading picked is one of this meter's: other expenses may be shared by another.
  const day = (read.find(({ to }) => to === round) ?? read[0])?.to ?? null;
  const asked = {
    expenses: taken.map(({ id }) => id),
    key,
    payer,
    ...(meter === null || day === null ? {} : { round: day }),
  };
  const total = taken.reduce((sum, { amount }) => sum + amount, 0);
  const leave = (): void =>
    navigation.navigate({ view: "cash", tab: "unshared" });
  return (
    <Wizard
      title="Gider dağıt"
      finishLabel={`${String((seen?.lines ?? []).filter(({ amount }) => amount > 0).length)} daireye borç yaz`}
      onCancel={leave}
      isDirty={chosen !== null || picked !== null || seen !== null}
      isLoading={load.isLoading && load.data === null}
      error={load.error}
      onRetry={load.reload}
      stepIndex={step ?? (expense !== undefined && taken.length > 0 ? 1 : 0)}
      onStepChange={setStep}
      testId="share"
      steps={[
        {
          id: "expenses",
          reads: [load],
          label: "Giderler",
          render: () => (
            <PickTable<OpenExpense>
              label="Dağıtılmamış giderler"
              rows={expenses}
              keyOf={({ id }) => id}
              nameOf={({ category, description }) =>
                `${category} ${description}`
              }
              left={left}
              onChange={setChosen}
              emptyMessage="Dağıtılacak gider yok. Önce Kasa ve giderler'e gideri yazın."
              columns={[
                {
                  key: "date",
                  readOnly: "final",
                  label: "Tarih",
                  render: ({ date }) => formatDay(date),
                },
                {
                  key: "category",
                  readOnly: "final",
                  label: term("cashCategory"),
                  isAlwaysVisible: true,
                  render: ({ category }) => category,
                },
                {
                  key: "description",
                  readOnly: "final",
                  label: "Açıklama",
                  render: ({ description }) => description || "–",
                },
                {
                  key: "amount",
                  readOnly: "final",
                  label: "Tutar",
                  isMoney: true,
                  render: ({ amount }) => formatMoney(amount),
                },
              ]}
            />
          ),
          validate: () =>
            taken.length === 0 ? "Dağıtılacak gideri seçin." : null,
        },
        {
          id: "how",
          label: "Dağıtım",
          render: () => (
            <div className="hd-membership-stack">
              <p className="hd-membership-note">
                {`${taken.length === 1 ? `${taken[0]?.description ?? ""}` : `${String(taken.length)} gider`} · ${formatMoney(total)}`}
              </p>
              <FormGrid>
                <ShareFields
                  keys={keys}
                  value={key}
                  onChange={(next) => {
                    setPicked(next);
                    setRound(null);
                  }}
                  payer={payer}
                  onPayer={setPayer}
                />
                {meter !== null && (
                  <FormGridItem span={6}>
                    <Field
                      label="Hangi okuma"
                      hint={
                        read.length === 0
                          ? `${meterName(meter)} sayaçlarının en az iki okuması olmalı; Kasa ve giderler › Diğer işlemler › Sayaç okuma'dan yazın.`
                          : "O günkü okuma ile bir önceki arasındaki kullanım dağıtılır."
                      }
                    >
                      {(props) => (
                        <Select<string>
                          {...props}
                          label="Hangi okuma"
                          isDisabled={read.length === 0}
                          options={read.map(({ to }) => ({
                            value: to,
                            label: formatDay(to),
                          }))}
                          value={day ?? ""}
                          onChange={setRound}
                        />
                      )}
                    </Field>
                  </FormGridItem>
                )}
                <FormGridItem span={6}>
                  <DayField
                    label="Son ödeme günü"
                    value={dueOn}
                    onChange={setDueOn}
                  />
                </FormGridItem>
              </FormGrid>
            </div>
          ),
          validate: async () => {
            setSeen(await call<SharePreview>("allocation.run.preview", asked));
            return null;
          },
        },
        {
          id: "shares",
          label: "Paylar",
          render: () => (
            <div className="hd-membership-stack">
              <p className="hd-membership-note">
                {`${String(seen?.lines.length ?? 0)} daire · toplam ${formatMoney(seen?.total ?? 0)} · son ödeme ${formatDay(dueOn)}`}
              </p>
              {(seen?.runs ?? 1) > 1 && (
                <Alert tone="info">
                  {`${String(taken.length)} gider ${String(seen?.runs)} dağıtım olarak yazılır; bir dağıtıma en çok ${String(LIMITS.lines)} gider sığar. Aşağıda her dairenin toplam payı görünür.`}
                </Alert>
              )}
              <ShareTable lines={seen?.lines ?? []} />
            </div>
          ),
        },
      ]}
      onFinish={async () => {
        const { count, runs } = await call<{
          count: number;
          runs: readonly string[];
        }>("allocation.run.post", { ...asked, token: seen?.token, dueOn });
        const toShared = (): void =>
          navigation.navigate({ view: "cash", tab: "shared" });
        toShared();
        await said(
          runs.length === 1
            ? `${String(count)} daireye borç yazıldı.`
            : `${String(count)} daireye ${String(runs.length)} dağıtımla borç yazıldı.`,
          toShared,
          () => call("allocation.run.reverse", { runs, reason: "Geri alındı" })
        );
      }}
    />
  );
};

export type { OpenExpense };
export { SharePage };

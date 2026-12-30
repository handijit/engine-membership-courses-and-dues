import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { Wizard } from "@handijitcom/app-kit/react";
import type { SharePayer } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Field,
  formatMoney,
  FormGrid,
  FormGridItem,
  Select,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { MoneyField } from "../dialogs/collect";
import {
  DayField,
  LIST_LIMIT,
  useEngine,
  useSaid,
  useScreenNavigation,
} from "../kit";
import type { Page } from "../kit";
import { dueDay, firstKey, ShareFields, ShareTable } from "../shares";
import type { SharePreview } from "../shares";

const MONTHS = [1, 2, 3, 4, 5, 6, 9, 12];

/** Fon toplaması: an amount asked of the flats for a fund, at once or in months. */
const LevyPage = ({
  fund: asked,
}: {
  readonly fund?: string;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useScreenNavigation();
  const said = useSaid();
  const load = useLoad(async () => {
    const [funds, keys] = await Promise.all([
      call<Page>("fund.fund:list", {
        filters: { active: true },
        limit: LIST_LIMIT,
      }),
      call<Page>("allocation.key:list", { limit: LIST_LIMIT }),
    ]);
    return {
      funds: funds.rows,
      // Nobody reads a meter for a new roof.
      keys: keys.rows.filter((row) => row["meter"] === null),
    };
  }, []);
  const { funds = [], keys = [] } = load.data ?? {};
  const [picked, setPicked] = useState<string | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [pickedKey, setKey] = useState<string | null>(null);
  const [payer, setPayer] = useState<SharePayer>("owner");
  const [dueOn, setDueOn] = useState(dueDay);
  const [months, setMonths] = useState(1);
  const [seen, setSeen] = useState<SharePreview | null>(null);
  const fund = picked ?? asked ?? funds[0]?.id ?? "";
  const key = pickedKey ?? firstKey(keys);
  const levy = { fund, amount, key, payer };
  const leave = (): void =>
    navigation.navigate(
      asked === undefined
        ? { view: "cash", tab: "funds" }
        : { view: "fund", id: asked }
    );
  return (
    <Wizard
      title="Fon için para iste"
      finishLabel={`${String((seen?.lines ?? []).filter((line) => line.amount > 0).length)} daireye borç yaz`}
      onCancel={leave}
      isDirty={amount !== null || picked !== null || seen !== null}
      isLoading={load.isLoading && load.data === null}
      error={load.error}
      onRetry={load.reload}
      testId="levy"
      steps={[
        {
          id: "amount",
          reads: [load],
          label: "Fon ve tutar",
          render: () => (
            <FormGrid>
              <FormGridItem span={6}>
                <Field
                  label="Fon"
                  isRequired
                  {...(funds.length === 0
                    ? {
                        hint: "Önce Kasa ve giderler › Fonlar'dan bir fon ekleyin.",
                      }
                    : {})}
                >
                  {(props) => (
                    <Select<string>
                      {...props}
                      label="Fon"
                      isDisabled={funds.length === 0}
                      options={funds.map((row) => ({
                        value: row.id,
                        label: String(row["name"]),
                      }))}
                      value={fund}
                      onChange={setPicked}
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={6}>
                <MoneyField
                  label="Toplanacak tutar"
                  value={amount}
                  onChange={setAmount}
                />
              </FormGridItem>
              <ShareFields
                keys={keys}
                value={key}
                onChange={setKey}
                payer={payer}
                onPayer={setPayer}
              />
              <FormGridItem span={6}>
                <Field label="Kaç ayda ödensin">
                  {(props) => (
                    <Select<string>
                      {...props}
                      label="Kaç ayda ödensin"
                      options={MONTHS.map((count) => ({
                        value: String(count),
                        label:
                          count === 1 ? "Tek seferde" : `${String(count)} ayda`,
                      }))}
                      value={String(months)}
                      onChange={(count) => setMonths(Number(count))}
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={6}>
                <DayField
                  label={months === 1 ? "Son ödeme günü" : "İlk ödeme günü"}
                  value={dueOn}
                  onChange={setDueOn}
                />
              </FormGridItem>
            </FormGrid>
          ),
          validate: async () => {
            if (fund === "") return "Bir fon seçin.";
            if (amount === null || amount <= 0) return "Tutarı yazın.";
            setSeen(await call<SharePreview>("fund.levy.preview", levy));
            return null;
          },
        },
        {
          id: "shares",
          label: "Paylar",
          render: () => (
            <div className="hd-membership-stack">
              <p className="hd-membership-note">
                {`${String(seen?.lines.length ?? 0)} daire · toplam ${formatMoney(seen?.total ?? 0)} · ${months === 1 ? "son ödeme" : `${String(months)} ayda, ilki`} ${formatDay(dueOn)}`}
              </p>
              <ShareTable lines={seen?.lines ?? []} />
            </div>
          ),
        },
      ]}
      onFinish={async () => {
        const { count, runs } = await call<{
          count: number;
          runs: readonly string[];
        }>("fund.levy.post", { ...levy, token: seen?.token, dueOn, months });
        const toFund = (): void =>
          navigation.navigate({ view: "fund", id: fund });
        toFund();
        await said(`${String(count)} daireye borç yazıldı.`, toFund, () =>
          call("allocation.run.reverse", { runs, reason: "Geri alındı" })
        );
      }}
    />
  );
};

export { LevyPage };

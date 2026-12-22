import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  EditableGrid,
  LeaveQuestion,
  Page as Screen,
  PatternState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { parseKurus } from "@handijitcom/app-kit";
import {
  Button,
  Field,
  formatMoney,
  Input,
  Select,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  attempt,
  LIST_LIMIT,
  today,
  useEngine,
  useSaid,
  useScreenNavigation,
} from "../kit";
import type { Page } from "../kit";
import { useHasFlats } from "./UnitsPage";

type BudgetItem = {
  readonly id: string;
  readonly name: string;
  readonly kind: "expense" | "income";
  readonly amount: number | null;
  readonly before: number;
  readonly key: string | null;
};
/** A year's budget (`allocation.budget`). */
type YearBudget = {
  readonly items: readonly BudgetItem[];
  readonly decisionNo: string;
  readonly isWritten: boolean;
};
type Draft = { readonly amount?: number | null; readonly key?: string | null };

const lower = (text: string): string => text.toLocaleLowerCase("tr");

/** Bütçe: what the year is expected to cost, and with flats how each item is shared. */
const BudgetPage = ({
  year: asked,
}: {
  readonly year?: string;
}): ReactElement => {
  const { call, print } = useEngine();
  const navigation = useScreenNavigation();
  const said = useSaid();
  const hasFlats = useHasFlats();
  const thisYear = Number(today().slice(0, 4));
  const year = asked ?? String(thisYear);
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(new Map());
  const [typedNo, setNo] = useState<string | null>(null);
  const [isSaving, setSaving] = useState(false);
  const load = useLoad(async () => {
    const [budget, keys] = await Promise.all([
      call<YearBudget>("allocation.budget", { year }),
      call<Page>("allocation.key:list", { limit: LIST_LIMIT }),
    ]);
    return {
      budget,
      keys: keys.rows.map((row) => ({ id: row.id, name: String(row["name"]) })),
    };
  }, [year]);
  const { budget = null, keys = [] } = load.data ?? {};
  const isTyped = drafts.size > 0 || typedNo !== null;
  const amountOf = ({ amount, id }: BudgetItem): number | null => {
    const draft = drafts.get(id)?.amount;
    return draft === undefined ? amount : draft;
  };
  const keyOf = ({ id, key }: BudgetItem): string => {
    const draft = drafts.get(id)?.key;
    const chosen = draft === undefined ? key : draft;
    return keys.find((each) => each.id === chosen)?.name ?? "";
  };
  const sumOf = (kind: BudgetItem["kind"]): number =>
    (budget?.items ?? [])
      .filter((item) => item.kind === kind)
      .reduce((sum, item) => sum + (amountOf(item) ?? 0), 0);
  const save = (): Promise<void> =>
    attempt(async () => {
      setSaving(true);
      try {
        await call("allocation.budget.save", {
          year,
          decisionNo: typedNo ?? budget?.decisionNo ?? "",
          items: (budget?.items ?? []).flatMap((item) => {
            const draft = drafts.get(item.id);
            return draft === undefined
              ? []
              : [
                  {
                    id: item.id,
                    amount: amountOf(item),
                    ...(draft.key === undefined ? {} : { key: draft.key }),
                  },
                ];
          }),
        });
        setDrafts(new Map());
        setNo(null);
        load.reload();
        await said(`${year} bütçesi kaydedildi.`, load.reload);
      } finally {
        setSaving(false);
      }
    });
  const years = [
    ...new Set([thisYear - 1, thisYear, thisYear + 1, Number(year)]),
  ]
    .sort((a, b) => a - b)
    .map(String);
  return (
    <Screen
      title="Bütçe"
      testId="budget"
      layout="scroll"
      toolbar={
        <div className="hd-membership-pickers">
          <Field label="Yıl">
            {(props) => (
              <Select<string>
                {...props}
                label="Yıl"
                isDisabled={isTyped}
                options={years.map((value) => ({ value, label: value }))}
                value={year}
                onChange={(next) =>
                  navigation.replace({ view: "budget", year: next })
                }
              />
            )}
          </Field>
          {hasFlats && (
            <Field label="Genel kurul karar no">
              {(props) => (
                <Input
                  {...props}
                  maxLength={100}
                  value={typedNo ?? budget?.decisionNo ?? ""}
                  onChange={(event) => setNo(event.target.value)}
                />
              )}
            </Field>
          )}
        </div>
      }
      actions={
        <>
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() =>
              navigation.navigate({ view: "report", id: "budget" })
            }
          >
            Gerçekleşenle karşılaştır
          </Button>
          {hasFlats && (
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              disabled={isTyped || budget?.isWritten !== true}
              onClick={() =>
                void print({ output: "operating-plan", record: year })
              }
            >
              İşletme projesini yazdır
            </Button>
          )}
          <WriteButton
            type="button"
            variant={UIVariant.PRIMARY}
            disabled={!isTyped}
            isLoading={isSaving}
            onClick={() => void save()}
          >
            Kaydet
          </WriteButton>
        </>
      }
    >
      <LeaveQuestion isDirty={isTyped} />
      <PatternState
        isLoading={load.isLoading && budget === null}
        error={load.error}
        onRetry={load.reload}
        isEmpty={budget?.items.length === 0}
        empty={{ title: "Henüz gider kalemi yok." }}
      >
        <p className="hd-membership-note hd-membership-strip">
          {`Beklenen gider ${formatMoney(sumOf("expense"))} · beklenen gelir ${formatMoney(sumOf("income"))}`}
        </p>
        <EditableGrid<BudgetItem>
          label="Bütçe kalemleri"
          rows={[...(budget?.items ?? [])].sort((a, b) =>
            a.kind === b.kind ? 0 : a.kind === "expense" ? -1 : 1
          )}
          rowKey={({ id }) => id}
          columns={[
            {
              key: "name",
              label: "Kalem",
              width: "minmax(200px, 1.5fr)",
              isRowHeader: true,
              render: ({ name }) => name,
            },
            {
              key: "kind",
              label: "Tür",
              width: "80px",
              render: ({ kind }) => (kind === "income" ? "Gelir" : "Gider"),
            },
            {
              key: "before",
              label: "Geçen yıl",
              width: "minmax(130px, 1fr)",
              align: "end",
              render: ({ before }) =>
                before === 0 ? "–" : formatMoney(before),
            },
            {
              key: "amount",
              label: "Yıllık tutar",
              width: "minmax(140px, 1fr)",
              align: "end",
              render: (row) => {
                const amount = amountOf(row);
                return amount === null || amount === 0
                  ? "·"
                  : formatMoney(amount);
              },
              edit: {
                text: (row) => {
                  const amount = amountOf(row);
                  return amount === null
                    ? ""
                    : (amount / 100).toLocaleString("tr-TR", {
                        maximumFractionDigits: 2,
                      });
                },
                parse: (typed) => {
                  if (typed.trim() === "") return { value: null };
                  const amount = parseKurus(typed);
                  return amount === null || amount < 0
                    ? { error: "Yıllık tutarı yazın; örneğin 120.000." }
                    : { value: amount };
                },
              },
            },
            ...(hasFlats
              ? [
                  {
                    key: "key",
                    label: "Dağıtım",
                    width: "minmax(180px, 1.2fr)",
                    render: (row: BudgetItem) =>
                      row.kind === "income"
                        ? "–"
                        : keyOf(row) || "Arsa payına göre",
                    edit: {
                      text: keyOf,
                      isDisabled: (row: BudgetItem) => row.kind === "income",
                      parse: (typed: string) => {
                        const word = lower(typed.trim());
                        if (word === "") return { value: null };
                        const found = keys.filter(({ name }) =>
                          lower(name).startsWith(word)
                        );
                        const exact = found.find(
                          ({ name }) => lower(name) === word
                        );
                        const one =
                          exact ?? (found.length === 1 ? found[0] : undefined);
                        return one === undefined
                          ? {
                              error: `Şunlardan birini yazın: ${keys.map(({ name }) => name).join(", ")}.`,
                            }
                          : { value: one.id };
                      },
                    },
                  },
                ]
              : []),
          ]}
          onChange={(changes) =>
            setDrafts((before) => {
              const next = new Map(before);
              for (const { columnKey, row, value } of changes)
                next.set(row.id, {
                  ...next.get(row.id),
                  ...(columnKey === "key"
                    ? { key: value as string | null }
                    : { amount: value as number | null }),
                });
              return next;
            })
          }
          testId="budget-grid"
        />
        <p className="hd-membership-note hd-membership-strip">
          Yıllık tutar aylara eşit bölünür. Değiştirip kaydettiğinizde önceki
          bütçe saklanır.
          {hasFlats
            ? " Dağıtım sütununa anahtarın ilk harflerini yazmanız yeter; boş kalan arsa payına göre dağıtılır."
            : ""}
        </p>
      </PatternState>
    </Screen>
  );
};

export { BudgetPage };

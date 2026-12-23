import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteButton } from "@handijitcom/app-kit/react";
import { formatCashDifference } from "@handijitcom/domain-treasury";
import type { CashSession } from "@handijitcom/domain-treasury";
import { TransferDialog } from "@handijitcom/domain-treasury/react";
import {
  formatMoney,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { day, inUse, money, name, text, yesNo } from "../columns";
import { DepositDialog } from "../dialogs/collect";
import { ReasonDialog } from "../dialogs/reason";
import {
  formFields,
  LIST_LIMIT,
  textOf,
  today,
  useEngine,
  useOption,
  useScreenNavigation,
} from "../kit";
import type { Page, Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { CashTab } from "../routes";
import { postedColumns } from "../shares";
import type { PostedShare } from "../shares";
import { TakeBackShareDialog } from "./FundPage";
import type { OpenExpense } from "./SharePage";
import { useHasFlats } from "./UnitsPage";

/** Money held for an account (`treasury.deposit.list`). */
type Held = {
  readonly id: string;
  readonly name: string;
  readonly on: string;
  readonly amount: number;
  readonly remaining: number;
  readonly status: string;
  readonly events: readonly {
    readonly id: string;
    readonly canTakeBack: boolean;
  }[];
};
type Act =
  | { readonly kind: "expense"; readonly id: string; readonly name: string }
  | { readonly kind: "deposit"; readonly event: string; readonly name: string }
  | { readonly kind: "refund"; readonly held: Held }
  | { readonly kind: "share"; readonly share: PostedShare }
  | { readonly kind: "receive" }
  | { readonly kind: "transfer" };

const includes = (text: string, search = ""): boolean =>
  text.toLocaleLowerCase("tr").includes(search.toLocaleLowerCase("tr"));

/** Kasa ve giderler: what was spent, what is held, the closed days, the tills and banks. */
const CashPage = ({
  tab = "expenses",
}: {
  readonly tab?: CashTab;
}): ReactElement => {
  const { call, lower, print, profile, recordOf, term } = useEngine();
  const navigation = useScreenNavigation();
  const optionOf = useOption();
  const [act, setAct] = useState<Act | null>(null);
  const [revision, setRevision] = useState(0);
  const hasFlats = useHasFlats();
  const isShared = hasFlats && profile.isModuleOn("allocation");
  const hasFunds = isShared && profile.isModuleOn("fund");
  const accounts = useLoad(
    () => call<Page>("treasury.account:list", { limit: LIST_LIMIT }),
    [revision]
  );
  const tills = (accounts.data?.rows ?? []).filter(
    (row) => row["kind"] === "cash"
  );
  const close = (): void => setAct(null);
  const again = (): void => setRevision((round) => round + 1);
  const small = (label: string, onClick: () => void): ReactElement => (
    <WriteButton
      type="button"
      variant={UIVariant.SECONDARY}
      size={UISize.SMALL}
      onClick={onClick}
    >
      {label}
    </WriteButton>
  );
  return (
    <>
      <ListScreen
        title={term("cash")}
        activeId={tab}
        routeOf={(id) => ({ view: "cash", tab: id as CashTab })}
        revision={revision}
        testId="cash"
        moreActions={[
          ...(isShared
            ? [
                {
                  id: "share",
                  label: "Gider dağıt",
                  isWrite: true,
                  onSelect: () => navigation.navigate({ view: "share" }),
                },
                {
                  id: "meters",
                  label: "Sayaç okuma",
                  isWrite: true,
                  onSelect: () => navigation.navigate({ view: "meters" }),
                },
              ]
            : []),
          ...(profile.isModuleOn("allocation")
            ? [
                {
                  id: "budget",
                  label: "Bütçe",
                  onSelect: () => navigation.navigate({ view: "budget" }),
                },
              ]
            : []),
          {
            id: "day-end",
            label: "Gün sonu",
            isWrite: true,
            onSelect: () => navigation.navigate({ view: "day-end" }),
          },
          {
            id: "transfer",
            label: "Kasa ve banka arası aktar",
            isWrite: true,
            onSelect: () => setAct({ kind: "transfer" }),
          },
          {
            id: "bank",
            label: "Banka ekstresi",
            onSelect: () => navigation.navigate({ view: "bank" }),
          },
        ]}
        tabs={[
          listTab({
            id: "expenses",
            label: term("expense.plural"),
            source: "treasury.expense",
            record: "expense",
            noun: lower("expense"),
            empty: `Henüz ${lower("expense")} yok.`,
            placeholder: "Kime, kalem ya da açıklama",
            add: { label: "Gider ekle" },
            // What is written in the till does not change; it is taken back.
            onOpen: (row: Row) => {
              if (row["is_taken_back"] !== true)
                setAct({
                  kind: "expense",
                  id: row.id,
                  name: `${textOf(row, "category_name") ?? ""} · ${formatMoney(row["amount"] as number)}`,
                });
            },
            hint: "Satıra tıklayınca gider geri alınabilir",
            columns: [
              day("date", "Tarih"),
              name(term("cashCategory"), "category_name"),
              text("party_name", "Kime"),
              text("description", "Açıklama"),
              text("account_name", term("moneyAccount")),
              money("amount", "Tutar"),
              {
                key: "state",
                label: "Durum",
                render: (row) =>
                  row["is_taken_back"] === true ? (
                    <StatusBadge tone="neutral">Geri alındı</StatusBadge>
                  ) : (
                    "–"
                  ),
              },
            ],
          }),
          ...(isShared
            ? [
                listTab<OpenExpense>({
                  id: "unshared",
                  label: "Dağıtılmadı",
                  source: ({ search, limit }) =>
                    call<Page<OpenExpense>>("allocation.expenses", {
                      limit,
                      ...(search === undefined ? {} : { search }),
                    }),
                  noun: lower("expense"),
                  empty: `Dağıtılmamış ${lower("expense")} yok.`,
                  placeholder: "Kime, kalem ya da açıklama",
                  hint: "Aidatla karşılanan gider dağıtılmaz",
                  add: {
                    label: "Gider dağıt",
                    onClick: () => navigation.navigate({ view: "share" }),
                  },
                  columns: [
                    {
                      key: "date",
                      label: "Tarih",
                      render: (row) => formatDay(row.date),
                    },
                    {
                      key: "category",
                      label: term("cashCategory"),
                      isAlwaysVisible: true,
                      render: (row) => row.category,
                    },
                    {
                      key: "description",
                      label: "Açıklama",
                      render: (row) => row.description || "–",
                    },
                    {
                      key: "amount",
                      label: "Tutar",
                      isMoney: true,
                      render: (row) => formatMoney(row.amount),
                    },
                    {
                      key: "act",
                      srLabel: "İşlemler",
                      align: "end",
                      render: (row) =>
                        small("Dağıt", () =>
                          navigation.navigate({
                            view: "share",
                            expense: row.id,
                          })
                        ),
                    },
                  ],
                }),
                listTab<PostedShare>({
                  id: "shared",
                  label: "Dağıtılan",
                  source: async ({ search, limit }) => {
                    const rows = (
                      await call<readonly PostedShare[]>(
                        "allocation.run.list",
                        {}
                      )
                    ).filter((row) => includes(row.label, search));
                    return { rows: rows.slice(0, limit), total: rows.length };
                  },
                  noun: "dağıtım",
                  empty: "Henüz dağıtılan gider yok.",
                  placeholder: "Gider kalemi ya da ay",
                  columns: postedColumns({
                    onPrint: (row) =>
                      void print({
                        output: "allocation-basis",
                        record: row.id,
                      }),
                    onTakeBack: (share) => setAct({ kind: "share", share }),
                  }),
                }),
              ]
            : []),
          listTab<Held>({
            id: "deposits",
            label: "Teminatlar",
            source: async ({ search, limit }) => {
              const rows = (
                await call<readonly Held[]>("treasury.deposit.list", {})
              ).filter((row) => includes(row.name, search));
              return { rows: rows.slice(0, limit), total: rows.length };
            },
            noun: "teminat",
            empty: "Emanette teminat yok.",
            hint: "Teminat borçtan düşülmez",
            add: {
              label: "Teminat al",
              onClick: () => setAct({ kind: "receive" }),
            },
            columns: [
              {
                key: "name",
                label: "Kimden",
                isAlwaysVisible: true,
                render: (row) => row.name,
              },
              {
                key: "on",
                label: "Alındığı gün",
                render: (row) => formatDay(row.on),
              },
              {
                key: "amount",
                label: "Alınan",
                isMoney: true,
                render: (row) => formatMoney(row.amount),
              },
              {
                key: "remaining",
                label: "Emanette kalan",
                isMoney: true,
                render: (row) => formatMoney(row.remaining),
              },
              {
                key: "act",
                srLabel: "İşlemler",
                align: "end",
                render: (row) => {
                  const last = row.events.findLast((each) => each.canTakeBack);
                  return (
                    <span className="hd-membership-actions">
                      {row.remaining > 0 &&
                        small("İade et", () =>
                          setAct({ kind: "refund", held: row })
                        )}
                      {last !== undefined &&
                        small("Son işlemi geri al", () =>
                          setAct({
                            kind: "deposit",
                            event: last.id,
                            name: row.name,
                          })
                        )}
                    </span>
                  );
                },
              },
            ],
          }),
          ...(hasFunds
            ? [
                listTab({
                  id: "funds",
                  label: term("fund.plural"),
                  source: "fund.fund",
                  record: "fund",
                  fields: formFields(recordOf("fund")),
                  noun: lower("fund"),
                  empty: `Henüz ${lower("fund")} yok.`,
                  emptyHint:
                    "Çatı, asansör, demirbaş gibi aidat dışında toplanan para için bir fon açın.",
                  add: {
                    label: `Yeni ${lower("fund")}`,
                    onSaved: (id: string) =>
                      navigation.navigate({ view: "fund", id }),
                  },
                  onOpen: (row: Row) =>
                    navigation.navigate({ view: "fund", id: row.id }),
                  columns: [
                    name(),
                    money("asked", "İstenen"),
                    money("collected", "Toplanan"),
                    money("spent", "Harcanan"),
                    money("left", "Kalan"),
                  ],
                }),
              ]
            : []),
          listTab<CashSession>({
            id: "days",
            label: "Gün sonları",
            source: (query) =>
              call<Page<CashSession>>("treasury.session.list", query),
            noun: "gün",
            empty: "Henüz kapanmış gün yok.",
            placeholder: "Tarih (21.12.2026)",
            hint: "Satıra tıklayınca gün sonu tutanağı açılır",
            onOpen: (row) =>
              void print({ output: "cash-close", record: row.id }),
            add: {
              label: "Gün sonu yap",
              onClick: () => navigation.navigate({ view: "day-end" }),
            },
            columns: [
              {
                key: "day",
                label: "Gün",
                isAlwaysVisible: true,
                render: (row) => formatDay(row.closingDate as string),
              },
              // Two tills close on one day: each row says whose it is.
              ...(tills.length > 1
                ? [
                    {
                      key: "till",
                      label: "Kasa",
                      isAlwaysVisible: true,
                      render: (row: CashSession) =>
                        String(
                          tills.find(({ id }) => id === row.accountId)?.[
                            "name"
                          ] ?? "–"
                        ),
                    },
                  ]
                : []),
              {
                key: "expected",
                label: "Kasada olması gereken",
                isMoney: true,
                render: (row) => formatMoney(row.expected ?? 0),
              },
              {
                key: "counted",
                label: "Sayılan",
                isMoney: true,
                render: (row) => formatMoney(row.counted ?? 0),
              },
              {
                key: "difference",
                label: "Fark",
                isMoney: true,
                render: (row) => formatCashDifference(row.difference ?? 0),
              },
              { key: "note", label: "Not", render: (row) => row.note ?? "–" },
            ],
          }),
          listTab({
            id: "accounts",
            label: term("moneyAccount.plural"),
            source: "treasury.account",
            record: "money_account",
            noun: "kasa ve banka",
            empty: "Henüz kasa ya da banka yok.",
            add: { label: "Kasa ya da banka ekle" },
            columns: [
              name(),
              {
                key: "kind",
                label: "Tür",
                render: (row) => optionOf("money_account", "kind", row["kind"]),
              },
              money("balance", "Mevcut tutar"),
              yesNo("is_active", "Kullanımda"),
            ],
          }),
          listTab({
            id: "categories",
            label: term("cashCategory.plural"),
            source: "treasury.category",
            record: "cash_category",
            noun: lower("cashCategory"),
            empty: `Henüz ${lower("cashCategory")} yok.`,
            add: { label: `Yeni ${lower("cashCategory")}` },
            columns: [
              name(),
              {
                key: "kind",
                label: "Tür",
                render: (row) => optionOf("cash_category", "kind", row["kind"]),
              },
              inUse,
            ],
          }),
          ...(isShared
            ? [
                listTab({
                  id: "keys",
                  label: term("shareKey.plural"),
                  source: "allocation.key",
                  record: "share_key",
                  noun: lower("shareKey"),
                  empty: `Henüz ${lower("shareKey")} yok.`,
                  add: { label: `Yeni ${lower("shareKey")}` },
                  columns: [name(), text("parts", "Nasıl")],
                }),
              ]
            : []),
        ]}
      />
      {(act?.kind === "expense" || act?.kind === "deposit") && (
        <ReasonDialog
          title={
            act.kind === "expense"
              ? `Gideri geri al · ${act.name}`
              : `Teminat işlemini geri al · ${act.name}`
          }
          description="Para, çıktığı ya da girdiği kasaya veya bankaya ters kayıtla döner."
          submitLabel="Geri al"
          onClose={close}
          onSubmit={async (reason) => {
            await (act.kind === "expense"
              ? call("treasury.expense.reverse", { expense: act.id, reason })
              : call("treasury.deposit.reverse", { event: act.event, reason }));
            toast.success("Geri alındı.");
            again();
          }}
        />
      )}
      {(act?.kind === "receive" || act?.kind === "refund") && (
        <DepositDialog
          {...(act.kind === "refund" ? { held: act.held } : {})}
          onClose={close}
          onSaved={again}
        />
      )}
      {act?.kind === "share" && (
        <TakeBackShareDialog share={act.share} onClose={close} onDone={again} />
      )}
      {act?.kind === "transfer" && accounts.data !== null && (
        <TransferDialog
          isOpen
          onClose={close}
          port={{
            transfer: async ({
              fromAccountId,
              toAccountId,
              amount,
              date,
              description,
            }) => {
              await call("treasury.transfer", {
                from: fromAccountId,
                to: toAccountId,
                amount,
                date,
                description: description ?? null,
              });
              toast.success(`${formatMoney(amount)} aktarıldı.`);
              again();
            },
          }}
          accounts={accounts.data.rows.map((row) => ({
            id: row.id as never,
            name: textOf(row, "name") ?? "",
            currency: "TRY" as never,
          }))}
          today={today()}
        />
      )}
    </>
  );
};

export { CashPage };

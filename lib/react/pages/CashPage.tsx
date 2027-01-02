import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteButton } from "@handijitcom/app-kit/react";
import { formatCashDifference } from "@handijitcom/domain-treasury";
import type { CashSession } from "@handijitcom/domain-treasury";
import { TransferDialog } from "@handijitcom/domain-treasury/react";
import { formatMoney, StatusBadge, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { day, long, money, name, percent, text, yesNo } from "../columns";
import { RowButton } from "../buttons";
import { CashMoveDialog, DepositDialog } from "../dialogs/collect";
import { ReasonDialog } from "../dialogs/reason";
import {
  formFields,
  LIST_LIMIT,
  textOf,
  toast,
  today,
  useEngine,
  useOption,
  useScreenNavigation,
} from "../kit";
import type { Page, Row } from "../kit";
import { ListScreen, listTab, rulesTab } from "../list";
import type { CashTab } from "../routes";
import { postedColumns } from "../shares";
import type { PostedShare } from "../shares";
import { BudgetPanel } from "./BudgetPage";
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
/** Money put in or taken out by hand (`treasury.move.list`). */
type HandMove = {
  readonly id: string;
  readonly date: string;
  readonly amount: number;
  readonly account: string;
  readonly description: string;
  readonly isTakenBack: boolean;
};
/** `treasury.session.list`. */
type ClosedDay = CashSession & {
  /** The till's last closing: the one that can be taken back. */
  readonly isLast: boolean;
};
type Act =
  | {
      readonly kind: "expense";
      readonly id: string;
      readonly name: string;
      readonly isShared: boolean;
    }
  | { readonly kind: "move" }
  | { readonly kind: "reopen"; readonly id: string; readonly name: string }
  | { readonly kind: "deposit"; readonly event: string; readonly name: string }
  | { readonly kind: "refund"; readonly held: Held }
  | { readonly kind: "share"; readonly share: PostedShare }
  | { readonly kind: "receive" }
  | { readonly kind: "transfer" };

/** Kasa ve giderler: what was spent, what is held, the closed days, the tills and banks. */
const CashPage = ({
  tab = "expenses",
  year,
}: {
  readonly tab?: CashTab;
  /** The budget's year; default this one. */
  readonly year?: string;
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
        routeOf={(id) =>
          id === "budget"
            ? { view: "budget" }
            : { view: "cash", tab: id as CashTab }
        }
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
          {
            id: "day-end",
            label: "Gün sonu",
            isWrite: true,
            onSelect: () => navigation.navigate({ view: "day-end" }),
          },
          {
            id: "move",
            label: "Para girişi ya da çıkışı",
            isWrite: true,
            onSelect: () => setAct({ kind: "move" }),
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
            initial: { date: today() },
            empty: `Henüz ${lower("expense")} yok.`,
            placeholder: "Kime, kalem ya da açıklama",
            add: { label: "Gider ekle", isNew: true },
            // What is written in the till does not change; it is taken back.
            closed: "final",
            hint: "Satıra tıklayınca gider düzeltilir",
            columns: [
              day("date", "Tarih"),
              name(term("cashCategory"), "category_name"),
              long(text("party_name", "Kime")),
              long(text("description", "Açıklama")),
              money("amount", "Tutar"),
              text("account_name", term("moneyAccount")),
              percent("vat_rate", "KDV"),
              text("document_ref", "Belge no"),
              {
                key: "state",
                label: "Durum",
                render: (row) =>
                  row["is_taken_back"] === true ? (
                    <StatusBadge tone="neutral">Geri alındı</StatusBadge>
                  ) : row["is_shared"] === true ? (
                    <StatusBadge tone="info">Dağıtıldı</StatusBadge>
                  ) : (
                    "–"
                  ),
              },
              {
                key: "act",
                srLabel: "İşlemler",
                align: "end",
                render: (row) =>
                  row["is_taken_back"] === true ? null : (
                    <RowButton
                      label="Geri al"
                      onClick={() =>
                        setAct({
                          kind: "expense",
                          id: row.id,
                          name: `${textOf(row, "category_name") ?? ""} · ${formatMoney(row["amount"] as number)}`,
                          isShared: row["is_shared"] === true,
                        })
                      }
                    />
                  ),
              },
            ],
          }),
          ...(isShared
            ? [
                listTab<OpenExpense>({
                  id: "unshared",
                  closed: "final",
                  label: "Dağıtılmadı",
                  source: { channel: "allocation.expenses" },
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
                      // A long text takes a second line: the amounts after it stay in sight at 1280 pixels.
                      key: "description",
                      isWrapped: true,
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
                  closed: "final",
                  label: "Dağıtılan",
                  source: {
                    whole: "allocation.run.list",
                    textOf: (row) => row.label,
                  },
                  empty: "Henüz dağıtılan gider yok.",
                  placeholder: "Gider kalemi ya da ay",
                  columns: postedColumns({
                    onPrint: (row) =>
                      print({
                        output: "allocation-basis",
                        record: row.id,
                      }),
                    onTakeBack: (share) => setAct({ kind: "share", share }),
                  }),
                }),
              ]
            : []),
          ...(profile.isModuleOn("allocation")
            ? [
                {
                  ...rulesTab(
                    <BudgetPanel {...(year === undefined ? {} : { year })} />
                  ),
                  id: "budget",
                  label: "Bütçe",
                },
              ]
            : []),
          listTab<Held>({
            id: "deposits",
            closed: "final",
            label: "Teminatlar",
            source: {
              whole: "treasury.deposit.list",
              textOf: (row) => row.name,
            },
            empty: "Emanette teminat yok.",
            hint: "Teminat borçtan düşülmez",
            add: {
              label: "Teminat al",
              isNew: true,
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
                    money("target", "Hedef"),
                    money("asked", "İstenen"),
                    money("collected", "Toplanan"),
                    money("spent", "Harcanan"),
                    money("left", "Kalan", formatMoney(0)),
                  ],
                }),
              ]
            : []),
          listTab<HandMove>({
            id: "moves",
            closed: "final",
            label: "Giriş ve çıkışlar",
            source: {
              whole: "treasury.move.list",
              textOf: (row) => `${row.description} ${row.account}`,
            },
            empty: "Elle yazılan para girişi ya da çıkışı yok.",
            placeholder: "Açıklama ya da kasa",
            hint: "Gelir ya da gider sayılmaz",
            add: {
              label: "Para girişi ya da çıkışı",
              isNew: true,
              onClick: () => setAct({ kind: "move" }),
            },
            columns: [
              {
                key: "date",
                label: "Tarih",
                render: (row) => formatDay(row.date),
              },
              {
                // A long text takes a second line: the amounts after it stay in sight at 1280 pixels.
                key: "description",
                isWrapped: true,
                label: "Açıklama",
                isAlwaysVisible: true,
                render: (row) => row.description,
              },
              {
                key: "account",
                label: term("moneyAccount"),
                render: (row) => row.account,
              },
              {
                key: "in",
                label: "Giren",
                isMoney: true,
                render: (row) =>
                  row.amount > 0 ? formatMoney(row.amount) : "–",
              },
              {
                key: "out",
                label: "Çıkan",
                isMoney: true,
                render: (row) =>
                  row.amount < 0 ? formatMoney(-row.amount) : "–",
              },
              {
                key: "act",
                srLabel: "İşlemler",
                align: "end",
                render: (row) =>
                  row.isTakenBack ? (
                    <StatusBadge tone="neutral">Geri alındı</StatusBadge>
                  ) : (
                    <RowButton
                      label="Geri al"
                      onClick={() =>
                        setAct({
                          kind: "expense",
                          id: row.id,
                          name: row.description,
                          isShared: false,
                        })
                      }
                    />
                  ),
              },
            ],
          }),
          listTab<ClosedDay>({
            id: "days",
            closed: "final",
            label: "Gün sonları",
            source: { channel: "treasury.session.list" },
            empty: "Henüz kapanmış gün yok.",
            placeholder: "Tarih (21.12.2026)",
            hint: "Satıra tıklayınca gün sonu tutanağı açılır",
            isAct: true,
            onOpen: (row) => print({ output: "cash-close", record: row.id }),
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
                      render: (row: ClosedDay) =>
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
              {
                key: "act",
                srLabel: "İşlemler",
                align: "end",
                render: (row) =>
                  row.isLast ? (
                    <RowButton
                      label="Geri al"
                      onClick={() =>
                        setAct({
                          kind: "reopen",
                          id: row.id,
                          name: formatDay(row.closingDate as string),
                        })
                      }
                    />
                  ) : null,
              },
            ],
          }),
          listTab({
            id: "accounts",
            label: term("moneyAccount.plural"),
            source: "treasury.account",
            record: "money_account",
            empty: "Henüz kasa ya da banka yok.",
            add: { label: "Kasa ya da banka ekle", isNew: true },
            columns: [
              name(),
              {
                key: "kind",
                label: "Tür",
                render: (row) => optionOf("money_account", "kind", row["kind"]),
              },
              money("balance", "Mevcut tutar", formatMoney(0)),
              yesNo("is_active", "Kullanımda"),
            ],
          }),
          listTab({
            id: "categories",
            label: term("cashCategory.plural"),
            source: "treasury.category",
            record: "cash_category",
            empty: `Henüz ${lower("cashCategory")} yok.`,
            add: { label: `Yeni ${lower("cashCategory")}` },
            columns: [
              name(),
              {
                key: "kind",
                label: "Tür",
                render: (row) => optionOf("cash_category", "kind", row["kind"]),
              },
            ],
          }),
          ...(isShared
            ? [
                listTab({
                  id: "keys",
                  label: term("shareKey.plural"),
                  source: "allocation.key",
                  record: "share_key",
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
              ? `Geri al · ${act.name}`
              : `Teminat işlemini geri al · ${act.name}`
          }
          description={
            act.kind === "expense" && act.isShared
              ? `Bu ${lower("expense")} dağıtılmış: dairelere yazılan borçları da silinir, ödeyenlerin parası hesaplarında alacak kalır. Aynı dağıtımdaki öteki ${lower("expense.plural")} “Dağıtılmadı” sekmesine döner.`
              : "Para, çıktığı ya da girdiği kasaya veya bankaya ters kayıtla döner."
          }
          submitLabel="Geri al"
          onClose={close}
          onSubmit={async (reason) => {
            await (act.kind === "expense"
              ? call("treasury.expense.reverse", {
                  expense: act.id,
                  reason,
                  withShares: act.isShared,
                })
              : call("treasury.deposit.reverse", { event: act.event, reason }));
            toast.success("Geri alındı.");
            again();
          }}
        />
      )}
      {act?.kind === "reopen" && (
        <ReasonDialog
          title={`${act.name} gün sonu geri alınsın mı?`}
          description="Kasa yeniden açılır, yazılan sayım farkı kalkar. Parayı yeniden sayıp gün sonunu bir daha yaparsınız."
          submitLabel="Gün sonunu geri al"
          onClose={close}
          onSubmit={async (reason) => {
            await call("treasury.session.reopen", { session: act.id, reason });
            toast.success("Gün sonu geri alındı.", {
              action: {
                label: "Yeniden say",
                onClick: () => navigation.navigate({ view: "day-end" }),
              },
            });
            again();
          }}
        />
      )}
      {act?.kind === "move" && accounts.data !== null && (
        <CashMoveDialog
          accounts={accounts.data.rows
            .filter((row) => row["is_active"] !== false)
            .toSorted(
              (a, b) =>
                Number(b["kind"] === "cash") - Number(a["kind"] === "cash")
            )
            .map((row) => ({ id: row.id, name: textOf(row, "name") ?? "" }))}
          onClose={close}
          onSaved={again}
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
              accept,
            }) => {
              await call("treasury.transfer", {
                from: fromAccountId,
                to: toAccountId,
                amount,
                date,
                description: description ?? null,
                ...(accept === undefined ? {} : { accept }),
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

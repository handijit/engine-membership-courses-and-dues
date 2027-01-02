import { readAll } from "@handijitcom/app-kit/program-react";
import { Reference, WriteButton } from "@handijitcom/app-kit/react";
import { formatMoney, UISize, UIVariant } from "@handijitcom/ui";
import { textCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  badge,
  balance,
  count,
  day,
  inUse,
  long,
  money,
  name,
  percent,
  phone,
  text,
} from "../columns";
import { useNotices } from "../dialogs/account";
import { CollectFor, CollectFrom } from "../dialogs/collect";
import {
  attempt,
  numberOf,
  textOf,
  toast,
  useEngine,
  useFieldSave,
  useOpen,
  useOption,
  useScreenNavigation,
} from "../kit";
import type { Filters, Named, Row } from "../kit";
import { LEGAL_TONES } from "../legal";
import { ListScreen, listTab } from "../list";
import { useHasFlats } from "./UnitsPage";
import type { DuesTab, Route } from "../routes";

const STATES: readonly {
  readonly id: DuesTab;
  readonly label: string;
  readonly filters: Filters;
  readonly empty: string;
  /** The part of the debt the tab is about, beside the whole. */
  readonly part?: ReturnType<typeof money>;
}[] = [
  {
    id: "due",
    label: "Vadesi gelen",
    filters: { due: true },
    empty: "Bu hafta vadesi gelen borç yok.",
    part: money("due_amount", "Vadesi gelen"),
  },
  {
    id: "overdue",
    label: "Gecikmiş",
    filters: { overdue: true },
    empty: "Gecikmiş borç yok.",
    part: money("late_amount", "Gecikmiş"),
  },
  {
    id: "owing",
    label: "Borçlu",
    filters: { debtor: true },
    empty: "Borçlu yok.",
  },
  {
    id: "all",
    label: "Tümü",
    filters: {},
    empty: "Henüz borç ya da tahsilat yok.",
  },
];

/** Whom an account is for, each with their own part where there are more: "Kaan 12.500,00 TL, Ece …". */
const sharesText = (row: Row): string => {
  const shares = row["shares"] as readonly {
    readonly name: string;
    readonly amount: number;
  }[];
  return shares
    .map(({ name: who, amount }) =>
      shares.length > 1 && amount > 0 ? `${who} ${formatMoney(amount)}` : who
    )
    .join(", ");
};

/** The page of an account: a person's own is on the person's page, another's is its own. */
const routeOf = (row: Row): Route =>
  row["kind"] === "person"
    ? { view: "person", id: String(row["contact"]), tab: "account" }
    : { view: "account", id: row.id };

/** Borçlar ve tahsilat: who owes what and since when, families' accounts and the late rules. */
const DuesPage = ({
  tab = "due",
}: {
  readonly tab?: DuesTab;
}): ReactElement => {
  const { call, lower, print, profile, term } = useEngine();
  const navigation = useScreenNavigation();
  const open = useOpen();
  const optionOf = useOption();
  const hasFlats = useHasFlats();
  const hasLearners = profile.menu.includes("groups");
  const notices = useNotices();
  const [revision, setRevision] = useState(0);
  const [collecting, setCollecting] = useState<Named | "ask" | null>(null);
  const close = (): void => setCollecting(null);
  const collected = (): void => {
    close();
    setRevision((round) => round + 1);
  };
  const putLegal = useFieldSave("billing.legal", () =>
    setRevision((round) => round + 1)
  );
  const accounts = {
    source: "party.account",
    placeholder: hasLearners
      ? `Ödeyen, ${lower("person")} ya da telefon`
      : "Ad ya da telefon",
    onOpen: (row: Row) => navigation.navigate(routeOf(row)),
    columns: [
      long(name()),
      ...(hasLearners
        ? [
            {
              key: "learners",
              isWrapped: true,
              label: term("person"),
              render: (row: Row) => sharesText(row) || "–",
            },
          ]
        : []),
      balance(),
      money("late_amount", "Gecikmiş"),
      {
        key: "contact",
        isWrapped: true,
        label: "Ödeyen",
        readOnly: "page" as const,
        render: (row: Row) => {
          // A firm is no person's card: its own row opens its account.
          const onOpen =
            row["kind"] === "company"
              ? undefined
              : open("person", textOf(row, "contact"));
          return (
            <Reference
              text={textOf(row, "contact_name") ?? "–"}
              {...(onOpen === undefined ? {} : { onOpen })}
            />
          );
        },
      },
      ...(hasFlats ? [] : [long(text("services", term("service")))]),
      day("last_payment", "Son tahsilat"),
      phone(),
      {
        key: "kind",
        label: "Tür",
        readOnly: "page" as const,
        render: (row: Row) => optionOf("account", "kind", row["kind"]),
      },
      {
        key: "collect",
        srLabel: "Tahsil et",
        align: "end" as const,
        render: (row: Row) =>
          (numberOf(row, "balance") ?? 0) > 0 && (
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.SMALL}
              onClick={() =>
                setCollecting({ id: row.id, name: textOf(row, "name") ?? "" })
              }
            >
              Tahsil et
            </WriteButton>
          ),
      },
    ],
  };
  return (
    <>
      <ListScreen
        title={term("dues")}
        activeId={tab}
        routeOf={(id) => ({ view: "dues", tab: id as DuesTab })}
        revision={revision}
        testId="dues"
        actions={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => navigation.navigate({ view: "dues-run" })}
          >
            Toplu aidat
          </WriteButton>
        }
        moreActions={[
          {
            id: "late",
            label: `${term("lateFee")} uygula`,
            isWrite: true,
            onSelect: () => navigation.navigate({ view: "late" }),
          },
          ...(profile.isModuleOn("fund") && hasFlats
            ? [
                {
                  id: "levy",
                  label: "Fon için para iste",
                  isWrite: true,
                  onSelect: () => navigation.navigate({ view: "levy" }),
                },
              ]
            : []),
          {
            id: "invoices",
            label: term("invoice.plural"),
            onSelect: () => navigation.navigate({ view: "invoices" }),
          },
          {
            id: "bank",
            label: "Banka ekstresi",
            onSelect: () => navigation.navigate({ view: "bank" }),
          },
          {
            id: "notices",
            label: `${term("notice")} yazdır`,
            onSelect: () =>
              attempt(async () => {
                const rows = await readAll<Row>(call, "party.account:list", {
                  filters: { overdue: true },
                });
                if (rows.length === 0) {
                  toast.info("Gecikmiş borç yok.");
                  return;
                }
                await notices(
                  rows.map((row) => ({
                    id: row.id,
                    isFlat: row["kind"] === "unit",
                  }))
                );
              }),
          },
          {
            id: "call-list",
            label: "Arama listesini yazdır",
            onSelect: () =>
              print({
                output: "call-list",
                record: "",
                params: { overdue: tab === "overdue" },
              }),
          },
        ]}
        tabs={[
          ...STATES.map(({ part, ...state }) =>
            listTab({
              ...accounts,
              ...state,
              columns: accounts.columns.flatMap((column) =>
                part !== undefined && column.key === "balance"
                  ? [part, { ...column, label: "Bütün borcu" }]
                  : column.key === part?.key
                    ? []
                    : [column]
              ),
              add: {
                label: "Tahsil et",
                isNew: true,
                onClick: () => setCollecting("ask"),
              },
            })
          ),
          listTab({
            ...accounts,
            id: "families",
            label: term("account.plural"),
            filters: { kind: ["family", "unit"] },
            empty: `Henüz ${lower("account")} yok.`,
            record: "account",
            // A flat's account opens with its holder; one opened by hand is a family's.
            ...(!hasLearners
              ? {}
              : {
                  emptyHint:
                    "Birkaç kişinin borcunu aynı kişi ödüyorsa borcu tek yerde toplayın.",
                  fields: ["name", "contact", "members"],
                  add: {
                    label: `Yeni ${lower("account")}`,
                    onSaved: (account: string) =>
                      navigation.navigate({ view: "account", id: account }),
                  },
                }),
          }),
          ...(hasFlats
            ? [
                listTab({
                  id: "legal",
                  label: "Hukuki takipte",
                  source: "billing.legal",
                  record: "legal",
                  filters: { open: true },
                  empty: "Hukuki takipte borç yok.",
                  emptyHint:
                    "Gecikmiş borcu, ödeyenin sayfasında Diğer işlemler › Hukuki takibe al ile başlatın.",
                  placeholder: "Ad ya da dosya no",
                  onOpen: (row: Row) =>
                    navigation.navigate({
                      view: "account",
                      id: String(row["account"]),
                    }),
                  columns: [
                    long(name(term("account"), "account_name")),
                    {
                      ...text("reference", "Dosya no"),
                      edit: textCell<Row>({
                        maxLength: 60,
                        placeholder: "Dosya no yazın",
                        value: (row) => textOf(row, "reference") ?? "",
                        onSave: (row, reference) =>
                          putLegal(row, {
                            reference: reference === "" ? null : reference,
                          }),
                      }),
                    },
                    money("remaining", "Kalan"),
                    badge("stage", "Durum", LEGAL_TONES, (stage) =>
                      optionOf("legal", "stage", stage)
                    ),
                    day("opened_on", "Açılış"),
                  ],
                }),
              ]
            : []),
          listTab({
            id: "rules",
            label: "Kurallar",
            source: "catalog.late-rule",
            record: "late_rule",
            empty: `Henüz ${lower("lateRule")} yok.`,
            hint: `Kural, ${lower("revenueItem.plural")} içinde seçildiği kalemin geciken borcuna uygulanır`,
            add: { label: `Yeni ${lower("lateRule")}` },
            columns: [
              name(),
              percent("rate_pct2", "Aylık oran"),
              count("grace_days", "Beklenen gün", "0"),
              inUse,
            ],
          }),
        ]}
      />
      {collecting === "ask" ? (
        <CollectFrom onClose={close} onCollected={collected} />
      ) : (
        collecting !== null && (
          <CollectFor
            account={collecting}
            onClose={close}
            onCollected={collected}
          />
        )
      )}
    </>
  );
};

export { DuesPage };

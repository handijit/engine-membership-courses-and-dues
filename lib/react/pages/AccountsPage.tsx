import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  formatBalance,
  ListPage,
  Reference,
  useNavigation,
} from "@handijitcom/app-kit/react";
import { DataTable } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  countText,
  LIST_LIMIT,
  numberOf,
  textOf,
  useEngine,
  useOpen,
  useOption,
} from "../kit";
import type { Page, Row } from "../kit";
import type { AccountsTab, Route } from "../routes";

const TABS: readonly {
  readonly id: AccountsTab;
  readonly label: string;
  readonly filters: Readonly<Record<string, unknown>>;
}[] = [
  { id: "overdue", label: "Gecikmiş", filters: { overdue: true } },
  { id: "debtors", label: "Borçlu", filters: { debtor: true } },
  { id: "all", label: "Tümü", filters: {} },
];

/** The page of an account: a person's own is on the person's page, another's is its own. */
const routeOf = (row: Row): Route =>
  row["kind"] === "person"
    ? {
        view: "person",
        id: String(row["contact"] ?? row["contact_id"]),
        tab: "account",
      }
    : { view: "account", id: row.id };

/** Aileler ve borçlar: every account that may owe, a family's or a flat's beside the people's. */
const AccountsPage = ({
  tab = "debtors",
}: {
  readonly tab?: AccountsTab;
}): ReactElement => {
  const { call, lower, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const optionOf = useOption();
  const [search, setSearch] = useState("");
  const [isAdding, setAdding] = useState(false);
  const counts = useLoad(
    () =>
      Promise.all(
        TABS.map(({ filters }) =>
          call<Page>("party.account:list", { filters, limit: 1 })
        )
      ).then((pages) => pages.map(({ total }) => total)),
    []
  );
  const list = useLoad(
    () =>
      call<Page>("party.account:list", {
        filters: TABS.find(({ id }) => id === tab)?.filters ?? {},
        limit: LIST_LIMIT,
        ...(search === "" ? {} : { search }),
      }),
    [tab, search]
  );
  const add = {
    label: `Yeni ${lower("account")}`,
    onClick: () => setAdding(true),
  };
  return (
    <>
      <ListPage
        title={`${term("account.plural")} ve borçlar`}
        primaryAction={add}
        tabs={{
          items: TABS.map(({ id, label }, index) => ({
            id,
            label,
            count: counts.data?.[index] ?? null,
          })),
          activeId: tab,
          onChange: (id) => {
            setSearch("");
            navigation.replace({ view: "accounts", tab: id as AccountsTab });
          },
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ad ya da telefon",
        }}
        moreActions={[
          {
            id: "call-list",
            label: "Arama listesini yazdır",
            onSelect: () =>
              void print({
                output: "call-list",
                record: "",
                params: { overdue: tab === "overdue" },
              }),
          },
        ]}
        footer={{ count: countText(list.data, "kayıt") }}
        isLoading={list.isLoading && list.data === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.data?.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title:
            tab === "all"
              ? "Henüz hesap yok."
              : tab === "overdue"
                ? "Gecikmiş borç yok."
                : "Borçlu yok.",
        }}
        testId="accounts"
      >
        <DataTable<Row>
          label={term("account.plural")}
          rows={list.data?.rows ?? []}
          getRowKey={(row) => row.id}
          onRowActivate={(row) => navigation.navigate(routeOf(row))}
          columns={[
            {
              key: "name",
              label: "Ad",
              isAlwaysVisible: true,
              render: (row) => textOf(row, "name"),
            },
            {
              key: "kind",
              label: "Tür",
              render: (row) => optionOf("account", "kind", row["kind"]),
            },
            {
              key: "payer",
              label: "Ödeyen",
              render: (row) => (
                <Reference
                  text={textOf(row, "contact_name") ?? ""}
                  onOpen={open("person", textOf(row, "contact"))}
                />
              ),
            },
            {
              key: "paid",
              label: "Son tahsilat",
              render: (row) => {
                const paid = textOf(row, "last_payment");
                return paid === null ? "–" : formatDay(paid);
              },
            },
            {
              key: "balance",
              label: "Hesap",
              isNumeric: true,
              render: (row) => formatBalance(numberOf(row, "balance") ?? 0),
            },
          ]}
        />
      </ListPage>
      {isAdding && (
        <ProgramRecordDialog
          record="account"
          fields={["name", "contact", "members"]}
          title={add.label}
          onClose={() => setAdding(false)}
          onSaved={(row) =>
            navigation.navigate({ view: "account", id: String(row.id) })
          }
        />
      )}
    </>
  );
};

export { AccountsPage };

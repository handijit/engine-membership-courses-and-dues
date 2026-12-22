import { useNavigation } from "@handijitcom/app-kit/react";
import { StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { inUse, money, name, percent, text, yesNo } from "../columns";
import { useEngine, useOption } from "../kit";
import type { Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { Route, ServicesTab } from "../routes";

const NEW_FIELDS = [
  "name",
  "kind",
  "price",
  "revenue_item",
  "billing_period",
  "entitlement_unit",
  "entitlement_amount",
] as const;

/** Hizmetler: what is sold and for how much, the discounts and the items income is counted by. */
const ServicesPage = ({
  tab = "active",
}: {
  readonly tab?: ServicesTab;
}): ReactElement => {
  const { lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const optionOf = useOption();
  const services = {
    source: "catalog.service",
    record: "service",
    fields: NEW_FIELDS,
    noun: lower("service"),
    onOpen: (row: Row) => navigation.navigate({ view: "service", id: row.id }),
    add: {
      label: `Yeni ${lower("service")}`,
      onSaved: (id: string) => navigation.navigate({ view: "service", id }),
    },
    columns: [
      name(term("service")),
      {
        key: "kind",
        label: "Tür",
        render: (row: Row) => optionOf("service", "kind", row["kind"]),
      },
      {
        key: "period",
        label: "Ödeme",
        render: (row: Row) =>
          optionOf("service", "billing_period", row["billing_period"]),
      },
      money("price", "Fiyat (KDV dahil)"),
      {
        key: "active",
        label: "Durum",
        render: (row: Row) => (
          <StatusBadge tone={row["active"] === true ? "info" : "neutral"}>
            {row["active"] === true ? "Satışta" : "Satışta değil"}
          </StatusBadge>
        ),
      },
    ],
  } as const;
  return (
    <ListScreen
      title={term("service.plural")}
      activeId={tab}
      routeOf={(id) => ({ view: "services", tab: id as ServicesTab })}
      testId="services"
      tabs={[
        listTab({
          ...services,
          id: "active",
          label: "Satışta",
          filters: { active: true },
          empty: `Satışta ${lower("service")} yok.`,
        }),
        listTab({
          ...services,
          id: "all",
          label: "Tümü",
          empty: `Henüz ${lower("service")} yok.`,
        }),
        listTab({
          id: "discounts",
          label: term("discount.plural"),
          source: "catalog.discount",
          record: "discount",
          noun: lower("discount"),
          empty: `Henüz ${lower("discount")} yok.`,
          hint: "Birleşenler sırayla, kalan tutardan düşülür; tek başına uygulananla karşılaştırılıp yüksek olan verilir",
          add: { label: `Yeni ${lower("discount")}` },
          columns: [
            name(),
            percent("rate_pct2", "Oran"),
            {
              key: "when",
              label: "Ne zaman",
              render: (row) => optionOf("discount", "when", row["when"]),
            },
            yesNo("joins", "Birleşir"),
            inUse,
          ],
        }),
        listTab({
          id: "items",
          label: term("revenueItem.plural"),
          source: "catalog.revenue-item",
          record: "revenue_item",
          noun: lower("revenueItem"),
          empty: `Henüz ${lower("revenueItem")} yok.`,
          hint: "Gelir raporda bu kalemlere göre toplanır",
          add: { label: `Yeni ${lower("revenueItem")}` },
          columns: [
            name(),
            percent("vat_pct2", "KDV"),
            text("late_rule_name", term("lateRule")),
            inUse,
          ],
        }),
      ]}
    />
  );
};

export { ServicesPage };

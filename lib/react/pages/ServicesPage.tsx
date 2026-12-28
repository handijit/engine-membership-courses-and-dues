import { useVatRateHint } from "@handijitcom/app-kit/program-react";
import { StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { choice, inUse, money, name, percent, yesNo } from "../columns";
import {
  useEngine,
  useKnownFields,
  useOption,
  useScreenNavigation,
} from "../kit";
import type { Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { ServicesTab } from "../routes";

const NEW_FIELDS = [
  "name",
  "kind",
  "price",
  "revenue_item",
  "billing_period",
  "entitlement_unit",
  "entitlement_amount",
  "vat_pct2",
  "exemption_code",
] as const;

/** What the forms keep in their closed "Diğer bilgiler". */
const VAT_FIELDS = ["vat_pct2", "exemption_code"] as const;

/** Hizmetler: what is sold and for how much, the discounts and the items income is counted by. */
const ServicesPage = ({
  tab = "active",
}: {
  readonly tab?: ServicesTab;
}): ReactElement => {
  const { lower, term } = useEngine();
  const known = useKnownFields("service");
  const navigation = useScreenNavigation();
  const optionOf = useOption();
  const vatHint = useVatRateHint();
  const services = {
    source: "catalog.service",
    record: "service",
    fields: known(NEW_FIELDS),
    more: VAT_FIELDS,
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
        key: "billing_period",
        label: "Ödeme",
        render: (row: Row) =>
          optionOf("service", "billing_period", row["billing_period"]),
      },
      money("price", "Fiyat (KDV dahil)"),
      {
        key: "active",
        label: "Satışta",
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
          more: ["vat_pct2"],
          ...(vatHint === undefined ? {} : { hints: { vat_pct2: vatHint } }),
          empty: `Henüz ${lower("revenueItem")} yok.`,
          hint: "Gelir raporda bu kalemlere göre toplanır",
          add: { label: `Yeni ${lower("revenueItem")}` },
          columns: [name(), choice("late_rule", term("lateRule")), inUse],
        }),
      ]}
    />
  );
};

export { ServicesPage };

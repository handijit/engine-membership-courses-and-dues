import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  PatternState,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  DataTable,
  formatMoney,
  StatusBadge,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { LIST_LIMIT, numberOf, textOf, useEngine, useOption } from "../kit";
import type { Page, Row } from "../kit";
import type { Route } from "../routes";

const NEW_FIELDS = [
  "name",
  "kind",
  "price",
  "revenue_item",
  "billing_period",
  "entitlement_unit",
  "entitlement_amount",
] as const;

/** Ayarlar › Hizmetler: what is sold; a row opens the service's own page. */
const ServiceSettings = (): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const optionOf = useOption();
  const [isAdding, setAdding] = useState(false);
  const page = useLoad(
    () => call<Page>("catalog.service:list", { limit: LIST_LIMIT }),
    []
  );
  const addLabel = `${term("service")} ekle`;
  return (
    <>
      <TableCard
        toolbar={
          <WriteButton
            variant={UIVariant.SECONDARY}
            onClick={() => setAdding(true)}
          >
            {addLabel}
          </WriteButton>
        }
      >
        <PatternState
          isLoading={page.data === null}
          error={page.error}
          onRetry={page.reload}
        >
          <DataTable<Row>
            label={term("service.plural")}
            rows={page.data?.rows ?? []}
            getRowKey={(row) => row.id}
            onRowActivate={(row) =>
              navigation.navigate({ view: "service", id: row.id })
            }
            emptyMessage={`Henüz ${lower("service")} yok.`}
            columns={[
              {
                key: "name",
                label: term("service"),
                isAlwaysVisible: true,
                render: (row) => textOf(row, "name"),
              },
              {
                key: "kind",
                label: "Tür",
                render: (row) => optionOf("service", "kind", row["kind"]),
              },
              {
                key: "period",
                label: "Ödeme",
                render: (row) =>
                  optionOf("service", "billing_period", row["billing_period"]),
              },
              {
                key: "price",
                label: "Fiyat",
                isMoney: true,
                render: (row) => formatMoney(numberOf(row, "price")),
              },
              {
                key: "active",
                label: "Durum",
                render: (row) =>
                  row["active"] === true ? (
                    <StatusBadge tone="info">Satışta</StatusBadge>
                  ) : (
                    <StatusBadge tone="neutral">Satışta değil</StatusBadge>
                  ),
              },
            ]}
          />
        </PatternState>
      </TableCard>
      {isAdding && (
        <ProgramRecordDialog
          record="service"
          fields={NEW_FIELDS}
          title={addLabel}
          onClose={() => setAdding(false)}
          onSaved={(row) =>
            navigation.navigate({ view: "service", id: String(row.id) })
          }
        />
      )}
    </>
  );
};

export { ServiceSettings };

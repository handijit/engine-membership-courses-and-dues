import type { ReportDefinition } from "@handijitcom/report";

import { byName, count, lower } from "./common";
import type { ReportWords } from "./common";

/** Who holds what of the club's, since when; what came back stays readable. */
const equipmentHeld = ({ term }: ReportWords): ReportDefinition => ({
  id: "equipment-held",
  group: "equipment",
  title: "Dağıtılan malzemeler",
  description: `Hangi ${lower(term("person"))} hangi malzemeyi, ne zaman aldı; geri verdiyse günü.`,
  keywords: "malzeme zimmet forma beden iade",
  source: `SELECT i.id AS id, i.issued_on AS date, i.returned_on AS returned_on, c.name AS name,
      c.name_sort AS name_sort, c.search AS search, p.name AS item, p.name_sort AS item_sort, COALESCE(i.size, '') AS size, i.qty AS qty,
      CASE WHEN i.returned_on IS NULL THEN 'out' ELSE 'back' END AS state
    FROM membership_issue i JOIN party_contact c ON c.id = i.contact_id
      JOIN product_variant v ON v.id = i.variant_id JOIN product_product p ON p.id = v.product_id
    WHERE i.reversed_by IS NULL AND i.deleted_at IS NULL`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Verildi", kind: "date", sort: true },
    { key: "name", label: term("person"), kind: "text", sort: "name_sort" },
    {
      key: "item",
      label: term("equipmentItem"),
      kind: "text",
      sort: "item_sort",
    },
    { key: "size", label: "Beden", kind: "text" },
    count("qty", "Adet"),
    { key: "returned_on", label: "Geri alındı", kind: "date" },
  ],
  fields: ["state"],
  filters: [
    {
      key: "state",
      label: "Durum",
      type: "choice",
      column: "state",
      options: [
        { value: "out", label: "Dağıtılan" },
        { value: "back", label: "Geri alınan" },
      ],
      default: "out",
    },
    {
      key: "period",
      label: "Verildiği gün",
      type: "dateRange",
      column: "date",
    },
    byName,
  ],
  groupings: [
    {
      key: "item",
      label: "Malzemeye göre",
      columns: ["item", "size"],
    },
    { key: "person", label: `${term("person")} başına`, columns: ["name"] },
  ],
  sort: { key: "date", direction: "desc" },
});

export { equipmentHeld };

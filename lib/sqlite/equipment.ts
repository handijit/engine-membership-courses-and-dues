import { createStore } from "@handijitcom/data/sqlite";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  seedAxisId,
  PRODUCT_TABLES,
  systemUnitId,
} from "@handijitcom/domain-product/sqlite";
import type {
  AxisValueId,
  ProductId,
  VariantId,
} from "@handijitcom/domain-product";
import type { WarehouseId } from "@handijitcom/domain-stock";
import type { RecordService } from "@handijitcom/engine-kit";
import { fieldOf, tableView } from "@handijitcom/engine-kit/sqlite";
import {
  membershipError,
  OUTPUT_NAMES,
} from "@handijitcom/engine-membership-courses-and-dues";
import { foldTurkish } from "@handijitcom/tr";

import type { People } from "./people";
import { MEMBERSHIP_TABLE } from "./schema";
import { CONTACT_TYPE } from "./services";
import { takeBackRow } from "./take-back";
import { fileName } from "./file-name";
import type { MembershipWorld } from "./world";

/** One piece in the package's quantities (`Qty4`). */
const ONE = 10_000;

/** What a piece handed out is, as the lists show it. */
type Issue = {
  readonly id: string;
  readonly contact: string;
  readonly name: string;
  readonly variant: string;
  readonly item: string;
  readonly size: string;
  readonly qty: number;
  readonly issuedOn: string;
  readonly returnedOn: string | null;
};
type IssueView = "out" | "collect" | "all";
/** A size of an item, with how many may be handed out. */
type Size = {
  readonly id: string;
  readonly size: string;
  readonly stock: number;
};
type SizeRow = { readonly size: string; readonly stock: number };

type Equipment = {
  readonly record: RecordService;
  readonly sizes: (item: string) => readonly Size[];
  readonly issues: (query: {
    readonly view: IssueView;
    readonly contact?: string | undefined;
    readonly search?: string | undefined;
    readonly limit: number;
    readonly offset: number;
  }) => { readonly rows: readonly Issue[]; readonly total: number };
  /** Hands things out, all or none; answers the issues' ids. */
  readonly issue: (given: {
    readonly day: string;
    readonly rows: readonly {
      readonly contact: string;
      readonly variant: string;
      readonly qty: number;
    }[];
  }) => readonly string[];
  readonly takeBack: (issues: readonly string[]) => void;
  /** Takes some or all of an issue back; answers the row of what came back. */
  readonly receive: (given: {
    readonly issue: string;
    readonly qty: number;
    readonly day: string;
  }) => string;
  /** What was marked as back is still with them. */
  readonly takeBackReturn: (issue: string) => void;
};

const LIST: TemplateDefinition = {
  key: "membership.issue-list",
  name: OUTPUT_NAMES["issue-list"] as string,
  kind: "list",
  paper: "A4",
  source: `{{> letterhead}}
<table class="hd-table">
<thead><tr><th>Malzeme</th><th>Beden</th><th class="num">Adet</th><th>Verildi</th></tr></thead>
<tbody>
{{#each rows as row}}
<tr><td>{{row.item}}</td><td>{{row.size}}</td><td class="num">{{row.qty}}</td><td>{{row.day}}</td></tr>
{{/each}}
</tbody>
</table>
<p>Yukarıdaki malzemeleri teslim aldım; ayrılırken geri vereceğim.</p>
<table class="hd-table"><tbody><tr><td>Teslim eden<br><br><br></td><td>Teslim alan<br>{{name}}<br><br></td></tr></tbody></table>
{{> footer}}`,
};

const dayText = (day: string): string => day.split("-").reverse().join(".");

/** `equipment`: the club's things by size, who holds them and what is still to come back. */
const createEquipment = (
  {
    clock,
    data,
    hooks,
    outputs,
    services: { products, stock },
  }: MembershipWorld,
  people: People
): Equipment => {
  const store = createStore(data, MEMBERSHIP_TABLE.issue);
  const axis = seedAxisId("Beden");

  /** The one shelf things are handed out from; a business does not see it. */
  const shelf = (): WarehouseId | null =>
    stock.warehouses.list()[0]?.id ?? null;
  const needShelf = (): WarehouseId =>
    shelf() ??
    stock.warehouses.save({ id: null, code: "MALZEME", name: "Malzeme" });
  const onShelf = (variant: string): number => {
    const place = shelf();
    return place === null
      ? 0
      : stock.available(variant as VariantId, place) / ONE;
  };
  const need = (id: string) => {
    const item = products.products.get(id as ProductId);
    if (item === null)
      throw membershipError(
        "NOT_FOUND",
        "Malzeme bulunamadı; silinmiş olabilir."
      );
    return item;
  };
  const sizes = (item: string): readonly Size[] =>
    need(item).variants.map(({ id, label }) => ({
      id,
      size: label,
      stock: onShelf(id),
    }));
  const isHeld = (variant: string): boolean =>
    data.db
      .prepare(
        "SELECT 1 FROM membership_issue WHERE variant_id = ? AND returned_on IS NULL AND reversed_by IS NULL AND deleted_at IS NULL LIMIT 1"
      )
      .get(variant) !== undefined;

  /** The size as the package keeps it: the one of that name, or a new one. */
  const valueOf = (size: string): AxisValueId => {
    const known = products.axes
      .list()
      .find(({ id }) => id === axis)
      ?.values.find(({ value }) => foldTurkish(value) === foldTurkish(size));
    return (
      known?.id ?? products.axes.saveValue(axis, { id: null, value: size })
    );
  };
  /** Makes the shelf hold what was counted. */
  const count = (variant: string, counted: number): void => {
    const gap = counted - onShelf(variant);
    if (gap === 0) return;
    stock.post(null, [
      {
        variantId: variant as VariantId,
        warehouseId: needShelf(),
        direction: gap > 0 ? 1 : -1,
        quantity: (Math.abs(gap) * ONE) as never,
        kind: gap > 0 ? "count_surplus" : "count_shortage",
        date: clock.today(),
      },
    ]);
  };

  const held = `membership_issue i JOIN product_variant v ON v.id = i.variant_id WHERE v.product_id = t.id
    AND i.returned_on IS NULL AND i.reversed_by IS NULL AND i.deleted_at IS NULL`;
  const view = tableView(data, {
    table: PRODUCT_TABLES.product,
    select: `t.name AS name,
      (SELECT GROUP_CONCAT(label, ', ') FROM (SELECT v.label FROM product_variant v
        WHERE v.product_id = t.id AND v.deleted_at IS NULL ORDER BY v.sort, v.id)) AS size_names,
      (SELECT COALESCE(SUM(b.quantity), 0) / ${String(ONE)} FROM stock_balance b JOIN product_variant v ON v.id = b.variant_id
        WHERE v.product_id = t.id) AS stock,
      (SELECT COALESCE(SUM(i.qty), 0) FROM ${held}) AS held`,
    read: (row) => ({
      sizes: sizes(row.id).map(({ size, stock: left }) => ({
        size,
        stock: left,
      })),
    }),
  });
  const record: RecordService = {
    list: view.list,
    get: view.get,
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const rows = value("sizes") as readonly SizeRow[];
      const seen = new Set<string>();
      for (const { size } of rows) {
        const key = foldTurkish(size);
        if (seen.has(key))
          throw membershipError(
            "INVALID",
            `"${size}" iki kez yazılmış; her beden bir satır olsun.`,
            "sizes"
          );
        seen.add(key);
      }
      const before = id === null ? null : need(id);
      const named = rows.map(
        ({ size }) =>
          before?.variants.find(
            ({ label }) => foldTurkish(label) === foldTurkish(size)
          ) ?? null
      );
      // A row written over in its place is the same size with its name put right.
      const kept = named.map((variant, index) => {
        const inPlace = before?.variants[index] ?? null;
        return variant ?? (named.includes(inPlace) ? null : inPlace);
      });
      for (const variant of before?.variants ?? [])
        if (!kept.includes(variant) && isHeld(variant.id))
          throw membershipError(
            "CONFLICT",
            `${variant.label} bedeninden dağıtılan var; önce geri alın.`,
            "sizes"
          );
      for (const variant of before?.variants ?? [])
        if (!kept.includes(variant)) count(variant.id, 0);
      const code = before?.code ?? products.products.nextCode();
      const saved = products.products.save({
        ...(before === null || version === null
          ? { id: null }
          : { id: before.id, version }),
        code,
        name: value("name") as string,
        baseUnitId: before?.baseUnitId ?? systemUnitId("adet"),
        axisIds: [axis],
        variants: rows.map(({ size }, index) => ({
          id: kept[index]?.id ?? null,
          key: kept[index]?.id ?? `new-${String(index)}`,
          sku: kept[index]?.sku ?? `${code}-${foldTurkish(size)}`,
          axisValues: { [axis]: valueOf(size) },
        })),
      });
      need(saved).variants.forEach(({ id: variant }, index) => {
        count(variant, (rows[index] as SizeRow).stock);
      });
      return saved;
    },
    remove: ({ id }) => {
      const { variants } = need(id);
      if (variants.some((variant) => isHeld(variant.id)))
        throw membershipError(
          "CONFLICT",
          "Dağıtılmış malzeme silinmez; önce geri alın."
        );
      for (const variant of variants) count(variant.id, 0);
      products.products.remove([id as ProductId]);
    },
  };

  /** Moves pieces between the shelf and a person. */
  const move = (
    contact: string,
    variant: string,
    qty: number,
    day: string,
    direction: 1 | -1
  ): string =>
    stock.post({ type: CONTACT_TYPE, id: contact }, [
      {
        variantId: variant as VariantId,
        warehouseId: needShelf(),
        direction,
        quantity: (qty * ONE) as never,
        kind: direction === 1 ? "custody_return" : "custody_out",
        date: day,
      },
    ])[0] as string;

  const SELECT = `SELECT i.id, i.contact_id AS contact, c.name, i.variant_id AS variant, p.name AS item, COALESCE(i.size, '') AS size,
      i.qty, i.issued_on AS issuedOn, i.returned_on AS returnedOn
    FROM membership_issue i JOIN party_contact c ON c.id = i.contact_id
      JOIN product_variant v ON v.id = i.variant_id JOIN product_product p ON p.id = v.product_id
    WHERE i.reversed_by IS NULL AND i.deleted_at IS NULL`;
  const needIssue = (id: string, isBack: boolean): Issue => {
    const found = data.db.prepare(`${SELECT} AND i.id = ?`).get(id) as
      Issue | undefined;
    if (found === undefined || (found.returnedOn !== null) !== isBack)
      throw membershipError(
        "CONFLICT",
        "Bu malzemenin kaydı değişmiş; sayfayı yenileyin."
      );
    return found;
  };
  const write = (
    { contact, issuedOn, size, variant }: Issue,
    qty: number,
    returnedOn: string | null,
    movement: string | null
  ): string =>
    store.insert({
      contact_id: contact,
      variant_id: variant,
      size,
      qty,
      issued_on: issuedOn,
      returned_on: returnedOn,
      stock_movement_id: movement,
    }).id as string;

  const issues: Equipment["issues"] = ({
    contact,
    limit,
    offset,
    search = "",
    view: of,
  }) => {
    const where = `${SELECT}
      AND (?1 = 'all' OR i.returned_on IS NULL)
      AND (?1 <> 'collect' OR c.status <> 'active' OR (
        EXISTS (SELECT 1 FROM membership_enrollment e WHERE e.contact_id = c.id AND e.deleted_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM membership_enrollment e WHERE e.contact_id = c.id AND e.deleted_at IS NULL
          AND e.status = 'active' AND (e.ends_on IS NULL OR e.ends_on >= ?2))))
      AND (?3 IS NULL OR i.contact_id = ?3)`;
    const all = (
      data.db
        .prepare(`${where} ORDER BY i.issued_on DESC, c.name_sort, i.id`)
        .all(of, clock.today(), contact ?? null) as Issue[]
    ).filter(({ item, name }) =>
      foldTurkish(`${name} ${item}`).includes(foldTurkish(search))
    );
    return { rows: all.slice(offset, offset + limit), total: all.length };
  };

  hooks.inUse.push((type, id) =>
    type === CONTACT_TYPE &&
    data.db
      .prepare(
        "SELECT 1 FROM membership_issue WHERE contact_id = ? AND returned_on IS NULL AND reversed_by IS NULL AND deleted_at IS NULL"
      )
      .get(id) !== undefined
      ? "Üzerinde malzeme olan kişi silinmez; önce malzemeyi geri alın."
      : null
  );
  outputs.register({
    // The record is the person.
    code: "issue-list",
    fileName: (_contact, _params, { name }) =>
      fileName("issue-list", name, clock.today()),
    layouts: { A4: LIST },
    data: (contact, company) => {
      const { name } = people.need(contact);
      return {
        company,
        document: {
          title: (OUTPUT_NAMES["issue-list"] as string).toLocaleUpperCase("tr"),
          subtitle: `${name} · ${dayText(clock.today())}`,
        },
        name,
        rows: issues({ view: "out", contact, limit: 500, offset: 0 }).rows.map(
          ({ issuedOn, item, qty, size }) => ({
            item,
            size,
            qty,
            day: dayText(issuedOn),
          })
        ),
      };
    },
  });

  return {
    record,
    sizes,
    issues,
    issue: ({ day, rows }) => {
      const asked = new Map<string, number>();
      const labels = new Map<string, string>();
      for (const { qty, variant } of rows)
        asked.set(variant, (asked.get(variant) ?? 0) + qty);
      for (const [variant, qty] of asked) {
        const found = products.variants.get(variant as VariantId);
        if (found === null)
          throw membershipError(
            "NOT_FOUND",
            "Beden bulunamadı; silinmiş olabilir.",
            "variant"
          );
        labels.set(variant, found.label);
        const left = onShelf(variant);
        if (left < qty)
          throw membershipError(
            "INVALID",
            `${found.product.name}, ${found.label}: depoda ${String(left)} var, ${String(qty)} verilemez. Yenisi geldiyse malzemenin kartında sayısını yazın.`,
            "variant"
          );
      }
      return rows.map(({ contact, qty, variant }) => {
        people.need(contact);
        return write(
          {
            contact,
            variant,
            issuedOn: day,
            size: labels.get(variant),
          } as Issue,
          qty,
          null,
          move(contact, variant, qty, day, -1)
        );
      });
    },
    takeBack: (ids) => {
      for (const id of ids) {
        const { contact, issuedOn, qty, variant } = needIssue(id, false);
        move(contact, variant, qty, issuedOn, 1);
        takeBackRow(data, "issue", id);
      }
    },
    receive: ({ day, issue: id, qty }) => {
      const issue = needIssue(id, false);
      if (qty > issue.qty)
        throw membershipError(
          "INVALID",
          `Üzerinde ${String(issue.qty)} tane var.`,
          "qty"
        );
      if (day < issue.issuedOn)
        throw membershipError(
          "INVALID",
          `${dayText(issue.issuedOn)} günü verildi; daha önce geri alınamaz.`,
          "day"
        );
      const movement = move(issue.contact, issue.variant, qty, day, 1);
      if (qty === issue.qty) {
        store.link(id, "returned_on", day);
        return id;
      }
      // Some of them: the row becomes two, what came back and what they still hold.
      takeBackRow(data, "issue", id);
      write(issue, issue.qty - qty, null, null);
      return write(issue, qty, day, movement);
    },
    takeBackReturn: (id) => {
      const issue = needIssue(id, true);
      const movement = move(
        issue.contact,
        issue.variant,
        issue.qty,
        issue.returnedOn as string,
        -1
      );
      takeBackRow(data, "issue", id);
      write(issue, issue.qty, null, movement);
    },
  };
};

export type { Equipment };
export { createEquipment };

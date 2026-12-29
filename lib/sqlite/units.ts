import { ASSET_TABLES } from "@handijitcom/domain-asset/sqlite";
import { uniqueKey } from "@handijitcom/data";
import { addDays } from "@handijitcom/date";
import type {
  AssetTypeId,
  ObjectDetail,
  ObjectId,
  Ownership,
  OwnershipRole,
} from "@handijitcom/domain-asset";
import type { AccountId, ContactId } from "@handijitcom/domain-party";
import type { RecordService } from "@handijitcom/engine-kit";
import { fieldOf, hasWord, searchOver } from "@handijitcom/engine-kit/sqlite";
import type { Clause } from "@handijitcom/engine-kit/sqlite";
import {
  HELD_KINDS,
  membershipError,
} from "@handijitcom/engine-membership-courses-and-dues";

import { LAST_PAYMENT } from "./account";
import type { Accounts } from "./account";
import { METER_TYPE } from "./meters";
import { createAccountNames, unitAccountName } from "./names";
import type { People } from "./people";
import { tableView, rangeClause } from "@handijitcom/engine-kit/sqlite";
import { refuseUsed, UNIT_TYPE } from "./hooks";
import { holderOf } from "./taken";
import type { MembershipWorld } from "./world";

/** What stands between the places of a unit's code: "A Blok / 3. Kat / 12". */
const PATH = " / ";

const FIELDS = ["land_share", "gross_m2", "people_count"] as const;

/** A person who holds a unit, or held it, with what their account of it still owes. */
type Holding = {
  readonly id: string;
  readonly role: OwnershipRole;
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
  readonly account: string;
  readonly from: string;
  readonly to: string | null;
  readonly isNow: boolean;
  readonly balance: number;
};

type Units = {
  readonly record: RecordService;
  readonly need: (unitId: string) => ObjectDetail;
  readonly history: (unitId: string) => readonly Holding[];
  /** Puts a person in a role of the unit from a day on; null: the tenant leaves. */
  readonly setHolder: (change: {
    readonly unit: string;
    readonly role: OwnershipRole;
    readonly contact: string | null;
    readonly on: string;
  }) => void;
  readonly move: (change: {
    readonly contact: string;
    readonly from: string;
    readonly to: string;
    readonly on: string;
  }) => void;
};

/** The one who holds a role of a unit (`t`) today, as SQL. */
const holder = (role: OwnershipRole, column: string, today: string): string =>
  `(SELECT ${column} FROM asset_ownership w JOIN party_account a ON a.id = w.party_id
      JOIN party_contact c ON c.id = a.contact_id
    WHERE w.object_id = t.id AND w.role = '${role}' AND w.deleted_at IS NULL
      AND w.from_date <= '${today}' AND (w.to_date IS NULL OR w.to_date >= '${today}')
    ORDER BY w.from_date DESC LIMIT 1)`;

/** One word of a search in the card of who holds the unit (`t`) today, their telephone too. */
const heldBySearched = (today: string): string =>
  `t.id IN (SELECT w.object_id FROM asset_ownership w JOIN party_account a ON a.id = w.party_id
      JOIN party_contact c ON c.id = a.contact_id
    WHERE w.deleted_at IS NULL AND w.from_date <= '${today}' AND (w.to_date IS NULL OR w.to_date >= '${today}')
      AND ${hasWord("c.search")})`;

/** What every account the unit ever had still owes. */
const OWED = `COALESCE((SELECT SUM(b.debit - b.credit) FROM party_balance b WHERE b.account_id IN (
  SELECT w.party_id FROM asset_ownership w WHERE w.object_id = t.id AND w.deleted_at IS NULL)), 0)`;

/** What the unit is asked for every month today: its running dues after their discount. */
const duesSql = (today: string): string =>
  `(SELECT SUM(e.net_amount) FROM membership_enrollment e WHERE e.unit_object_id = t.id
      AND e.status IN ('active', 'frozen') AND e.deleted_at IS NULL AND (e.ends_on IS NULL OR e.ends_on >= '${today}'))`;
/** The day something was last paid on any account the unit had. */
const LAST_PAID = `(SELECT MAX(last) FROM (SELECT ${LAST_PAYMENT} AS last FROM party_account a WHERE a.id IN (
  SELECT w.party_id FROM asset_ownership w WHERE w.object_id = t.id AND w.deleted_at IS NULL)))`;

/** An owned flat nobody lives in: it has no tenant and its people count is written as none. */
const NOBODY = `json_extract(t.custom_json, '$.people_count') = 0`;

/** The kinds of place somebody holds, as SQL. */
const HELD = HELD_KINDS.map((kind) => `'${kind}'`).join(", ");
/** Every flat that is held, block by block. */
const EVERY_UNIT = `SELECT o.id, o.code FROM asset_object o JOIN asset_type y ON y.id = o.type_id
    LEFT JOIN asset_object b ON b.id = o.parent_id
  WHERE y.code IN (${HELD}) AND o.deleted_at IS NULL
  ORDER BY b.code_key, length(o.code), o.code_key`;

const holding = (today: string): string =>
  `CASE WHEN y.code NOT IN (${HELD}) THEN NULL
    WHEN ${holder("tenant", "1", today)} IS NOT NULL THEN 'rented'
    WHEN ${holder("owner", "1", today)} IS NULL
      OR ${NOBODY} THEN 'empty'
    ELSE 'owned' END`;

const createUnits = (
  world: MembershipWorld,
  { accounts, people }: { readonly accounts: Accounts; readonly people: People }
): Units => {
  const { clock, data, hooks, program, services } = world;
  const { assets, party } = services;
  const names = createAccountNames(data, party.accounts);

  const need: Units["need"] = (unitId) => {
    const unit = assets.objects.get(unitId as ObjectId);
    if (unit === null)
      throw membershipError(
        "NOT_FOUND",
        `${program.term("unit")} bulunamadı; silinmiş olabilir.`
      );
    return unit;
  };
  const contactOf = (accountId: string): string =>
    (party.accounts.get(accountId as AccountId) as { contactId: string })
      .contactId;

  const { list: listed, get } = tableView(data, {
    table: ASSET_TABLES.object,
    // A meter is a thing of its flat, no place.
    where: `y.code <> '${METER_TYPE}'`,
    joins: `JOIN asset_type y ON y.id = t.type_id
      LEFT JOIN asset_object p ON p.id = t.parent_id`,
    select: () => {
      const today = clock.today();
      // Its tenant, else the owner of a flat that is not empty.
      const living = (column: string): string =>
        `CASE WHEN ${holder("tenant", "1", today)} IS NOT NULL THEN ${holder("tenant", column, today)}
          WHEN ${NOBODY} THEN NULL ELSE ${holder("owner", column, today)} END`;
      return `t.name AS name, y.code AS kind, t.parent_id AS parent, t.capacity AS capacity,
        ${FIELDS.map((field) => `json_extract(t.custom_json, '$.${field}') AS ${field}`).join(", ")},
        NULLIF(t.note, '') AS note, t.code AS path,
        ${holder("owner", "c.name", today)} AS owner,
        ${living("c.name")} AS occupant,
        ${living("c.id")} AS occupant_contact, ${living("NULLIF(c.phone, '')")} AS phone,
        ${duesSql(today)} AS dues, ${LAST_PAID} AS last_payment,
        ${OWED} AS owed, ${holding(today)} AS holding`;
    },
    name: "p.code_key, length(t.code), t.code_key",
    filters: {
      said: (value) =>
        searchOver(
          [hasWord("t.search"), heldBySearched(clock.today())],
          (value as readonly [string])[0]
        ),
      kind: "y.code",
      parent: "t.parent_id",
      holding: (value) => {
        const wanted = (value as readonly string[]).map((each) => `'${each}'`);
        return wanted.length === 0
          ? { sql: "", params: [] }
          : {
              sql: `${holding(clock.today())} IN (${wanted.join(", ")})`,
              params: [],
            };
      },
      owed: (value): Clause => rangeClause(OWED, value),
    },
  });

  /** A flat is asked for by who owns or lives in it as often as by its number. */
  const list: RecordService["list"] = ({ search, filters, ...query }) =>
    listed({ ...query, search: "", filters: { ...filters, said: [search] } });

  /** The codes of what stands in a place follow its name. */
  const renameChildren = (parent: ObjectDetail): void => {
    for (const child of assets.objects.list({
      parentId: parent.id,
      limit: 1000,
    }).rows) {
      assets.objects.save({
        ...child,
        code: `${parent.code}${PATH}${child.name}`,
      });
      const moved = need(child.id);
      names.followUnit(child.id, child.code, moved.code);
      renameChildren(moved);
    }
  };

  const record: RecordService = {
    list,
    get,
    save: ({ id, version, values }, previous) => {
      const value = fieldOf(values, previous);
      const name = value("name") as string;
      const parentId = value("parent") as ObjectId | null;
      const kind = value("kind") as string;
      if (previous !== null && previous["kind"] !== kind)
        throw membershipError(
          "INVALID",
          "Tür sonradan değişmez; yeni bir kayıt ekleyin.",
          "kind"
        );
      if (id !== null && parentId === id)
        throw membershipError(
          "INVALID",
          `Bir ${program.lower("unit")} kendi içinde olamaz.`,
          "parent"
        );
      const { id: typeId } = assets.objectTypes.getByCode(kind) as {
        id: AssetTypeId;
      };
      const code =
        parentId === null ? name : `${need(parentId).code}${PATH}${name}`;
      if (
        holderOf(
          data,
          "asset_object",
          { type_id: typeId, code_key: uniqueKey(code) },
          id
        ) !== null
      )
        throw membershipError("INVALID", `“${code}” zaten var.`, "name");
      const saved = assets.objects.save({
        id: id as ObjectId | null,
        ...(version === null ? {} : { version }),
        typeId,
        parentId,
        name,
        code,
        capacity: value("capacity") as number | null,
        note: (value("note") as string | null) ?? "",
        custom: Object.fromEntries(
          FIELDS.map((field) => [field, value(field) as number | null])
        ),
      });
      if (previous !== null) {
        const unit = need(saved);
        names.followUnit(saved, previous["path"] as string, unit.code);
        renameChildren(unit);
      }
      return saved;
    },
    remove: ({ id, version }) => {
      refuseUsed(hooks, UNIT_TYPE, id);
      if (assets.ownership.history(id as ObjectId).length > 0)
        throw membershipError(
          "CONFLICT",
          `Malik ya da kiracı kaydı olan ${program.lower("unit")} silinmez.`
        );
      assets.objects.remove(id as ObjectId, version);
    },
  };

  /** The person's account of the unit: the one they had of it, else a new one from zero. */
  const accountOf = (unit: ObjectDetail, contact: string): string => {
    const known = assets.ownership
      .history(unit.id)
      .map(({ party: { id } }) => id)
      .find((accountId) => contactOf(accountId) === contact);
    return (
      known ??
      party.accounts.save({
        contactId: contact as ContactId,
        name: unitAccountName(unit.code, people.need(contact).name),
        kind: "unit",
      }).id
    );
  };
  const openRow = (unitId: ObjectId, role: OwnershipRole): Ownership | null =>
    assets.ownership
      .history(unitId, { role })
      .find(({ toDate }) => toDate === null) ?? null;
  /** Ends a row the day before; one that began that day never was. */
  const end = (row: Ownership, on: string): void => {
    if (on < row.fromDate)
      throw membershipError(
        "INVALID",
        "Değişiklik günü, oturmaya başladığı günden önce olamaz.",
        "on"
      );
    if (on === row.fromDate) {
      // Never there; but what was asked of them would be lost to the flat.
      if (accounts.state(row.party.id).balance !== 0)
        throw membershipError(
          "CONFLICT",
          "Bu kişi o gün başladı ve borcu ya da alacağı duruyor. Yanlış yazıldıysa önce borcunu geri alın; çıktıysa sonraki günü yazın.",
          "on"
        );
      assets.ownership.remove(row.id, row.version);
    } else assets.ownership.close(row.id, row.version, addDays(on, -1));
  };

  const setHolder: Units["setHolder"] = ({
    unit: unitId,
    role,
    contact,
    on,
  }) => {
    const unit = need(unitId);
    if (!HELD_KINDS.includes(unit.typeCode))
      throw membershipError("INVALID", "Malik ve kiracı yalnız dairede olur.");
    const before = openRow(unit.id, role);
    if (contact === null && before === null)
      throw membershipError("WRONG_STATUS", "Bu dairede kiracı yok.");
    if (before !== null && contactOf(before.party.id) === contact)
      throw membershipError("CONFLICT", "Bu kişi zaten kayıtlı.", "contact");
    if (before !== null) end(before, on);
    let account: string | null = null;
    if (contact !== null) {
      account = accountOf(unit, contact);
      assets.ownership.save({
        id: null,
        objectId: unit.id,
        role,
        party: { id: account },
        partyName: people.need(contact).name,
        fromDate: on,
      });
      people.wear(contact, role);
    }
    hooks.events.emit({
      type: "membership.unit.owner_changed",
      unitId,
      role,
      from: before?.party.id ?? null,
      to: account,
      on,
    });
  };

  return {
    record,
    need,
    history: (unitId) => {
      const today = clock.today();
      return assets.ownership.history(need(unitId).id).map((row) => {
        const contact = people.need(contactOf(row.party.id));
        return {
          id: row.id,
          role: row.role,
          contact: contact.id,
          name: contact.name,
          phone: contact.phoneE164 || null,
          account: row.party.id,
          from: row.fromDate,
          to: row.toDate,
          isNow:
            row.fromDate <= today &&
            (row.toDate === null || row.toDate >= today),
          balance: accounts.state(row.party.id).balance,
        };
      });
    },
    setHolder,
    move: ({ contact, from, to, on }) => {
      if (from === to)
        throw membershipError("INVALID", "Başka bir daire seçin.", "to");
      const row = assets.ownership
        .history(need(from).id)
        .find(
          (each) => each.toDate === null && contactOf(each.party.id) === contact
        );
      if (row === undefined)
        throw membershipError(
          "WRONG_STATUS",
          "Bu kişi o dairede kayıtlı değil."
        );
      end(row, on);
      setHolder({ unit: to, role: row.role, contact, on });
      hooks.events.emit({
        type: "membership.unit.moved",
        contactId: contact,
        from,
        to,
        on,
      });
    },
  };
};

export type { Holding, Units };
export { EVERY_UNIT, HELD, createUnits, holder };

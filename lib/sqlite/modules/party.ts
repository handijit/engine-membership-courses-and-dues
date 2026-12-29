import { addDays } from "@handijitcom/date";
import type {
  Account,
  AccountId,
  ContactId,
  LinkId,
} from "@handijitcom/domain-party";
import { contactRecordService } from "@handijitcom/domain-party/sqlite";
import { createStore } from "@handijitcom/data/sqlite";
import type {
  FilterValue,
  RecordService,
  RecordServiceSave,
} from "@handijitcom/engine-kit";
import {
  inClause,
  operation,
  operationTable,
} from "@handijitcom/engine-kit/sqlite";
import type { Clause, OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  ACCOUNT,
  BOND_KINDS,
  CONTACT,
  membershipError,
} from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import { DUE_BY, DUE_DAYS, LAST_PAYMENT } from "../account";
import { RUN_TYPE } from "../allocation";
import type { Accounts } from "../account";
import { missingClause, PARTICIPANT_ROLES } from "../documents";
import { day, id } from "../input";
import type { People } from "../people";
import { MEMBERSHIP_TABLE } from "../schema";
import { nameOf } from "../rows";
import { openForSql, shareSql, WHOSE } from "../whose";
import type { MembershipWorld } from "../world";

/** A yes or no filter over a condition. */
const when = (condition: string, value: FilterValue): Clause => ({
  sql: value === true ? condition : `NOT (${condition})`,
  params: [],
});

/** The people an account's debt is written for, besides its own contact (today's members). */
const memberSql = (today: string): string =>
  `m.deleted_at IS NULL AND (m.starts_on IS NULL OR m.starts_on <= '${today}')
   AND (m.ends_on IS NULL OR m.ends_on >= '${today}')`;

/** What a person owes: their own accounts, and of a family's what is written for them alone. */
const owedSql = (today: string): string =>
  `COALESCE((SELECT SUM(b.debit - b.credit) FROM party_balance b JOIN party_account pa ON pa.id = b.account_id
     WHERE pa.contact_id = c.id AND pa.deleted_at IS NULL), 0)
   + ${openForSql(
     `SELECT m.account_id FROM party_account_member m JOIN party_account pa ON pa.id = m.account_id
       AND pa.deleted_at IS NULL AND pa.contact_id <> m.contact_id WHERE m.contact_id = c.id AND ${memberSql(today)}`,
     "c.id"
   )}`;

/** Whether one of those accounts owes, for the rows of a page. */
const owesSql = (today: string): string => `${owedSql(today)} > 0`;

/**
 * The same for the filter, which asks it of everybody: read from the accounts that owe, not person
 * by person. Beside a page's rows it read every account of the business.
 */
const debtorSql = (today: string): string =>
  `c.id IN (SELECT pa.contact_id FROM party_balance b JOIN party_account pa ON pa.id = b.account_id
      AND pa.deleted_at IS NULL WHERE b.debit > b.credit
    UNION SELECT m.contact_id FROM party_account_member m JOIN party_open_item i ON i.account_id = m.account_id AND i.side = 'debit'
      JOIN billingschedule_accrual r ON r.party_movement_id = i.movement_id
      WHERE ${memberSql(today)} AND ${WHOSE} = m.contact_id)`;

/** A value of a person's group (`g`) today (`c`: the contact), the one joined last. */
const groupSql = (today: string, value = "g.id"): string =>
  `(SELECT ${value} FROM membership_group_member m JOIN membership_group g ON g.id = m.group_id
      AND g.deleted_at IS NULL
    WHERE m.contact_id = c.id AND m.deleted_at IS NULL AND m.makeup = 0
      AND m.starts_on <= '${today}' AND (m.ends_on IS NULL OR m.ends_on >= '${today}')
    ORDER BY m.starts_on DESC, m.id DESC LIMIT 1)`;

/** That group and its branch with their names, looked up once for a row. */
const groupRowSql = (today: string): string =>
  groupSql(
    today,
    `json_object('group', g.id, 'group_name', g.name, 'skill', g.scope_value, 'skill_name', ${nameOf("employee_skill", "g.scope_value")})`
  );
/** Someone in no group. */
const NO_GROUP =
  '{"group":null,"group_name":null,"skill":null,"skill_name":null}';

/** Whether a person is today in a group of one of these branches, the last group they joined or not. */
const branchClause = (today: string, value: unknown): Clause => {
  const { params, sql } = inClause("g.scope_value", value);
  return {
    sql:
      sql === ""
        ? ""
        : `EXISTS (SELECT 1 FROM membership_group_member m JOIN membership_group g ON g.id = m.group_id
             AND g.deleted_at IS NULL
           WHERE m.contact_id = c.id AND m.deleted_at IS NULL AND m.makeup = 0
             AND m.starts_on <= '${today}' AND (m.ends_on IS NULL OR m.ends_on >= '${today}') AND ${sql})`,
    params,
  };
};

/** The places a person owns or lives in today. */
const unitsSql = (today: string): string =>
  `(SELECT group_concat(code, ', ') FROM (SELECT DISTINCT o.code AS code FROM party_account pa
      JOIN asset_ownership w ON w.party_id = pa.id AND w.deleted_at IS NULL
        AND w.from_date <= '${today}' AND (w.to_date IS NULL OR w.to_date >= '${today}')
      JOIN asset_object o ON o.id = w.object_id AND o.deleted_at IS NULL
    WHERE pa.contact_id = c.id AND pa.deleted_at IS NULL ORDER BY o.code_key))`;

/** What a person takes today, each service once. */
const servicesSql = (today: string): string =>
  `(SELECT group_concat(name, ', ') FROM (SELECT DISTINCT s.name AS name FROM membership_enrollment e
      JOIN membership_service s ON s.id = e.service_id
    WHERE e.contact_id = c.id AND e.deleted_at IS NULL AND e.status <> 'cancelled'
      AND (e.ends_on IS NULL OR e.ends_on >= '${today}') ORDER BY s.name))`;

/** The day something was last paid on a person's accounts, their family's among them. */
const lastPaidSql = (today: string): string =>
  `(SELECT MAX(last) FROM (SELECT ${LAST_PAYMENT} AS last FROM party_account a WHERE a.deleted_at IS NULL AND a.id IN (
      SELECT o.id FROM party_account o WHERE o.contact_id = c.id AND o.deleted_at IS NULL
      UNION SELECT m.account_id FROM party_account_member m WHERE m.contact_id = c.id AND ${memberSql(today)})))`;

/** The person's card: domain-party's contact with the engine's row beside it. */
const contactRecord = ({
  clock,
  data,
  definition,
  lists,
  program,
  services: { party },
}: MembershipWorld): RecordService => {
  const people = createStore(data, MEMBERSHIP_TABLE.person);
  const own = Object.keys(
    definition.records.find(({ id: record }) => record === CONTACT.id)
      ?.fields as object
  ).filter((field) => !Object.hasOwn(CONTACT.fields, field));
  const { roles } = definition;
  const record = contactRecordService(party, {
    context: data,
    today: clock.today,
    dueBy: DUE_BY,
    keyedBy: "contact",
    kinds: { person: { entity: "person", accountKind: "person" } },
    roles,
    extension: {
      from: `LEFT JOIN membership_person s ON s.contact_id = c.id AND s.deleted_at IS NULL`,
      version: "COALESCE(s.version, 0)",
      get select() {
        const today = clock.today();
        return `COALESCE(s.photo_consent, 0) AS photo_consent, s.fields_json AS fields_json,
          (SELECT r.value FROM json_each(c.roles) r ORDER BY CASE r.value ${roles
            .map((role, index) => `WHEN '${role}' THEN ${index}`)
            .join(" ")} ELSE ${roles.length} END LIMIT 1) AS role,
          COALESCE(${groupRowSql(today)}, '${NO_GROUP}') AS group_json,
          ${unitsSql(today)} AS units, ${servicesSql(today)} AS services, ${lastPaidSql(today)} AS last_payment,
          ${owedSql(today)} AS owed, ${owesSql(today)} AS is_debtor,
          ${missingClause(lists.items("document_kind"), today)} AS is_missing_document`;
      },
      read: ({ fields_json: stored, group_json: group, ...row }) => {
        const fields = JSON.parse((stored as string | null) ?? "{}") as Record<
          string,
          unknown
        >;
        return {
          fields_json: undefined,
          group_json: undefined,
          ...(JSON.parse(group as string) as object),
          photo_consent: row["photo_consent"] === 1,
          is_missing_document: row["is_missing_document"] === 1,
          ...Object.fromEntries(
            own.map((name) => [name, fields[name] ?? null])
          ),
        };
      },
      save: ({ contactId }, { values }) => {
        const [stored] = people.list({
          where: "contact_id = ?",
          params: [contactId],
        });
        const given = Object.fromEntries(
          own
            .filter((name) => Object.hasOwn(values, name))
            .map((name) => [name, values[name]])
        );
        const row = {
          ...(Object.hasOwn(values, "photo_consent")
            ? { photo_consent: values["photo_consent"] === true }
            : {}),
          fields_json: {
            ...(stored === undefined
              ? {}
              : (JSON.parse(stored["fields_json"] as string) as object)),
            ...given,
          },
        };
        if (stored === undefined)
          people.insert({ contact_id: contactId, ...row });
        else
          people.update(
            stored["id"] as string,
            stored["version"] as number,
            row
          );
      },
      filters: {
        // Those who only asked are the leads' own list's, the firms the contracts'.
        candidate: () => ({
          sql: "c.lifecycle IS NOT 'candidate' AND c.entity = 'person'",
          params: [],
        }),
        debtor: (value) => when(debtorSql(clock.today()), value),
        missing: (value) =>
          when(
            missingClause(lists.items("document_kind"), clock.today()),
            value
          ),
        group: (value) => {
          const inner = inClause(groupSql(clock.today()), value);
          return inner.sql === "" ? null : inner;
        },
        skill: (value) => {
          const inner = branchClause(clock.today(), value);
          return inner.sql === "" ? null : inner;
        },
      },
    },
  });
  return {
    ...record,
    list: (query) =>
      record.list({
        ...query,
        filters: { ...query.filters, candidate: false },
      }),
    // Who is written down with no role said is what the program is about; a parent in a file of
    // both is a parent only.
    save: (input, previous) => {
      const born = input.values["birth_date"];
      if (typeof born === "string" && born > clock.today())
        throw membershipError(
          "INVALID",
          "Doğum tarihi bugünden sonra olamaz.",
          "birth_date"
        );
      const main = `role_${program.mainRole()}`;
      const isUnsaid =
        previous === null &&
        input.values[main] == null &&
        !roles.some((role) => input.values[`role_${role}`] === true);
      return record.save(
        isUnsaid
          ? { ...input, values: { ...input.values, [main]: true } }
          : input,
        previous
      );
    },
  };
};

/** Whether a person (`p`) carries one of the marks. */
const wears = (roles: readonly string[]): string =>
  `EXISTS (SELECT 1 FROM json_each(p.roles) r
    WHERE r.value IN (${roles.map((role) => `'${role}'`).join(", ")}))`;

/**
 * Those an account pays for (`p`: a contact): its own contact who takes part, and its members but
 * for the other parent. A child whose card has no mark yet is one of them.
 */
const learnersSql = (today: string): string =>
  `FROM party_contact p WHERE (p.id = c.id AND ${wears(PARTICIPANT_ROLES)})
    OR (p.id IN (SELECT m.contact_id FROM party_account_member m WHERE m.account_id = a.id AND ${memberSql(today)})
      AND (${wears(PARTICIPANT_ROLES)} OR NOT ${wears(["guardian"])}))`;

/**
 * Whether an account (`a` of `c`) stands in the lists: a person's own with nothing open does not
 * where a family's account asks for them, who is one line there.
 */
const listedSql = (today: string): string =>
  `NOT (a.kind = 'person' AND NOT EXISTS (SELECT 1 FROM party_open_item i WHERE i.account_id = a.id)
    AND (EXISTS (SELECT 1 FROM party_account f WHERE f.contact_id = c.id AND f.kind = 'family' AND f.deleted_at IS NULL)
      OR EXISTS (SELECT 1 FROM party_account_member m JOIN party_account f ON f.id = m.account_id AND f.kind = 'family' AND f.deleted_at IS NULL
        WHERE m.contact_id = c.id AND ${memberSql(today)})))`;

/** An account's card: a person's own, a family's, a flat's. */
const accountRecord = ({
  clock,
  data,
  services: { party },
}: MembershipWorld): RecordService => {
  const card = contactRecordService(party, {
    context: data,
    today: clock.today,
    dueBy: DUE_BY,
    keyedBy: "account",
    accounts: "all",
    kinds: {
      family: { accountKind: "family" },
      unit: { accountKind: "unit" },
      company: { entity: "company", accountKind: "company" },
      person: { entity: "person", accountKind: "person" },
    },
    extension: {
      from: "",
      filters: {
        listed: () => ({ sql: listedSql(clock.today()), params: [] }),
        due: (value) =>
          value === true
            ? {
                sql: `a.id IN (SELECT i.account_id FROM party_open_item i WHERE i.due_date <= ?)`,
                params: [addDays(clock.today(), DUE_DAYS)],
              }
            : null,
      },
      // A family is asked for by the child's name as often as by the payer's.
      get search() {
        return `COALESCE((SELECT group_concat(p.search, ' ') ${learnersSql(clock.today())}), '')`;
      },
      get select() {
        const owedBy = (clause: string): string =>
          `COALESCE((SELECT SUM(i.open_amount) FROM party_open_item i WHERE i.account_id = a.id AND i.side = 'debit' AND i.due_date ${clause}), 0)`;
        return `c.id AS contact, c.name AS contact_name,
          ${owedBy(`<= '${addDays(clock.today(), DUE_DAYS)}'`)} AS due_amount, ${owedBy(`< '${clock.today()}'`)} AS late_amount, ${LAST_PAYMENT} AS last_payment,
          (SELECT group_concat(name, ', ') FROM (SELECT p.name AS name ${learnersSql(clock.today())} ORDER BY p.name_sort)) AS learners,
          (SELECT json_group_array(json_object('name', name, 'amount', amount)) FROM (SELECT p.name AS name,
            ${shareSql("p.id")} AS amount ${learnersSql(clock.today())} ORDER BY p.name_sort)) AS shares,
          EXISTS (SELECT 1 FROM party_open_item i WHERE i.account_id = a.id AND i.due_date <= '${addDays(clock.today(), DUE_DAYS)}') AS is_due,
          (SELECT group_concat(name, ', ') FROM (SELECT DISTINCT s.name AS name FROM membership_enrollment e
            JOIN membership_service s ON s.id = e.service_id WHERE e.account_id = a.id AND e.deleted_at IS NULL
              AND e.status <> 'cancelled' AND (e.ends_on IS NULL OR e.ends_on >= '${clock.today()}') ORDER BY s.name)) AS services,
          (SELECT json_group_array(json_object('id', p.id, 'name', p.name)) FROM party_account_member m
            JOIN party_contact p ON p.id = m.contact_id
            WHERE m.account_id = a.id AND ${memberSql(clock.today())}) AS people`;
      },
      read: (row) => {
        const members = JSON.parse(row["people"] as string) as {
          id: string;
          name: string;
        }[];
        return {
          is_due: row["is_due"] === 1,
          shares: JSON.parse(row["shares"] as string) as unknown,
          people: members,
          members: members.map(({ id: each }) => each),
        };
      },
      save: ({ accountId }, { values }) => {
        if (!Object.hasOwn(values, "members")) return;
        const account = accountId as AccountId;
        const wanted = new Set(values["members"] as readonly string[]);
        // Who pays is in the account already.
        wanted.delete((party.accounts.get(account) as Account).contactId);
        for (const member of party.members.list(account))
          if (!wanted.delete(member.contactId))
            party.members.remove(member.id, member.version);
        for (const contact of wanted)
          party.members.save({
            accountId: account,
            contactId: contact as ContactId,
            role: "family",
          });
      },
    },
  });
  /** A person's own account opens with the person; another is a family's or a flat's. */
  const check = (save: RecordServiceSave): void => {
    if (save.id === null && save.values["kind"] === "person")
      throw membershipError(
        "INVALID",
        "Kişi eklenince borçları kendi sayfasında tutulur; ayrıca açılmaz.",
        "kind"
      );
  };
  return {
    ...card,
    list: (query) =>
      card.list({ ...query, filters: { ...query.filters, listed: true } }),
    save: (save, previous) => {
      check(save);
      return card.save(save, previous);
    },
  };
};

/** A debt nothing was paid of and that is no part of a plan, a sharing or a late charge: its amount can be put right. */
const OPEN_WHOLE = `SELECT 1 FROM billingschedule_accrual r WHERE r.party_movement_id = ? AND r.amount = ?
  AND r.plan_id IS NULL AND COALESCE(r.accrual_key, '') NOT LIKE 'refund:%' AND r.source_type IS NOT '${RUN_TYPE}'
  AND NOT EXISTS (SELECT 1 FROM billingschedule_charge h WHERE h.accrual_id = r.id AND h.kind = 'late')`;

/** `party`: the people with their bonds, the accounts, one card made of two. */
const partyModule = (
  world: MembershipWorld,
  { accounts, people }: { readonly accounts: Accounts; readonly people: People }
): OperationTable => {
  const { bridge, clock, data, operations, services } = world;
  const { party } = services;
  const contactOps = bridge(CONTACT.id, contactRecord(world));
  const accountOps = bridge(ACCOUNT.id, accountRecord(world));
  const needAccount = (accountId: string): AccountId => {
    if (party.accounts.get(accountId as AccountId) === null)
      throw membershipError(
        "NOT_FOUND",
        "Kayıt bulunamadı; silinmiş olabilir."
      );
    return accountId as AccountId;
  };
  /** The other accounts that owe for the person whose own account this is; a shared one has none. */
  const owedElsewhere = (
    accountId: AccountId
  ): readonly { readonly id: string; readonly name: string }[] => {
    const own = party.accounts.get(accountId) as NonNullable<
      ReturnType<typeof party.accounts.get>
    >;
    if (own.kind !== "person") return [];
    const others = new Map(
      [
        ...party.accounts.forContact(own.contactId),
        ...party.members
          .ofContact(own.contactId)
          .map((member) => party.accounts.get(member.accountId)),
      ].flatMap((other) =>
        other === null || other.id === accountId
          ? []
          : [[other.id as string, other.name] as const]
      )
    );
    return [...others]
      .filter(([other]) => accounts.state(other).balance > 0)
      .map(([other, name]) => ({ id: other, name }));
  };
  /** The row a ledger movement was written by, or null. */
  const idBy = (sql: string, movement: string): string | null =>
    (data.db.prepare(sql).get(movement) as { id: string } | undefined)?.id ??
    null;
  const card = (contactId: string) =>
    world.record(CONTACT.id).get(contactId) as Readonly<
      Record<string, unknown>
    >;

  return {
    ...contactOps,
    ...accountOps,
    ...operationTable(operations, "party", {
      "party.bonds": operation({
        input: z.object({ contact: id }),
        run: ({ contact }) => people.bonds(contact),
      }),
      "party.link": operation({
        input: z.object({
          /** The student, the child. */
          contact: id,
          /** Their guardian, brother or sister, who may take them home. */
          related: id,
          kind: z.enum(BOND_KINDS.map(({ value }) => value)),
          isPrimary: z.boolean().default(false),
        }),
        undo: "Bağlantı eklendi",
        run: ({ contact, related, kind, isPrimary }) => {
          people.need(contact);
          people.need(related);
          const isKnown = people
            .bonds(contact)
            .some(
              (bond) =>
                bond.kind === kind &&
                bond.contact === related &&
                (bond.isTheirs || kind === "sibling")
            );
          if (isKnown)
            throw membershipError(
              "CONFLICT",
              "Bu bağlantı zaten var.",
              "related"
            );
          if (isPrimary)
            for (const bond of people.bonds(contact))
              if (bond.kind === kind && bond.isTheirs && bond.isPrimary)
                party.links.save({
                  ...(party.links.get(bond.id as LinkId) as NonNullable<
                    ReturnType<typeof party.links.get>
                  >),
                  isPrimary: false,
                });
          const link = party.links.save({
            contactId: contact as ContactId,
            relatedId: related as ContactId,
            kind,
            isPrimary,
            notify: kind === "guardian",
          });
          if (
            kind === "guardian" &&
            world.definition.roles.includes("guardian")
          )
            people.wear(related, "guardian");
          return { id: link.id, version: link.version };
        },
      }),
      "party.unlink": operation({
        input: z.object({ id, version: z.number().int() }),
        undo: "Bağlantı kaldırıldı",
        run: ({ id: link, version }) => {
          party.links.remove(link as LinkId, version);
        },
      }),
      "party.duplicates.find": operation({
        input: z.object({
          name: z.string().optional(),
          phone: z.string().optional(),
          email: z.string().optional(),
          taxNumber: z.string().optional(),
          exclude: id.optional(),
        }),
        run: ({ name, phone, email, taxNumber, exclude }) =>
          party.contacts
            .suggestDuplicates({
              order: "priority",
              ...(name === undefined ? {} : { name }),
              ...(phone === undefined ? {} : { phone }),
              ...(email === undefined ? {} : { email }),
              ...(taxNumber === undefined ? {} : { taxNumber }),
              ...(exclude === undefined
                ? {}
                : { excludeId: exclude as ContactId }),
            })
            .map(({ contact, reasons }) => {
              const row = card(contact.id);
              return {
                id: contact.id,
                version: contact.version,
                name: row["name"],
                phone: row["phone"],
                role: row["role"],
                birth_date: row["birth_date"],
                owed: row["owed"],
                reasons,
              };
            }),
      }),
      "party.duplicates.merge": operation({
        input: z.object({ keep: id, merge: id, version: z.number().int() }),
        write: true,
        run: ({ keep, merge, version }) => {
          if (keep === merge)
            throw membershipError("INVALID", "İki ayrı kayıt seçin.", "merge");
          people.need(keep);
          people.need(merge);
          party.contacts.merge({
            keepId: keep as ContactId,
            mergeId: merge as ContactId,
            mergeVersion: version,
          });
          return card(keep);
        },
      }),
      /** The last card made one with this one, which can still come back. */
      "party.duplicates.merged": operation({
        input: z.object({ contact: id }),
        run: ({ contact }) => party.contacts.lastMerged(contact as ContactId),
      }),
      "party.duplicates.unmerge": operation({
        input: z.object({ merge: id }),
        write: true,
        run: ({ merge }) => {
          party.contacts.unmerge({ mergeId: merge as ContactId });
          return card(merge);
        },
      }),
      "party.openingDebt": operation({
        input: z.object({
          account: id,
          amount: z.number().int().min(0).max(100_000_000_000),
          on: day,
        }),
        write: true,
        run: ({ account, amount, on }) => {
          if (on > clock.today())
            throw membershipError(
              "INVALID",
              "Önceki borcun günü bugünden sonra olamaz.",
              "on"
            );
          party.ledger.setOpeningBalance({
            accountId: needAccount(account),
            date: on,
            amount: amount as never,
            description: "Devir",
            reversedOn: clock.today(),
          });
          accounts.settle(account);
          return accounts.state(account);
        },
      }),
      "party.accounts": operation({
        input: z.object({ contact: id }),
        run: ({ contact }) => {
          const owner = people.need(contact);
          const moved = data.db.prepare(
            "SELECT 1 FROM party_movement WHERE account_id = ? AND deleted_at IS NULL LIMIT 1"
          );
          return [
            ...party.accounts.forContact(owner.id),
            ...party.members
              .ofContact(owner.id)
              .map(({ accountId }) => party.accounts.get(accountId))
              .filter((account) => account !== null),
          ].map((account) => ({
            id: account.id,
            kind: account.kind,
            name: account.name,
            payer: people.need(account.contactId).name,
            isTheirs: account.contactId === owner.id,
            hasMoved: moved.get(account.id) !== undefined,
            ...accounts.state(account.id),
            /** A child's part of the family's; the whole for whose account it is. */
            own:
              account.contactId === owner.id
                ? null
                : accounts.stateFor(account.id, owner.id),
          }));
        },
      }),
      "party.account.state": operation({
        input: z.object({
          account: id,
          /** Whom money is taken for: what is offered is theirs. */
          contact: id.nullable().default(null),
        }),
        run: ({ account, contact }) => ({
          ...accounts.state(needAccount(account)),
          shares: accounts.shares(account),
          ...(contact === null
            ? {}
            : {
                offered: accounts.stateFor(account, contact).offered,
              }),
          // A course under the MEB rules is paid through a bank (YASAL, md. 55/3).
          isBankOnly:
            data.db
              .prepare(
                `SELECT 1 FROM membership_enrollment e JOIN membership_usage_rule r ON r.service_id = e.service_id
                 WHERE e.account_id = ? AND e.status = 'active' AND e.deleted_at IS NULL
                   AND r.kind = 'refund' AND r.refund_regime = 'meb' AND r.deleted_at IS NULL LIMIT 1`
              )
              .get(account) !== undefined,
          // A child's fees are on the family's account: money put on their own would close none of them.
          owedOn: owedElsewhere(needAccount(account)),
          debts: accounts.openDebts(account).map((debt) => ({
            ...debt,
            accrual: idBy(
              "SELECT id FROM billingschedule_accrual WHERE party_movement_id = ?",
              debt.movement
            ),
            isOpenWhole:
              data.db.prepare(OPEN_WHOLE).get(debt.movement, debt.open) !==
              undefined,
          })),
        }),
      }),
      "party.account.statement": operation({
        input: z.object({
          account: id,
          from: day.optional(),
          to: day.optional(),
        }),
        run: ({ account, from, to }) => {
          const statement = accounts.statement(needAccount(account), {
            ...(from === undefined ? {} : { from }),
            ...(to === undefined ? {} : { to }),
          });
          const payments = new Map(
            (
              data.db
                .prepare(
                  "SELECT party_movement_id AS movement, id FROM treasury_movement WHERE party_account_id = ? AND kind = 'collection'"
                )
                .all(account) as { movement: string; id: string }[]
            ).map(({ movement, id: payment }) => [movement, payment])
          );
          return {
            ...statement,
            rows: statement.rows.map((row) => ({
              ...row,
              payment: payments.get(row.id) ?? null,
            })),
          };
        },
      }),
      "party.account.debtors": operation({
        input: z.object({
          overdue: z.boolean().default(false),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(100),
        }),
        run: ({ overdue, offset, limit }) => {
          const page = party.ledger.debtors({
            today: clock.today(),
            overdueOnly: overdue,
            dueBy: DUE_BY,
            offset,
            limit,
          });
          return {
            total: page.total,
            rows: page.rows.map((row) => ({
              ...row,
              phone: people.need(row.contactId).phoneE164 || null,
            })),
          };
        },
      }),
    }),
  };
};

export { partyModule };

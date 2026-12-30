import type { TemplateDefinition } from "@handijitcom/doc-template";
import type {
  Accrual,
  RevenueItemId,
} from "@handijitcom/domain-billing-schedule";
import { CONTRACT_TABLES } from "@handijitcom/domain-contract/sqlite";
import type { AccountId, ContactId } from "@handijitcom/domain-party";
import { contactRecordService } from "@handijitcom/domain-party/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import { fieldOf, inClause, tableView } from "@handijitcom/engine-kit/sqlite";
import { addDays, addMonths } from "@handijitcom/date";
import { uniqueKey } from "@handijitcom/data";
import { spreadEvenly } from "@handijitcom/domain-budget";
import {
  membershipError,
  OUTPUT_NAMES,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { ContractState } from "@handijitcom/engine-membership-courses-and-dues";

import type { Accounts } from "./account";
import { duesRule } from "./allocation";
import { lira } from "./allocation-outputs";
import { dayText } from "./board";
import { CONTACT_TYPE } from "./services";
import { dueDaysOf, leftOfSql, paidOfSql } from "./whose";
import { fileName } from "./file-name";
import type { MembershipWorld } from "./world";

const CONTRACT_TYPE = "contract.contract";
/** The debts (`r`) written of a contract (`t`), as SQL. */
const OF_CONTRACT = `r.source_type = '${CONTRACT_TYPE}' AND r.source_id = t.id`;
/** The item a partner's debt is entered as, made when the first is written. */
const PARTNER_ITEM = "sponsorship";

type Term = {
  readonly startsOn: string;
  readonly endsOn: string;
  readonly amount: number | null;
};
type PartnerCharge = {
  readonly id: string;
  readonly dueOn: string;
  readonly amount: number;
  readonly open: number;
  readonly description: string;
};
type ContractView = {
  readonly account: string;
  /** Whether the other side pays: a sponsor does, a building's firm is paid. */
  readonly isPaidToUs: boolean;
  /** What may still be written of this term's price. */
  readonly left: number;
  readonly charges: readonly PartnerCharge[];
  /** The terms before this one, the latest first. */
  readonly past: readonly Term[];
};
type ExpiringContract = {
  readonly id: string;
  readonly partner: string;
  readonly subject: string;
  readonly endsOn: string;
  readonly daysLeft: number;
};

type Partners = {
  readonly partners: RecordService;
  readonly contracts: RecordService;
  readonly view: (contract: string) => ContractView;
  readonly renew: (
    contract: string,
    term: { readonly endsOn: string; readonly amount: number | null }
  ) => void;
  readonly terminate: (
    contract: string,
    given: { readonly on: string; readonly reason: string }
  ) => void;
  /** Writes the price as a debt, in as many months as asked. */
  readonly accrue: (
    contract: string,
    given: {
      readonly amount: number;
      readonly dueOn: string;
      readonly months: number;
    }
  ) => { readonly count: number; readonly total: number };
  readonly expiring: (days?: number) => readonly ExpiringContract[];
};

/** `contracts`: what is agreed with a sponsor, or with a firm that works for the building. */
const createPartners = (
  {
    clock,
    data,
    hooks,
    outputs,
    program,
    services: { billingSchedule, contracts: agreements, party },
  }: MembershipWorld,
  accounts: Accounts
): Partners => {
  const partners = contactRecordService(party, {
    context: data,
    today: clock.today,
    keyedBy: "contact",
    kinds: { company: { entity: "company", accountKind: "company" } },
    extension: {
      from: "",
      filters: {
        company: () => ({ sql: "c.entity = 'company'", params: [] }),
      },
    },
  });
  /** A building's firms are paid by it; a club's sponsors pay the club. */
  const isPaidToUs = (): boolean => program.face().assembly === "person";

  const stateSql = (): string => {
    const today = clock.today();
    return `CASE WHEN t.status = 'terminated' THEN 'terminated' WHEN t.ends_on < '${today}' THEN 'ended'
      WHEN t.ends_on <= date('${today}', '+' || t.renewal_task_days || ' days') THEN 'ending' ELSE 'active' END`;
  };
  const view = tableView(data, {
    table: CONTRACT_TABLES.contract,
    select: () => `c.name AS partner, c.id AS firm, t.title AS subject,
      t.starts_on AS starts_on, t.ends_on AS ends_on, t.amount AS amount, t.renewal_task_days AS warn_days,
      t.scope_note AS scope, t.note AS note, t.account_id AS account, ${stateSql()} AS state,
      NULLIF(c.phone, '') AS phone, ${paidOfSql(OF_CONTRACT)} AS paid, ${leftOfSql(OF_CONTRACT)} AS owed,
      MAX(CAST(julianday(t.ends_on) - julianday('${clock.today()}') AS INTEGER), 0) AS days_left`,
    joins:
      "JOIN party_account a ON a.id = t.account_id JOIN party_contact c ON c.id = a.contact_id",
    name: "t.ends_on",
    search: "(t.search || ' ' || c.search)",
    sorts: { ends_on: "t.ends_on" },
    filters: {
      state: (value) => inClause(`(${stateSql()})`, value),
    },
  });
  const need = (id: string) => {
    const row = view.get(id);
    if (row === null)
      throw membershipError(
        "NOT_FOUND",
        "Sözleşme bulunamadı; silinmiş olabilir."
      );
    return row as typeof row & {
      readonly account: string;
      readonly partner: string;
      readonly firm: string;
      readonly subject: string;
      readonly starts_on: string;
      readonly ends_on: string;
      readonly amount: number | null;
      readonly scope: string | null;
      readonly state: ContractState;
      readonly days_left: number;
    };
  };
  const chargesOf = (id: string, term?: string): readonly Accrual[] =>
    (
      data.db
        .prepare(
          `SELECT id FROM billingschedule_accrual WHERE source_type = '${CONTRACT_TYPE}' AND source_id = ?1
             AND reversal_of IS NULL AND reversed_by IS NULL AND (?2 IS NULL OR accrual_key LIKE ?2 || '%')
           ORDER BY due_date, id`
        )
        .all(id, term ?? null) as { id: Accrual["id"] }[]
    ).map((row) => billingSchedule.getAccrual(row.id));
  const termKey = (id: string): string =>
    `contract:${id}:${agreements.contracts.get(id).termStartsOn}:`;
  const leftOf = (id: string): number =>
    chargesOf(id, termKey(id)).reduce(
      (left, { amount }) => left - amount,
      agreements.contracts.get(id).amount ?? 0
    );

  /** The firm of this name, written the first time it is agreed with. */
  const firmOf = (name: string): ContactId => {
    const known = data.db
      .prepare(
        "SELECT id, name FROM party_contact WHERE entity = 'company' AND deleted_at IS NULL"
      )
      .all() as { id: string; name: string }[];
    const firm = known.find((each) => uniqueKey(each.name) === uniqueKey(name));
    return (firm?.id ??
      partners.save(
        { id: null, version: null, values: { name } },
        null
      )) as ContactId;
  };

  const contracts: RecordService = {
    list: view.list,
    get: view.get,
    save: ({ values }, previous) => {
      const value = fieldOf(values, previous);
      const partner = (value("partner") as string).trim();
      const startsOn = value("starts_on") as string;
      const endsOn = value("ends_on") as string;
      if (endsOn < startsOn)
        throw membershipError(
          "INVALID",
          "Bitiş, başlangıçtan önce olamaz.",
          "ends_on"
        );
      const amount = value("amount") as number | null;
      if (previous !== null) {
        const { id, partner: before } = live(previous.id);
        const written = chargesOf(id, termKey(id)).reduce(
          (sum, charge) => sum + charge.amount,
          0
        );
        if (written > (amount ?? 0))
          throw membershipError(
            "CONFLICT",
            `Bu sözleşme için ${lira(written)} borç yazıldı; bedeli bundan az olamaz.`,
            "amount"
          );
        if (partner !== before)
          throw membershipError(
            "CONFLICT",
            "Firmanın adı kendi bilgilerinden düzeltilir.",
            "partner"
          );
      }
      return agreements.contracts.save({
        ...(previous === null
          ? {}
          : { id: previous.id, version: previous.version }),
        kind: isPaidToUs() ? "corporate" : "maintenance",
        accountId:
          previous === null
            ? party.accounts.ensure(firmOf(partner)).id
            : (previous["account"] as string),
        title: (value("subject") as string).trim(),
        currency: "TRY",
        amount,
        startsOn,
        endsOn,
        renewalTaskDays: value("warn_days") as number,
        scopeNote: value("scope") as string | null,
        note: value("note") as string | null,
        status: "active",
      }).id;
    },
    remove: ({ id, version }) => {
      agreements.contracts.remove(id, version);
    },
  };

  const itemOf = (): RevenueItemId =>
    billingSchedule
      .listRevenueItems({ includeInactive: true })
      .find(({ code }) => code === PARTNER_ITEM)?.id ??
    billingSchedule.saveRevenueItem({
      code: PARTNER_ITEM,
      name: `${program.term("partner")} geliri`,
      lateRuleId: duesRule(billingSchedule),
    }).id;

  const expiring: Partners["expiring"] = (days) =>
    data.db
      .prepare(
        `SELECT t.id, c.name AS partner, t.title AS subject, t.ends_on AS endsOn,
             CAST(julianday(t.ends_on) - julianday(?1) AS INTEGER) AS daysLeft
           FROM contract_contract t JOIN party_account a ON a.id = t.account_id JOIN party_contact c ON c.id = a.contact_id
           WHERE t.deleted_at IS NULL AND t.status = 'active' AND t.ends_on >= ?1
             AND t.ends_on <= date(?1, '+' || COALESCE(?2, t.renewal_task_days) || ' days')
           ORDER BY t.ends_on, c.name_sort`
      )
      .all(clock.today(), days ?? null) as ExpiringContract[];
  hooks.waiting.push(() => {
    if (!program.isModuleOn("contracts")) return [];
    return expiring().map(({ id, partner, subject, daysLeft }) => ({
      id: `contract-${id}`,
      text: `${partner}: sözleşmesi bitiyor`,
      detail: `${subject} · ${daysLeft === 0 ? "bugün" : `${String(daysLeft)} gün sonra`}`,
      contact: null,
      contract: id,
    }));
  });
  hooks.inUse.push((type, id) =>
    type === CONTACT_TYPE &&
    data.db
      .prepare(
        `SELECT 1 FROM contract_contract t JOIN party_account a ON a.id = t.account_id
         WHERE a.contact_id = ? AND a.deleted_at IS NULL AND t.deleted_at IS NULL`
      )
      .get(id) !== undefined
      ? "Sözleşmesi olan firma silinmez."
      : null
  );

  const live = (id: string) => {
    const row = need(id);
    if (row.state === "terminated")
      throw membershipError(
        "WRONG_STATUS",
        "Sonlandırılmış sözleşme değişmez."
      );
    return row;
  };
  const viewOf: Partners["view"] = (id) => {
    const { account } = need(id);
    const charges = chargesOf(id);
    const dueOf = dueDaysOf(
      data,
      charges.map(({ partyMovementId }) => partyMovementId)
    );
    return {
      account,
      isPaidToUs: isPaidToUs(),
      left: leftOf(id),
      charges: charges.map((charge) => ({
        id: charge.id,
        dueOn: dueOf.get(charge.partyMovementId) as string,
        amount: charge.amount,
        open: charge.openAmount as number,
        description: charge.description as string,
      })),
      past: agreements.revisions
        .list(id)
        .filter(({ kind }) => kind === "renewal")
        .map(({ previousStartsOn, previousEndsOn, previousAmount }) => ({
          startsOn: previousStartsOn as string,
          endsOn: previousEndsOn as string,
          amount: previousAmount,
        }))
        .sort((a, b) => b.startsOn.localeCompare(a.startsOn)),
    };
  };

  outputs.register({
    code: "partner-contract",
    fileName: (id) => {
      const { partner, starts_on: from } = need(id);
      return fileName("partner-contract", partner, from);
    },
    layouts: { A4: PAPER },
    title: (id) =>
      `${OUTPUT_NAMES["partner-contract"] as string} · ${need(id).partner}`,
    data: (id, company) => {
      const row = need(id);
      const firm = partners.get(row.firm) as Readonly<
        Record<string, string | null>
      >;
      const charges = chargesOf(id, termKey(id));
      const terms = (row.scope ?? "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      const { termStartsOn } = agreements.contracts.get(id);
      return {
        company,
        document: {
          title: (OUTPUT_NAMES["partner-contract"] as string).toLocaleUpperCase(
            "tr"
          ),
          subtitle: `Tarih: ${dayText(clock.today())}`,
        },
        facts: [
          ["Karşı taraf", row.partner],
          [
            "Vergi dairesi ve no",
            [firm["tax_office"], firm["tax_number"]]
              .filter(Boolean)
              .join(" · "),
          ],
          [
            "Adresi",
            [firm["address"], firm["district"], firm["city"]]
              .filter(Boolean)
              .join(", "),
          ],
          ["Konusu", row.subject],
          ["Süresi", `${dayText(termStartsOn)} – ${dayText(row.ends_on)}`],
          [
            "Bedeli",
            row.amount === null ? "" : `${lira(row.amount)} (KDV dahil)`,
          ],
        ]
          .filter(([, value]) => value !== "")
          .map(([label, value]) => ({ label, value })),
        scopeTitle: program.term("partnerScope"),
        terms: terms.map((term, index) => `${String(index + 1)}. ${term}`),
        plan: charges.map(({ amount, dueDate }) => ({
          dueOn: dayText(dueDate),
          amount: lira(amount),
        })),
        signs: [company.name, row.partner],
      };
    },
    frozen: () => true,
  });

  return {
    partners: {
      ...partners,
      list: (query) =>
        partners.list({
          ...query,
          filters: { ...query.filters, company: true },
        }),
    },
    contracts,
    view: viewOf,
    renew: (id, { endsOn, amount }) => {
      const { ends_on: before } = live(id);
      if (endsOn <= before)
        throw membershipError(
          "INVALID",
          `Yeni bitiş, ${dayText(before)} gününden sonra olmalı.`,
          "endsOn"
        );
      agreements.contracts.renew(id, {
        startsOn: addDays(before, 1),
        endsOn,
        amount,
      });
    },
    terminate: (id, { on, reason }) => {
      const { starts_on: from, ends_on: until, version } = live(id);
      if (on < from || on > until)
        throw membershipError(
          "INVALID",
          "Son gün sözleşmenin süresi içinde olmalı.",
          "on"
        );
      agreements.contracts.setStatus(id, {
        status: "terminated",
        on,
        reason,
        version: version as number,
      });
    },
    accrue: (id, { amount, dueOn, months }) => {
      const row = live(id);
      if (!isPaidToUs())
        throw membershipError(
          "BLOCKED",
          "Bu firmaya siz ödersiniz; ödemeyi kasadan gider olarak yazın."
        );
      const left = leftOf(id);
      if (amount > left)
        throw membershipError(
          "CONFLICT",
          left > 0
            ? `Bedelin ${lira(left)} kadarı için borç yazılabilir.`
            : row.amount === null
              ? "Önce sözleşmenin bedelini yazın."
              : "Bedelin tamamı için borç yazılmış.",
          "amount"
        );
      const { ever } = data.db
        .prepare(
          `SELECT COUNT(*) AS ever FROM billingschedule_accrual WHERE source_type = '${CONTRACT_TYPE}' AND source_id = ?`
        )
        .get(id) as { ever: number };
      const item = itemOf();
      const parts = spreadEvenly(amount, months);
      for (const [index, part] of parts.entries())
        billingSchedule.accrue({
          accountId: row.account as AccountId,
          amount: part as never,
          date: clock.today(),
          dueDate: addMonths(dueOn, index),
          key: `${termKey(id)}${String(ever + index)}`,
          sourceType: CONTRACT_TYPE,
          sourceId: id,
          revenueItemId: item,
          description: `${row.subject}${months === 1 ? "" : ` · ${String(index + 1)}/${String(months)}`}`,
        });
      accounts.settle(row.account);
      return { count: parts.length, total: amount };
    },
    expiring,
  };
};

const PAPER: TemplateDefinition = {
  key: "membership.partner-contract",
  name: OUTPUT_NAMES["partner-contract"] as string,
  kind: "contract",
  paper: "A4",
  source: `{{> letterhead}}
<table class="hd-table">
<tbody>{{#each facts as fact}}<tr><th style="width: 30%">{{fact.label}}</th><td>{{fact.value}}</td></tr>{{/each}}</tbody>
</table>
{{#if terms}}<h2>{{scopeTitle}}</h2>
{{#each terms as term}}<p>{{term}}</p>{{/each}}{{/if}}
{{#if plan}}<h2>Ödeme planı</h2>
<table class="hd-table">
<thead><tr><th>Son ödeme günü</th><th class="num">Tutar</th></tr></thead>
<tbody>{{#each plan as line}}<tr><td>{{line.dueOn}}</td><td class="num">{{line.amount}}</td></tr>{{/each}}</tbody>
</table>{{/if}}
<div class="hd-signs">
{{#each signs as sign}}<div><div class="hd-sign__title">{{sign}}</div><div class="hd-sign__caption">Ad, tarih, imza</div></div>{{/each}}
</div>
{{> footer}}`,
};

export type { ContractView, Partners };
export { createPartners };

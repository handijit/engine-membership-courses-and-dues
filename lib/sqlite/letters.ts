import {
  CONDOMINIUM_LATE_PCT2,
  lateCompensation,
  membershipError,
} from "@handijitcom/engine-membership-courses-and-dues";
import { companyLetterhead } from "@handijitcom/engine-kit/sqlite";
import type { LetterKind } from "@handijitcom/engine-membership-courses-and-dues";
import type { AccountId } from "@handijitcom/domain-party";
import { formatMoney, formatPhone } from "@handijitcom/tr";

import type { Accounts, OpenDebt } from "./account";
import type { People } from "./people";
import type { MembershipWorld } from "./world";

/** What a letter is asked with, besides its account or its person. */
type LetterAsk = {
  readonly kind: LetterKind;
  /** The person of a membership letter, the account of the others. */
  readonly record: string;
  /** The day a notice asks the debt to be paid by. */
  readonly dueBy?: string | undefined;
  /** Who signs a notice for the building. */
  readonly signer?: string | undefined;
};

/** A letter as its template prints it. */
type Letter = {
  readonly title: string;
  readonly dear: string | null;
  readonly before: readonly string[];
  readonly debts: readonly OpenDebt[] | null;
  readonly after: readonly string[];
};

type Letters = {
  /** Writes the letter from the records as they are; throws when they do not allow it. */
  readonly write: (ask: LetterAsk) => Letter;
};

const written = (day: string): string => day.split("-").reverse().join(".");
const money = (kurus: number): string => formatMoney(kurus as never);
const totalOf = (debts: readonly OpenDebt[]): number =>
  debts.reduce((sum, { open }) => sum + open, 0);

const createLetters = (
  { clock, data, services: { party } }: MembershipWorld,
  { accounts, people }: { readonly accounts: Accounts; readonly people: People }
): Letters => {
  const one = <Row>(sql: string, ...params: string[]): Row | undefined =>
    data.db.prepare(sql).get(...params) as Row | undefined;

  const holderOf = (accountId: string) => {
    const account = party.accounts.get(accountId as AccountId);
    if (account === null)
      throw membershipError(
        "NOT_FOUND",
        "Hesap bulunamadı; silinmiş olabilir."
      );
    /** The flat the account is of, the one held now first. */
    const flat = one<{ code: string; role: string }>(
      `SELECT o.code, w.role FROM asset_ownership w JOIN asset_object o ON o.id = w.object_id
       WHERE w.party_id = ? AND w.deleted_at IS NULL AND o.deleted_at IS NULL
       ORDER BY w.to_date IS NOT NULL, w.from_date DESC, w.id LIMIT 1`,
      accountId
    );
    return { name: people.need(account.contactId).name, flat };
  };
  /** What was paid of a debt and when: compensation runs on what was open that day. */
  const paidOf = (movement: string) =>
    data.db
      .prepare(
        `SELECT x.amount, c.date FROM party_allocation x JOIN party_movement c ON c.id = x.credit_id
         WHERE x.debit_id = ? AND x.deleted_at IS NULL AND x.reversal_of IS NULL AND x.reversed_by IS NULL`
      )
      .all(movement) as { amount: number; date: string }[];

  const membership = (contactId: string): Letter => {
    const { name } = people.need(contactId);
    const enrolment = one<{ service: string; since: string }>(
      `SELECT s.name AS service, e.starts_on AS since FROM membership_enrollment e
         JOIN membership_service s ON s.id = e.service_id
       WHERE e.contact_id = ? AND e.status = 'active' AND e.deleted_at IS NULL
       ORDER BY e.starts_on, e.id LIMIT 1`,
      contactId
    );
    if (enrolment === undefined)
      throw membershipError(
        "BLOCKED",
        `${name} adına süren bir kayıt yok; üyelik belgesi verilmez.`
      );
    return {
      title: "ÜYELİK BELGESİ",
      dear: null,
      before: [
        `${name}, ${written(enrolment.since)} tarihinden bu yana kurumumuzun ${enrolment.service} kayıtlı üyesidir. Bu belge ilgilinin isteği üzerine verilmiştir.`,
      ],
      debts: null,
      after: [],
    };
  };

  const noDebt = (accountId: string): Letter => {
    const { name, flat } = holderOf(accountId);
    const due = accounts.openDebts(accountId).filter(({ isDue }) => isDue);
    if (due.length > 0)
      throw membershipError(
        "BLOCKED",
        `${name} adına vadesi gelmiş ${money(totalOf(due))} borç var; borcu yoktur yazısı verilmez.`
      );
    const whose = flat === undefined ? name : `${name} (${flat.code})`;
    return {
      title: "BORCU YOKTUR YAZISI",
      dear: null,
      before: [
        `Kayıtlarımıza göre ${whose} adına ${written(clock.today())} günü itibarıyla vadesi gelmiş borç yoktur. Sonradan belirlenecek gider payları saklıdır.`,
      ],
      debts: null,
      after: [],
    };
  };

  const overdueOf = (accountId: string, name: string): readonly OpenDebt[] => {
    const debts = accounts
      .openDebts(accountId)
      .filter(({ isOverdue }) => isOverdue);
    if (debts.length === 0)
      throw membershipError("BLOCKED", `${name} adına vadesi geçmiş borç yok.`);
    return debts;
  };

  const duesNotice = ({ record, dueBy, signer }: LetterAsk): Letter => {
    const { name, flat } = holderOf(record);
    if (flat === undefined)
      throw membershipError(
        "BLOCKED",
        "Aidat ihtarı yalnız bir dairenin hesabı için yazılır."
      );
    const debts = overdueOf(record, name);
    const today = clock.today();
    if (dueBy === undefined || dueBy < today)
      throw membershipError(
        "INVALID",
        "Son ödeme günü bugün ya da sonrası olmalı.",
        "dueBy"
      );
    const late = debts.reduce((sum, debt) => {
      const payments = paidOf(debt.movement);
      const amount =
        debt.open + payments.reduce((paid, part) => paid + part.amount, 0);
      return (
        sum + lateCompensation({ amount, dueOn: debt.dueOn, payments }, today)
      );
    }, 0);
    const bank = one<{ iban: string }>(
      `SELECT iban FROM treasury_account WHERE kind = 'bank' AND is_active = 1 AND deleted_at IS NULL
         AND COALESCE(iban, '') <> '' ORDER BY created_at, id LIMIT 1`
    );
    return {
      title: "AİDAT İHTARI",
      dear: name,
      before: [`${flat.code} için şu aidat ve gider payları ödenmemiştir:`],
      debts,
      after: [
        `Gecikme tazminatı (${written(today)} gününe kadar, aylık %${String(CONDOMINIUM_LATE_PCT2 / 100)}): ${money(late)}. Toplam: ${money(totalOf(debts) + late)}.`,
        `${written(dueBy)} gününe kadar ödemenizi rica ederiz. Ödenmezse 634 sayılı Kanunun 20 ve 22. maddeleri gereğince dava ya da icra yoluna başvurulabilir.`,
        ...(flat.role === "tenant"
          ? [
              "Kiracı olarak sorumluluğunuz ödemekle yükümlü olduğunuz kira tutarıyla sınırlıdır; ödediğiniz tutar kira borcunuzdan düşülür.",
            ]
          : []),
        ...(bank === undefined ? [] : [`Hesap: ${bank.iban}.`]),
        ...(signer === undefined ? [] : [`Yönetici: ${signer}`]),
      ],
    };
  };

  const reminder = (accountId: string): Letter => {
    const { name } = holderOf(accountId);
    const debts = overdueOf(accountId, name);
    const { phone } = companyLetterhead(data);
    return {
      title: "ÖDEME HATIRLATMASI",
      dear: name,
      before: ["Şu borçların vadesi geçmiştir:"],
      debts,
      after: [
        `Toplam: ${money(totalOf(debts))}.`,
        [
          "Ödemenizi yaptıysanız bu yazıyı dikkate almayınız.",
          ...(phone
            ? [
                `Sorunuz varsa ${formatPhone(phone) ?? phone} numarasından bize ulaşabilirsiniz.`,
              ]
            : []),
        ].join(" "),
      ],
    };
  };

  return {
    write: (ask) => {
      switch (ask.kind) {
        case "membership":
          return membership(ask.record);
        case "no-debt":
          return noDebt(ask.record);
        case "dues-notice":
          return duesNotice(ask);
        case "payment-reminder":
          return reminder(ask.record);
      }
    },
  };
};

export type { Letter, LetterAsk, Letters };
export { createLetters };

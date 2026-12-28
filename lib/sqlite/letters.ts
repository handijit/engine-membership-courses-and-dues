import {
  CONDOMINIUM_LATE_PCT2,
  lateCompensation,
  membershipError,
} from "@handijitcom/engine-membership-courses-and-dues";
import { companyLetterhead } from "@handijitcom/engine-kit/sqlite";
import type { LetterKind } from "@handijitcom/engine-membership-courses-and-dues";
import type { AccountId } from "@handijitcom/domain-party";
import { formatIban, formatPhone } from "@handijitcom/tr";

import type { Accounts, OpenDebt } from "./account";
import type { People } from "./people";
import { moneyText } from "./rows";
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
  /** The flat and the phone of who it is written to, as far as they are known. */
  readonly whose: string | null;
  readonly before: readonly string[];
  readonly debts: readonly OpenDebt[] | null;
  readonly after: readonly string[];
};

type Letters = {
  /** Writes the letter from the records as they are; throws when they do not allow it. */
  readonly write: (ask: LetterAsk) => Letter;
};

const written = (day: string): string => day.split("-").reverse().join(".");
const totalOf = (debts: readonly Pick<OpenDebt, "open">[]): number =>
  debts.reduce((sum, { open }) => sum + open, 0);

const createLetters = (
  { clock, data, program, services: { party } }: MembershipWorld,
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
    const { name, phoneE164: phone } = people.need(account.contactId);
    const said = [flat?.code, phone && (formatPhone(phone) ?? phone)].filter(
      Boolean
    );
    return { name, flat, whose: said.length === 0 ? null : said.join(" · ") };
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
        `${name} adına süren bir kayıt yok; kayıt belgesi verilmez.`
      );
    return {
      title: "KAYIT BELGESİ",
      dear: null,
      whose: null,
      before: [
        `${name}, ${written(enrolment.since)} tarihinden bu yana kurumumuzda ${enrolment.service} için kayıtlıdır. Bu belge ilgilinin isteği üzerine verilmiştir.`,
      ],
      debts: null,
      after: [],
    };
  };

  /** `isFlat`: only a flat has shares of the costs that are worked out later. */
  const clearOf = (whose: string, what: string, isFlat: boolean): Letter => ({
    title: "BORCU YOKTUR YAZISI",
    dear: null,
    whose: null,
    before: [
      `Kayıtlarımıza göre ${whose} adına ${written(clock.today())} günü itibarıyla ${what} yoktur.${isFlat ? " Sonradan belirlenecek gider payları saklıdır." : ""}`,
    ],
    debts: null,
    after: [],
  });

  /**
   * A flat is clear when none of who owns it and who lives in it owes for it, due or not: who buys
   * it or moves in asks for what is still to be paid as well.
   */
  const flatClear = (code: string, unitId: string): Letter => {
    const today = clock.today();
    const holders = (
      data.db
        .prepare(
          `SELECT DISTINCT w.party_id AS account, w.role FROM asset_ownership w
           WHERE w.object_id = ?1 AND w.deleted_at IS NULL AND w.from_date <= ?2
             AND (w.to_date IS NULL OR w.to_date >= ?2) ORDER BY w.role, w.party_id`
        )
        .all(unitId, today) as { account: string; role: string }[]
    ).map(({ account, role }) => ({
      said: `${program.term(`role.${role}`).toLocaleLowerCase("tr")} ${holderOf(account).name}`,
      open: totalOf(accounts.openDebts(account)),
    }));
    if (holders.length === 0)
      throw membershipError(
        "BLOCKED",
        `${code} için malik ya da kiracı yazılmamış; borcu yoktur yazısı verilmez.`
      );
    const owing = holders.filter(({ open }) => open > 0);
    if (owing.length > 0)
      throw membershipError(
        "BLOCKED",
        `${code} için ${moneyText(totalOf(owing))} borç var (${owing
          .map(({ open, said }) => `${said}: ${moneyText(open)}`)
          .join(
            ", "
          )}); vadesi gelmemiş borç da sayılır, borcu yoktur yazısı verilmez.`
      );
    return clearOf(
      `${code} (${holders.map(({ said }) => said).join(", ")})`,
      "borç",
      true
    );
  };

  /** Of an account, or of a flat with everyone who holds it. */
  const noDebt = (record: string): Letter => {
    const unit = one<{ code: string }>(
      "SELECT code FROM asset_object WHERE id = ? AND deleted_at IS NULL",
      record
    );
    if (unit !== undefined) return flatClear(unit.code, record);
    const { name, flat } = holderOf(record);
    const due = totalOf(
      accounts.openDebts(record).filter(({ isDue }) => isDue)
    );
    if (due > 0)
      throw membershipError(
        "BLOCKED",
        `${name} adına vadesi gelmiş ${moneyText(due)} borç var; borcu yoktur yazısı verilmez.`
      );
    return clearOf(
      flat === undefined ? name : `${name} (${flat.code})`,
      "vadesi gelmiş borç",
      flat !== undefined
    );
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
    const { name, flat, whose } = holderOf(record);
    if (flat === undefined)
      throw membershipError(
        "BLOCKED",
        "Aidat ihtarı yalnız bir dairenin borcu için yazılır."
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
      whose,
      before: [`${flat.code} için şu aidat ve gider payları ödenmemiştir:`],
      debts,
      after: [
        `Gecikme tazminatı (${written(today)} gününe kadar, aylık %${String(CONDOMINIUM_LATE_PCT2 / 100)}): ${moneyText(late)}. Toplam: ${moneyText(totalOf(debts) + late)}.`,
        `${written(dueBy)} gününe kadar ödemenizi rica ederiz. Ödenmezse 634 sayılı Kanunun 20 ve 22. maddeleri gereğince dava ya da icra yoluna başvurulabilir.`,
        ...(flat.role === "tenant"
          ? [
              "Kiracı olarak sorumluluğunuz ödemekle yükümlü olduğunuz kira tutarıyla sınırlıdır; ödediğiniz tutar kira borcunuzdan düşülür.",
            ]
          : []),
        ...(bank === undefined
          ? []
          : [`Hesap: ${formatIban(bank.iban) as string}.`]),
        ...(signer === undefined ? [] : [`Yönetici: ${signer}`]),
      ],
    };
  };

  const reminder = (accountId: string): Letter => {
    const { name, whose } = holderOf(accountId);
    const debts = overdueOf(accountId, name);
    const { phone } = companyLetterhead(data);
    return {
      title: "ÖDEME HATIRLATMASI",
      dear: name,
      whose,
      before: ["Şu borçların vadesi geçmiştir:"],
      debts,
      after: [
        `Toplam: ${moneyText(totalOf(debts))}.`,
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

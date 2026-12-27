import {
  accountStatementData,
  accountStatementFile,
  accountStatementTemplate,
} from "@handijitcom/domain-party";
import type { AccountId, ContactId } from "@handijitcom/domain-party";
import { callListTemplate } from "@handijitcom/doc-template";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  membershipError,
  OUTPUT_NAMES,
} from "@handijitcom/engine-membership-courses-and-dues";

import { DUE_BY } from "./account";
import type { Accounts } from "./account";
import { everyRow } from "./every";
import type { LetterAsk, Letters } from "./letters";
import type { People } from "./people";
import { moneyText } from "./rows";
import type { MembershipWorld } from "./world";

type Params = Readonly<Record<string, unknown>>;

const LETTER_TEMPLATE: TemplateDefinition = {
  key: "membership.letter",
  name: OUTPUT_NAMES["letter"] as string,
  kind: "letter",
  paper: "A4",
  source: `{{> letterhead}}
<p>Tarih: {{today | day}}</p>
{{#if dear}}<p>Sayın {{dear}},</p>{{/if}}
{{#each before as line}}<p>{{line}}</p>{{/each}}
{{#if debts}}
<table class="hd-table">
<thead><tr><th>Borç</th><th>Vade</th><th class="num">Kalan</th></tr></thead>
<tbody>
{{#each debts as debt}}
<tr><td>{{debt.label}}</td><td>{{debt.dueOn | day}}</td><td class="num">{{debt.open | money}}</td></tr>
{{/each}}
</tbody>
</table>
{{/if}}
{{#each after as line}}<p>{{line}}</p>{{/each}}
<div class="hd-signs">
<div><div class="hd-sign__title">{{signer}}</div><div class="hd-sign__caption">Kaşe ve imza</div></div>
</div>
{{> footer}}`,
};

/** The statement tells apart what is to be paid by today and the instalments of later days. */
const DUES_NOW = "Bugün ödenmesi gereken";
const DUES_LATER = "Vadesi gelmemiş";

const CARD = `<div class="hd-card">
<div class="hd-card__body">
<div>{{company.name}}</div>
<div class="hd-card__name">{{name}}</div>
<div>{{role}}</div>
<div class="hd-mono">{{number}}</div>
</div>
<img class="hd-code hd-card__code" src="{{code | qr}}" alt="">
</div>`;

const cardTemplate = (
  paper: "A4" | "card-cr80",
  source: string
): TemplateDefinition => ({
  key: `membership.card.${paper.toLowerCase()}`,
  name: OUTPUT_NAMES["card"] as string,
  kind: "card",
  paper,
  source,
});

/** The card drawn at its own size on plain paper, to be cut out: no card printer is needed. */
const CARD_ON_PAPER = `<div style="width: 85.6mm; height: 54mm; padding: 4mm; border: 0.2mm dashed currentColor; box-sizing: border-box">
${CARD}
</div>`;

/** The printed outputs of the modules: the statement, the list to call, the letters and the card. */
const registerOutputs = (
  { clock, outputs, program, services: { party } }: MembershipWorld,
  {
    accounts,
    letters,
    people,
  }: {
    readonly accounts: Accounts;
    readonly letters: Letters;
    readonly people: People;
  }
): void => {
  const titled = (output: string, name: string): string =>
    `${OUTPUT_NAMES[output] as string} · ${name}`;
  const heading = (title: string, subtitle = "") => ({
    title: title.toLocaleUpperCase("tr"),
    subtitle,
  });
  const customerOf = (accountId: string) => {
    const account = party.accounts.get(accountId as AccountId);
    if (account === null)
      throw membershipError(
        "NOT_FOUND",
        "Hesap bulunamadı; silinmiş olabilir."
      );
    const payer = people.need(account.contactId);
    return {
      name: account.kind === "person" ? payer.name : account.name,
      phone: payer.phoneE164 || null,
    };
  };
  const rangeOf = ({ from, to }: Params) => ({
    ...(typeof from === "string" ? { from } : {}),
    ...(typeof to === "string" ? { to } : {}),
  });

  /** What is to be paid by today beside the instalments of later days; nothing when none is later. */
  const duesOf = (account: string, { to }: Params) => {
    const { now, later } = accounts.dues(account);
    return later === 0 || (typeof to === "string" && to < clock.today())
      ? null
      : { now: moneyText(now), later: moneyText(later) };
  };
  const statementPaper = accountStatementTemplate({
    key: "membership.account-statement",
    partyLabel: "Ödeyen",
  });

  outputs.register({
    code: "account-statement",
    layouts: {
      A4: {
        ...statementPaper,
        // Above the whole of the debt, in the same table.
        source: statementPaper.source.replace(
          "{{#if closingCredit}}",
          `{{#if dues}}<tr><td>${DUES_NOW}</td><td class="num">{{dues.now}}</td></tr>
<tr><td>${DUES_LATER}</td><td class="num">{{dues.later}}</td></tr>
{{/if}}{{#if closingCredit}}`
        ),
      },
    },
    title: (record) => titled("account-statement", customerOf(record).name),
    data: (record, company, params) => ({
      company,
      document: heading(OUTPUT_NAMES["account-statement"] as string),
      ...accountStatementData({
        customer: customerOf(record),
        statement: accounts.statement(record, rangeOf(params)),
        today: clock.today(),
      }),
      dues: duesOf(record, params),
    }),
    excel: (record, params) => {
      customerOf(record);
      const file = accountStatementFile({
        statement: accounts.statement(record, rangeOf(params)),
        today: clock.today(),
      });
      const dues = duesOf(record, params);
      return dues === null
        ? file
        : {
            ...file,
            tables: file.tables.map((table) => ({
              ...table,
              rows: [
                ...table.rows,
                [null, DUES_NOW, null, null, dues.now],
                [null, DUES_LATER, null, null, dues.later],
              ],
            })),
          };
    },
  });

  /** Who to call: the people chosen, each by whom is called for them, or everyone who owes. */
  const callRows = ({ contacts, reason, overdue }: Params) => {
    if (Array.isArray(contacts))
      return (contacts as string[]).map((contact) => {
        const { name } = people.need(contact);
        const called = people.recipient(contact);
        return {
          account:
            called.contact === contact ? name : `${name} · ${called.name}`,
          phone: called.phone,
          title: typeof reason === "string" ? reason : "",
          dueOn: null,
        };
      });
    return everyRow(2000, (page) =>
      party.ledger.debtors({
        today: clock.today(),
        overdueOnly: overdue === true,
        dueBy: DUE_BY,
        ...page,
      })
    ).map((row) => ({
      account: row.name,
      phone: people.need(row.contactId).phoneE164 || null,
      title: `Borç ${moneyText(row.balance)}`,
      dueOn: row.dueDate,
    }));
  };
  outputs.register({
    code: "call-list",
    layouts: {
      A4: callListTemplate({
        key: "membership.call-list",
        texts: { account: program.term("person") },
      }),
    },
    data: (_record, company, params) => ({
      company,
      document: heading(OUTPUT_NAMES["call-list"] as string),
      rows: callRows(params).map((row, index) => ({
        position: index + 1,
        ...row,
      })),
    }),
  });

  outputs.register({
    code: "letter",
    layouts: { A4: LETTER_TEMPLATE },
    title: (_record, _params, printed) =>
      (printed["document"] as { name: string }).name,
    data: (record, company, params) => {
      const { title, ...letter } = letters.write({
        ...(params as unknown as Omit<LetterAsk, "record">),
        record,
      });
      return {
        company,
        document: { title, subtitle: "", name: title },
        today: clock.today(),
        signer: company.legalName || company.name,
        ...letter,
      };
    },
  });

  outputs.register({
    code: "card",
    layouts: {
      "card-cr80": cardTemplate("card-cr80", CARD),
      A4: cardTemplate("A4", CARD_ON_PAPER),
    },
    title: (record) => titled("card", people.need(record).name),
    data: (record, company) => {
      if (!program.face().hasCards)
        throw membershipError("BLOCKED", "Bu programda kart basılmaz.");
      const person = party.contacts.get(record as ContactId);
      if (person === null)
        throw membershipError(
          "NOT_FOUND",
          "Kayıt bulunamadı; silinmiş olabilir."
        );
      const number = person.cardNo || person.personNo || person.code;
      return {
        company,
        document: heading(OUTPUT_NAMES["card"] as string),
        name: person.name,
        role: person.roles[0] ? program.term(`role.${person.roles[0]}`) : "",
        number,
        code: person.qrCode || number,
      };
    },
  });
};

export { registerOutputs };

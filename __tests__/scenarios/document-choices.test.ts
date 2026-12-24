import {
  OUTPUT_NAMES,
  RECEIPT_ROLL,
} from "@handijitcom/engine-membership-courses-and-dues";
import { describe, expect, it } from "vitest";

import { DOCUMENT_RULES } from "../../lib/sqlite/document-rules";
import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Answer = {
  readonly choices: Readonly<Record<string, boolean | string>>;
  readonly offered: readonly string[];
};

const PHONE = "0212 555 10 20";
const LOGO =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const NOTE = "Bizi tercih ettiğiniz için teşekkür ederiz.";

const withPhone = (): Club => {
  const club = openClub();
  const { version } = club.call<Row>("core.company.get");
  club.call("core.company.save", { version, name: "Kaya Kurs", phone: PHONE });
  return club;
};
const receipt = (club: Club, account: string): string =>
  club.call<{ movement: string }>("billing.collect", {
    account,
    amount: 10_000,
    method: "cash",
  }).movement;
const html = (club: Club, output: string, record: string): string =>
  club.call<{ html: string }>("outputs.render", { output, record }).html;
const choose = (club: Club, choices: Record<string, unknown>): Answer =>
  club.call("core.document.choices.save", choices);

describe("the company's document choices", () => {
  it("change what is issued from then on, and a paper given stays as it was", () => {
    const club = withPhone();
    const account = club.accountOf(club.person("Ada").id);
    club.owe(account, 20_000, TODAY);
    const before = receipt(club, account);
    expect(html(club, "payment", before)).toContain(PHONE);
    expect(choose(club, { phone: false, note: NOTE }).choices).toMatchObject({
      phone: false,
      note: NOTE,
    });
    const after = html(club, "payment", receipt(club, account));
    expect(after).not.toContain(PHONE);
    expect(after).toContain(NOTE);
    expect(html(club, "payment", before)).toContain(PHONE);
    expect(html(club, "payment", before)).not.toContain(NOTE);
    // A paper that is only read out of the records follows the choice at once.
    expect(html(club, "account-statement", account)).toContain(NOTE);
  });

  it("print the receipt and the day end on the paper of the printer", () => {
    const club = withPhone();
    const account = club.accountOf(club.person("Ada").id);
    club.owe(account, 20_000, TODAY);
    const record = receipt(club, account);
    const item = { output: "payment", record };
    const paper = (asked: object): number =>
      club.call<{ widthMm: number }>("outputs.render", asked).widthMm;
    expect(paper(item)).toBe(210);
    club.call("core.settings.save", { key: RECEIPT_ROLL, value: true });
    expect(paper(item)).toBe(80);
    expect(
      club.call<{ widthMm: number }>("outputs.merge", { items: [item, item] })
        .widthMm
    ).toBe(80);
    club.call("outputs.keep", { items: [item] });
    // A paper asked for by its name, and one that has no roll, are not changed.
    expect(paper({ ...item, layout: "A5-landscape" })).toBe(210);
    expect(paper({ output: "account-statement", record: account })).toBe(210);
    expect(
      club.refusal("core.settings.save", { key: RECEIPT_ROLL, value: "80" })
    ).toBe("INVALID");
  });

  it("are taken back with the change before them", () => {
    const club = withPhone();
    choose(club, { logo: false });
    club.undo();
    expect(club.call<Answer>("core.document.choices").choices["logo"]).toBe(
      true
    );
  });

  it("show at once in a contract looked at, and never in one handed out", () => {
    const club = withPhone();
    club.call("core.company.logo.save", { logo: LOGO });
    const service = club.add("catalog.service", {
      name: "İngilizce",
      price: 100_000,
      revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
      billing_period: "monthly",
    });
    const { enrollment: record } = club.call<{ enrollment: string }>(
      "enrollment.wizard.submit",
      { person: { name: "Elif Kaya" }, startsOn: TODAY, service: service.id }
    );
    const hasLogo = (): boolean =>
      html(club, "contract", record).includes(LOGO);
    expect(hasLogo()).toBe(true);
    choose(club, { logo: false });
    expect(hasLogo()).toBe(false);
    // Handing one out is no change of the records: the one before it can still be taken back.
    const last = club.call("core.undo.peek");
    club.call("outputs.keep", { items: [{ output: "contract", record }] });
    expect(club.call("core.undo.peek")).toEqual(last);
    choose(club, { logo: true });
    expect(hasLogo()).toBe(false);
  });

  it("leave a signed paper its phone and its own words", () => {
    const club = withPhone();
    const ada = club.person("Ada");
    choose(club, { phone: false, note: NOTE, signs: false });
    const letter = club.call<{ html: string }>("outputs.render", {
      output: "letter",
      record: club.accountOf(ada.id),
      params: { kind: "no-debt" },
    }).html;
    expect(letter).toContain(PHONE);
    expect(letter).toContain("hd-signs");
    expect(letter).not.toContain(NOTE);
  });

  it("offer the signature only where a paper is good without it, and never the VAT", () => {
    const { offered } = withPhone().call<Answer>("core.document.choices");
    expect(offered).toEqual(["logo", "phone", "signs", "note"]);
  });

  it("have rules only for papers there are", () => {
    for (const code of Object.keys(DOCUMENT_RULES))
      expect([...Object.keys(OUTPUT_NAMES), "report"]).toContain(code);
  });
});

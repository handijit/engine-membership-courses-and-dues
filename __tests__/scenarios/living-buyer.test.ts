import { expect, it } from "vitest";

import { readState, stateDifferences } from "../../lib/testing/merge-back";
import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

const ADA = {
  name: "Ada Kaya",
  phone: "0532 111 22 33",
  email: "ada@ornek.com",
  tax_number: "10000000146",
  address: "Moda Cad. 1",
  district: "Kadıköy",
  city: "İstanbul",
};
const AYDA = {
  name: "Ayda Kaya Demir",
  phone: "0533 444 55 66",
  email: "",
  tax_number: "12345678950",
  address: "Atatürk Bulvarı 9",
  district: "Çankaya",
  city: "Ankara",
};
/** What an invoice says of whom it is cut to. */
const buyer = (card: typeof ADA, taxOffice: string | null) => ({
  name: card.name,
  taxNumber: card.tax_number,
  taxOffice,
  address: card.address,
  district: card.district,
  city: card.city,
  email: card.email || null,
  phone: `+90${card.phone.slice(1).replaceAll(" ", "")}`,
});

/** Ada owes two months: one is on a cut invoice, one on a draft, and a deposit of hers is held. */
const openBuyers = () => {
  const club = openClub();
  const { documents, party } = club.engine().services;
  const { version } = club.call<Row>("core.company.get");
  club.call("core.company.save", {
    version,
    name: "Mavi Kurs",
    legal_name: "Mavi Kurs Ltd. Şti.",
    tax_office: "Kadıköy",
    tax_number: "1234567890",
    address: "Moda Cad. 1",
    district: "Kadıköy",
    city: "İstanbul",
  });
  const { name: adaName, ...ada } = ADA;
  const { name: aydaName, ...ayda } = AYDA;
  const gone = club.person(adaName, ada);
  const kept = club.person(aydaName, ayda);
  const officeOf = (id: string, taxOffice: string): void => {
    const card = party.contacts.get(id as never);
    party.contacts.save({ ...card, taxOffice } as never);
  };
  officeOf(gone.id, "Göztepe");
  officeOf(kept.id, "Çankaya");
  const service = club.add("catalog.service", {
    name: "İngilizce",
    kind: "term_course",
    price: 100_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "installments",
  });
  const { account } = club.call<{ account: string }>(
    "enrollment.wizard.submit",
    {
      person: { id: gone.id },
      service: service.id,
      startsOn: "2027-01-04",
      installments: 2,
      firstDueOn: TODAY,
      isSure: true,
    }
  );
  const [first, second] = club
    .call<{ accrual: string }[]>("billing.invoice.lines", { account })
    .map(({ accrual }) =>
      club.call<{ id: string; version: number }>("billing.invoice.draft", {
        account,
        accruals: [accrual],
      })
    ) as [{ id: string; version: number }, { id: string; version: number }];
  club.call("billing.invoice.issue", {
    invoice: first.id,
    version: first.version,
  });
  const { id: deposit } = club.call<{ id: string }>(
    "treasury.deposit.receive",
    { account, amount: 50_000, method: "cash", note: null }
  );
  return {
    account,
    club,
    cut: first.id,
    deposit,
    documents,
    draft: second.id,
    gone,
    kept,
    merge: () =>
      club.call("party.duplicates.merge", {
        keep: kept.id,
        merge: gone.id,
        version: party.contacts.get(gone.id as never)?.version,
      }),
    unmerge: () => club.call("party.duplicates.unmerge", { merge: gone.id }),
    partyOf: (id: string) => documents.get(id as never)?.party,
  };
};
const heldNames = (club: Club): string[] =>
  club
    .call<{ name: string }[]>("treasury.deposit.list", {})
    .map(({ name }) => name);

it("a draft is cut to the card that stays, and to the one that comes back", () => {
  const { club, cut, deposit, draft, merge, partyOf, unmerge } = openBuyers();
  expect(partyOf(draft)).toMatchObject(buyer(ADA, "Göztepe"));
  const before = readState(club.read);
  merge();
  expect(partyOf(draft)).toMatchObject(buyer(AYDA, "Çankaya"));
  expect(partyOf(cut)).toMatchObject(buyer(ADA, "Göztepe"));
  expect(heldNames(club)).toEqual([AYDA.name]);
  unmerge();
  expect(stateDifferences(before, readState(club.read))).toEqual([]);
  merge();
  const { movement } = club.call<{ movement: string }>(
    "treasury.deposit.refund",
    { deposit, amount: 50_000, method: "cash", note: null }
  );
  expect(
    club.read("SELECT party_name FROM treasury_movement WHERE id = ?", movement)
  ).toEqual([{ party_name: AYDA.name }]);
  expect(
    club.read(
      "SELECT party_name FROM treasury_movement WHERE source_type = 'treasury.deposit' AND amount > 0"
    )
  ).toEqual([{ party_name: ADA.name }]);
});

it("a draft follows a card corrected, and keeps what was written on it by hand", () => {
  const { club, documents, draft, gone, partyOf } = openBuyers();
  const written = documents.get(draft as never);
  documents.updateDraft(draft as never, written?.version as number, {
    party: { ...written?.party, name: ADA.name, phone: "+902161112233" },
  });
  club.change("party.contact", club.get("party.contact", gone.id), {
    name: "Ada Kaya Er",
    address: "Bağdat Cad. 5",
    phone: AYDA.phone,
  });
  expect(partyOf(draft)).toMatchObject({
    name: "Ada Kaya Er",
    address: "Bağdat Cad. 5",
    phone: "+902161112233",
  });
  club.undo();
  expect(partyOf(draft)).toMatchObject({
    name: ADA.name,
    address: ADA.address,
  });
});

it("an invoice for someone else takes nothing of the card that is not on it", () => {
  const { documents, draft, merge, partyOf, unmerge } = openBuyers();
  const written = documents.get(draft as never);
  const party = { name: "Eğitim Vakfı" };
  documents.updateDraft(draft as never, written?.version as number, { party });
  const before = partyOf(draft);
  merge();
  expect(partyOf(draft)).toEqual(before);
  unmerge();
  expect(partyOf(draft)).toEqual(before);
});

it("money held for a family is given back to what its account is called now", () => {
  const club = openClub();
  const payer = club.person("Nil Tekin");
  const family = club.add("party.account", {
    kind: "family",
    name: "Tekin ailesi",
    contact: payer.id,
  });
  club.call("treasury.deposit.receive", {
    account: family.id,
    amount: 5_000,
    method: "cash",
    note: null,
  });
  club.change("party.account", club.get("party.account", family.id), {
    name: "Tekin kardeşler",
  });
  expect(heldNames(club)).toEqual(["Tekin kardeşler"]);
});

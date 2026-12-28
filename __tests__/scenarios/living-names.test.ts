import { ALL_RECORDS } from "@handijitcom/engine-membership-courses-and-dues";
import type { Account } from "@handijitcom/domain-party";
import { expect, it } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import { openClub, TODAY } from "../support/club";
import { readState, stateDifferences } from "../../lib/testing/merge-back";
import type { Club } from "../support/club";

/** What was cut on its day keeps the name it was cut with: the money's papers and the invoices. */
const CUT = new Set([
  "treasury.movement",
  "treasury.expense",
  "billing.invoice",
  "payments",
]);

/** Every text a program shows of its records and its reports, under where it is shown. */
const shown = (club: Club): readonly (readonly [string, string])[] => {
  const texts = (from: string, value: unknown): [string, string][] =>
    typeof value === "string"
      ? [[from, value]]
      : value !== null && typeof value === "object"
        ? Object.entries(value).flatMap(([key, each]) =>
            texts(Array.isArray(value) ? from : `${from}.${key}`, each)
          )
        : [];
  // A record or a report of a part this kind has closed shows nothing.
  const ask = (channel: string, input?: unknown): unknown => {
    try {
      return club.call(channel, input);
    } catch {
      return null;
    }
  };
  const records = ALL_RECORDS.map(({ channel, id }) => channel ?? id).filter(
    (channel) => !CUT.has(channel)
  );
  const reports = club
    .call<{ reports: { id: string }[] }[]>("dashboard.report.list")
    .flatMap((group) => group.reports.map(({ id }) => id))
    .filter((id) => !CUT.has(id));
  const accounts = club.page("party.account", { limit: 100 }).rows;
  return [
    ...records.flatMap((channel) =>
      texts(channel, ask(`${channel}:list`, { limit: 100 }))
    ),
    ...reports.flatMap((id) =>
      texts(id, ask("dashboard.report.page", { id, request: {} }))
    ),
    ...accounts.flatMap(({ id }) =>
      texts("state", ask("party.account.state", { account: id }))
    ),
    ...club
      .page("party.contact", { limit: 100 })
      .rows.flatMap(({ id }) =>
        texts("accounts", ask("party.accounts", { contact: id }))
      ),
    ...texts("debtors", club.call("party.account.debtors", {})),
    ...texts("tiles", club.call("dashboard.tiles")),
  ];
};

it.each(["course", "site"])(
  "nothing that lives says a person's old name in a %s",
  (kind) => {
    const club = openClub({ program: PROGRAM, sector: { sample: SAMPLE } });
    club.call("core.setup.apply", { kind });
    club.call("sample.load");
    const old = club.page("party.contact", { limit: 100 }).rows;
    const staff = club.page("staff.employee", { limit: 100 }).rows;
    const names = [...old, ...staff].map(({ name }) => name as string);
    const stale = (): string[] => [
      ...new Set(
        shown(club)
          // A line of the journal that opens with a receipt's number is the receipt's own.
          .filter(
            ([, text]) =>
              !/^TH-\d{4}-/u.test(text) &&
              names.some((name) => text.includes(name))
          )
          .map(([from, text]) => `${from}: ${text}`)
      ),
    ];
    expect(names.length).toBeGreaterThan(3);
    expect(stale().length).toBeGreaterThan(names.length);
    for (const [index, row] of old.entries())
      club.change("party.contact", club.get("party.contact", row.id), {
        name: `Yeni Ad${String(index)}`,
      });
    // Staff that has no card in the people's list is renamed on the staff's own.
    for (const [index, { id }] of staff.entries())
      club.change("staff.employee", club.get("staff.employee", id), {
        name: `Yeni Görevli${String(index)}`,
      });
    expect(stale()).toEqual([]);
  }
);

/** A flat of a block with its owner, who works there too. */
const openFlat = () => {
  const club = openClub({ program: PROGRAM });
  club.call("core.setup.apply", { kind: "site" });
  const block = club.add("units.unit", { name: "A Blok", kind: "block" });
  const unit = club.add("units.unit", {
    name: "16",
    kind: "apartment",
    parent: block.id,
  });
  const owner = club.person("Alp Kurt");
  club.call("units.owner.change", {
    unit: unit.id,
    role: "owner",
    contact: owner.id,
    on: "2026-01-01",
  });
  const { employee } = club.engine().services;
  const { id: card } = employee.staff.save({ contactId: owner.id as never });
  const account = (): string =>
    club
      .call<{ kind: string; name: string }[]>("party.accounts", {
        contact: owner.id,
      })
      .find((each) => each.kind === "unit")?.name as string;
  const rename = (name: string): unknown =>
    club.change("party.contact", club.get("party.contact", owner.id), { name });
  return {
    account,
    block,
    club,
    owner,
    rename,
    staff: () => employee.staff.get(card)?.name,
    unit,
  };
};

it("the account of a flat and the staff's card follow the person, and go back with them", () => {
  const { account, club, rename, staff } = openFlat();
  expect([account(), staff()]).toEqual(["A Blok / 16 · Alp Kurt", "Alp Kurt"]);
  rename("Alp Kurtoğlu");
  expect([account(), staff()]).toEqual([
    "A Blok / 16 · Alp Kurtoğlu",
    "Alp Kurtoğlu",
  ]);
  club.undo();
  expect([account(), staff()]).toEqual(["A Blok / 16 · Alp Kurt", "Alp Kurt"]);
});

it("the account of a flat follows the names of the flat and of its block", () => {
  const { account, block, club, unit } = openFlat();
  club.change("units.unit", unit, { name: "17" });
  expect(account()).toBe("A Blok / 17 · Alp Kurt");
  club.change("units.unit", block, { name: "Lale" });
  expect(account()).toBe("Lale / 17 · Alp Kurt");
});

it("an account named by hand keeps its name", () => {
  const { account, block, club, owner, rename } = openFlat();
  const { accounts } = club.engine().services.party;
  const flat = accounts
    .forContact(owner.id as never)
    .find(({ kind }) => kind === "unit") as Account;
  accounts.save({
    id: flat.id,
    version: flat.version,
    contactId: flat.contactId,
    name: "Alp Kurt kira hesabı",
  });
  rename("Alp Kurtoğlu");
  club.change("units.unit", block, { name: "Lale" });
  expect(account()).toBe("Alp Kurt kira hesabı");
});

it("a merge and its taking back carry the names, a rename between them too", () => {
  const { account, club, owner, rename, staff } = openFlat();
  const kept = club.person("Alp Kurt Yılmaz");
  const nameOfFlat = (contact: string): string | undefined =>
    club
      .call<{ kind: string; name: string }[]>("party.accounts", { contact })
      .find(({ kind }) => kind === "unit")?.name;
  club.call("party.duplicates.merge", {
    keep: kept.id,
    merge: owner.id,
    version: club.engine().services.party.contacts.get(owner.id as never)
      ?.version,
  });
  expect(nameOfFlat(kept.id)).toBe("A Blok / 16 · Alp Kurt Yılmaz");
  expect(staff()).toBe("Alp Kurt Yılmaz");
  club.change("party.contact", club.get("party.contact", kept.id), {
    name: "Alp K. Yılmaz",
  });
  expect(nameOfFlat(kept.id)).toBe("A Blok / 16 · Alp K. Yılmaz");
  club.call("party.duplicates.unmerge", { merge: owner.id });
  expect([account(), staff()]).toEqual(["A Blok / 16 · Alp Kurt", "Alp Kurt"]);
  rename("Alp Kurtoğlu");
  expect(account()).toBe("A Blok / 16 · Alp Kurtoğlu");
});

it("a family's account follows the guardian; the receipt keeps the name of its day", () => {
  const club = openClub({ program: PROGRAM });
  club.call("core.setup.apply", { kind: "course" });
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
      person: { name: "Ece Tekin" },
      guardian: { name: "Nil Tekin" },
      service: service.id,
      startsOn: TODAY,
      isSure: true,
    }
  );
  club.pay(account, 10_000, TODAY);
  const guardian = club
    .page("party.contact", { filters: {}, limit: 100 })
    .rows.find(({ name }) => name === "Nil Tekin");
  const contact =
    guardian?.id ??
    (club.engine().services.party.accounts.get(account as never)
      ?.contactId as string);
  club.change("party.contact", club.get("party.contact", contact), {
    name: "Nil Aksoy",
  });
  expect(club.get("party.account", account)["name"]).toBe("Nil Aksoy ailesi");
  expect(
    club.read(
      "SELECT party_name FROM treasury_movement WHERE kind = 'collection'"
    )
  ).toEqual([{ party_name: "Nil Tekin ailesi" }]);
});

it("two cards of one name are made one with no account written again", () => {
  const { club, owner } = openFlat();
  const kept = club.person("Alp Kurt");
  const { accounts, contacts } = club.engine().services.party;
  const [before] = accounts
    .forContact(owner.id as never)
    .filter(({ kind }) => kind === "unit");
  club.call("party.duplicates.merge", {
    keep: kept.id,
    merge: owner.id,
    version: contacts.get(owner.id as never)?.version,
  });
  expect(accounts.get(before?.id as never)).toMatchObject({
    contactId: kept.id,
    name: "A Blok / 16 · Alp Kurt",
    version: before?.version,
  });
});

it("a merge taken back leaves no word of it, the searched and the sorted ones too", () => {
  const { club, owner } = openFlat();
  const kept = club.person("Zeynep Yılmaz");
  const before = readState(club.read);
  club.call("party.duplicates.merge", {
    keep: kept.id,
    merge: owner.id,
    version: club.engine().services.party.contacts.get(owner.id as never)
      ?.version,
  });
  const searched = (of: string): readonly unknown[] =>
    club.read(
      "SELECT id FROM employee_staff WHERE deleted_at IS NULL AND search LIKE ?1 UNION ALL SELECT id FROM party_account WHERE deleted_at IS NULL AND search LIKE ?1",
      `%${of}%`
    );
  expect(searched("kurt")).toEqual([]);
  expect(searched("zeynep").length).toBeGreaterThan(1);
  club.call("party.duplicates.unmerge", { merge: owner.id });
  expect(stateDifferences(before, readState(club.read))).toEqual([]);
});

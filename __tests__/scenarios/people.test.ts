import { findPartyReferences } from "@handijitcom/domain-party/testing";
import { describe, expect, it } from "vitest";

import { MEMBERSHIP_TABLES } from "../../lib/sqlite/schema";
import { ONE_PER_PERSON } from "../../lib/sqlite/merge";
import { openClub, TODAY } from "../support/club";

describe("the people", () => {
  it("has nobody born tomorrow", () => {
    expect(
      openClub().why("party.contact:save", {
        id: null,
        version: null,
        name: "Ada",
        birth_date: "2030-01-01",
      })
    ).toContain("Doğum tarihi bugünden sonra olamaz");
  });

  it("keeps a person with the sector's own fields, a number among them", () => {
    const club = openClub({
      spec: {
        roles: ["child", "guardian"],
        personFields: {
          allergy: { kind: "text", label: "Alerji", maxLength: 200 },
          shoe_size: { kind: "integer", label: "Ayakkabı", min: 1, max: 60 },
        },
      },
    });
    const ada = club.person("Ada Yılmaz", {
      allergy: "Fıstık",
      shoe_size: 28,
      photo_consent: true,
      notes: "Kapıda teyzesi bekler",
    });
    expect(ada).toMatchObject({
      name: "Ada Yılmaz",
      role: "child",
      allergy: "Fıstık",
      shoe_size: 28,
      photo_consent: true,
      notes: "Kapıda teyzesi bekler",
      owed: 0,
    });
    // A change of one field leaves the others.
    expect(club.change("party.contact", ada, { shoe_size: 29 })).toMatchObject({
      allergy: "Fıstık",
      shoe_size: 29,
      photo_consent: true,
    });
    expect(
      club
        .page("party.contact", { search: "ada", filters: { role: ["child"] } })
        .rows.map(({ name }) => name)
    ).toEqual(["Ada Yılmaz"]);
  });

  it("binds a child to a guardian and finds the brothers and sisters", () => {
    const club = openClub();
    const mother = club.person("Elif Kaya", { phone: "05321112233" });
    const father = club.person("Can Kaya");
    const [ada, ece, efe] = ["Ada Kaya", "Ece Kaya", "Efe Kaya"].map((name) =>
      club.person(name, { phone: null })
    ) as [
      ReturnType<typeof club.person>,
      ReturnType<typeof club.person>,
      ReturnType<typeof club.person>,
    ];
    const link = (
      contact: string,
      related: string,
      kind = "guardian",
      isPrimary = false
    ) => club.call("party.link", { contact, related, kind, isPrimary });
    link(ada.id, father.id, "guardian", true);
    link(ada.id, mother.id);
    link(ece.id, mother.id, "guardian", true);
    link(ada.id, efe.id, "sibling");
    expect(club.get("party.contact", mother.id)["role_guardian"]).toBe(true);
    const { people } = {
      people: club.call<{ contact: string; kind: string; isTheirs: boolean }[]>(
        "party.bonds",
        { contact: mother.id }
      ),
    };
    expect(people.map(({ isTheirs }) => isTheirs)).toEqual([false, false]);
    expect(
      club.refusal("party.link", {
        contact: ada.id,
        related: mother.id,
        kind: "guardian",
      })
    ).toBe("CONFLICT");
    expect(
      club.refusal("party.link", {
        contact: efe.id,
        related: ada.id,
        kind: "sibling",
      })
    ).toBe("CONFLICT");
    // The message goes to the guardian who can be written to, the first one having no phone.
    expect(club.call("messaging.recipient", { contact: ada.id })).toMatchObject(
      { contact: mother.id }
    );
    club.change("party.contact", club.get("party.contact", father.id), {
      phone: "05334445566",
    });
    expect(club.call("messaging.recipient", { contact: ada.id })).toMatchObject(
      { contact: father.id }
    );
    expect(
      club.call("messaging.recipient", { contact: father.id })
    ).toMatchObject({ contact: father.id });
    // Another becomes the first: there is one.
    const grandmother = club.person("Ayşe Kaya", { phone: "05337778899" });
    link(ada.id, grandmother.id, "guardian", true);
    const bonds = club.call<
      { id: string; version: number; contact: string; isPrimary: boolean }[]
    >("party.bonds", { contact: ada.id });
    expect(
      bonds.filter(({ isPrimary }) => isPrimary).map(({ contact }) => contact)
    ).toEqual([grandmother.id]);
    const bond = bonds.find(
      ({ contact }) => contact === father.id
    ) as (typeof bonds)[number];
    club.call("party.unlink", { id: bond.id, version: bond.version });
    expect(
      club.call<unknown[]>("party.bonds", { contact: ada.id })
    ).toHaveLength(3);
    expect(club.refusal("party.bonds", { contact: "yok" })).toBe("NOT_FOUND");
  });

  it("writes a guardian without a phone when there is no other", () => {
    const club = openClub();
    const [ada, elif] = [club.person("Ada"), club.person("Elif")];
    club.call("party.link", {
      contact: ada.id,
      related: elif.id,
      kind: "guardian",
    });
    expect(club.call("messaging.recipient", { contact: ada.id })).toEqual({
      contact: elif.id,
      name: "Elif",
      phone: null,
    });
  });

  it("keeps a family's account with the people in it, and what each owes", () => {
    const club = openClub();
    const [elif, ada, ece] = ["Elif", "Ada", "Ece"].map((name) =>
      club.person(name)
    ) as [
      ReturnType<typeof club.person>,
      ReturnType<typeof club.person>,
      ReturnType<typeof club.person>,
    ];
    const family = club.add("party.account", {
      name: "Kaya ailesi",
      kind: "family",
      contact: elif.id,
      members: [ada.id, ece.id],
    });
    expect(family["members"]).toEqual(expect.arrayContaining([ada.id, ece.id]));
    club.owe(family.id, 120_000, "2026-12-01", "2026-12-10");
    club.owe(club.accountOf(ece.id), 30_000, TODAY);
    club.pay(family.id, 20_000, "2026-12-15");
    // What is the family's own is the payer's alone: said for each child it would count twice.
    expect(club.get("party.contact", elif.id)["owed"]).toBe(100_000);
    expect(club.get("party.contact", ada.id)["owed"]).toBe(0);
    expect(club.get("party.contact", ece.id)["owed"]).toBe(30_000);
    expect(
      club.page("party.contact", { filters: { debtor: true } }).total
    ).toBe(2);
    expect(
      club.page("party.contact", { filters: { debtor: false } }).total
    ).toBe(1);
    // Tahsil et on Ada's own account says whose account owes for her.
    expect(
      club.call("party.account.state", { account: club.accountOf(ada.id) })
    ).toMatchObject({
      offered: 0,
      balance: 0,
      owedOn: [{ id: family.id, name: "Kaya ailesi" }],
    });
    // Ece owes on both; the family's own names no other.
    expect(
      club.call("party.account.state", { account: club.accountOf(ece.id) })
    ).toMatchObject({ balance: 30_000, owedOn: [{ name: "Kaya ailesi" }] });
    expect(
      club.call("party.account.state", { account: family.id })
    ).toMatchObject({
      balance: 100_000,
      owedOn: [],
      overdue: 100_000,
      overdueDays: 12,
      lastPayment: "2026-12-15",
      debts: [
        { open: 100_000, dueOn: "2026-12-10", isDue: true, isOverdue: true },
      ],
    });
    expect(
      club
        .call<{ name: string; hasMoved: boolean }[]>("party.accounts", {
          contact: ada.id,
        })
        .map(({ name, hasMoved }) => [name, hasMoved])
    ).toEqual([
      ["Ada", false],
      ["Kaya ailesi", true],
    ]);
    expect(club.call("party.account.debtors", { overdue: true })).toMatchObject(
      { total: 1, rows: [{ name: "Elif", phone: null }] }
    );
    expect(
      club.call<{ rows: unknown[] }>("party.account.statement", {
        account: family.id,
        from: "2026-12-01",
        to: TODAY,
      }).rows
    ).toHaveLength(2);
    // Ada leaves the family's account; a change without the list leaves the list.
    const less = club.change("party.account", family, { members: [ece.id] });
    expect(less["members"]).toEqual([ece.id]);
    expect(
      club.change("party.account", less, { name: "Kaya" })["members"]
    ).toEqual([ece.id]);
    expect(
      club.refusal("party.account:save", {
        id: null,
        version: null,
        name: "Ada",
        kind: "person",
        contact: ada.id,
      })
    ).toBe("INVALID");
    expect(club.refusal("party.account.state", { account: "yok" })).toBe(
      "NOT_FOUND"
    );
  });

  it("shows an account with those it pays for, and finds it by their names", () => {
    const club = openClub();
    const [ela, yusuf, can, nil] = [
      club.person("Ela Çetin", { role_guardian: true, role_student: false }),
      club.person("Yusuf Çetin", { role_student: true }),
      club.person("Can Çetin", { role_guardian: true, role_student: false }),
      club.person("Nil Çetin"),
    ];
    const family = club.add("party.account", {
      name: "Ela Çetin ailesi",
      kind: "family",
      contact: ela.id,
      members: [yusuf.id, can.id, nil.id],
    });
    const found = (search: string, kind: string) =>
      club
        .page("party.account", { search, filters: { kind: [kind] } })
        .rows.map(({ id, learners }) => [id, learners]);
    // The other parent is in the account, and is nobody it pays for.
    expect(found("yusuf çetin", "family")).toEqual([
      [family.id, "Nil Çetin, Yusuf Çetin"],
    ]);
    expect(found("ela", "family")).toEqual([
      [family.id, "Nil Çetin, Yusuf Çetin"],
    ]);
    expect(found("ayşe", "family")).toEqual([]);
    // Their own accounts are lines once something stands on them.
    expect(found("yusuf", "person")).toEqual([]);
    club.owe(club.accountOf(yusuf.id), 5_000, TODAY);
    club.owe(club.accountOf(ela.id), 5_000, TODAY);
    // Who pays for themselves is named too; a parent's own account pays for nobody.
    expect(found("yusuf", "person")).toEqual([
      [club.accountOf(yusuf.id), "Yusuf Çetin"],
    ]);
    expect(found("ela", "person")).toEqual([[club.accountOf(ela.id), null]]);
  });

  it("writes the earlier debt once, as one row, and changes it", () => {
    const club = openClub();
    const account = club.accountOf(club.person("Veli Can").id);
    const write = (amount: number, on = "2026-12-01") =>
      club.call("party.openingDebt", { account, amount, on });
    expect(write(50_000)).toMatchObject({ balance: 50_000 });
    expect(write(70_000)).toMatchObject({ balance: 70_000 });
    expect(
      club.refusal("party.openingDebt", {
        account,
        amount: 1,
        on: "2027-01-01",
      })
    ).toBe("INVALID");
    expect(write(0)).toMatchObject({ balance: 0 });
  });
});

describe("the smaller cases of a card", () => {
  it("reads a card another part wrote, and a filter left empty", () => {
    const club = openClub();
    const { id } = club.engine().services.party.contacts.save({
      kind: "customer",
      entity: "person",
      name: "Ham Kart",
    });
    expect(club.get("party.contact", id)).toMatchObject({
      photo_consent: false,
    });
    club.person("Boş");
    for (const filter of ["group", "skill"])
      expect(
        club.page("party.contact", { filters: { [filter]: [] } }).total
      ).toBe(2);
  });

  it("binds people in a program without guardians, and finds a twin by any mark", () => {
    const club = openClub({ spec: { roles: ["member"] } });
    const ada = club.person("Ada", {
      email: "ada@example.com",
      tax_number: "10000000146",
    });
    const ece = club.person("Ece");
    club.call("party.link", {
      contact: ada.id,
      related: ece.id,
      kind: "guardian",
    });
    expect(club.get("party.contact", ece.id)["role"]).toBe("member");
    const find = (query: Record<string, unknown>): unknown[] =>
      club
        .call<{ name: string }[]>("party.duplicates.find", query)
        .map(({ name }) => name);
    expect(find({ email: "ada@example.com" })).toEqual(["Ada"]);
    expect(find({ taxNumber: "10000000146" })).toEqual(["Ada"]);
    expect(find({ name: "Ece" })).toEqual(["Ece"]);
    const account = club.accountOf(ece.id);
    expect(
      club.call<{ rows: unknown[] }>("party.account.statement", { account })
        .rows
    ).toEqual([]);
    club.engine().services.party.ledger.post({
      accountId: account as never,
      date: TODAY,
      kind: "accrual",
      side: "debit",
      amount: 100 as never,
    });
    const { debts } = club.call<{ debts: { label: string }[] }>(
      "party.account.state",
      { account }
    );
    expect(debts[0]?.label).not.toBe("");
  });
});

describe("two cards of one person", () => {
  it("names in ONE_PER_PERSON every table that holds a person once", () => {
    const { db } = openClub().engine().data;
    const once = MEMBERSHIP_TABLES.map(({ name }) => name).filter(
      (table) =>
        db
          .prepare(
            // By its text: an index over an expression names no column of its own.
            `SELECT 1 FROM sqlite_master WHERE type = 'index' AND tbl_name = ?
               AND sql LIKE 'CREATE UNIQUE%contact_id%'`
          )
          .get(table) !== undefined
    );
    expect(
      Object.keys(ONE_PER_PERSON)
        .map((name) => `membership_${name}`)
        .sort()
    ).toEqual(once.sort());
  });

  it("become one: the bonds, the stays, the invitations and the fields", () => {
    const club = openClub({
      spec: {
        personFields: {
          school: { kind: "text", label: "Okul" },
          grade: { kind: "text", label: "Sınıf" },
        },
      },
    });
    const kept = club.person("Can Er", {
      phone: "05321112233",
      school: "Atatürk",
    });
    const gone = club.person("Can Er", {
      phone: "0532 111 22 33",
      school: "Cumhuriyet",
      grade: "5",
    });
    const [found] = club.call<{ id: string; version: number }[]>(
      "party.duplicates.find",
      { phone: "05321112233", exclude: kept.id }
    );
    expect(
      club
        .call<{ id: string }[]>("party.duplicates.find", {
          name: "Can Er",
          phone: "05321112233",
          email: "",
          taxNumber: "",
          exclude: gone.id,
        })
        .map(({ id }) => id)
    ).toEqual([kept.id]);
    const group = club.add("program.group", { name: "Minikler" });
    const move = (
      contact: string,
      from: string | null,
      to: string | null,
      on: string
    ) => club.call("program.member.move", { contact, from, to, on });
    move(kept.id, null, group.id, "2026-10-01");
    move(kept.id, group.id, null, "2026-10-11");
    move(kept.id, null, group.id, "2026-10-20");
    move(gone.id, null, group.id, "2026-10-05");
    move(gone.id, group.id, null, "2026-10-26");
    const subject = { type: "membership.match", id: "m1" };
    club.call("messaging.invite", { subject, contacts: [kept.id, gone.id] });
    const [, second] = club.call<{ id: string; version: number }[]>(
      "messaging.invitations",
      { subject }
    );
    club.call("messaging.answer", {
      id: second?.id,
      version: second?.version,
      answer: "yes",
    });
    club.call("messaging.task.add", { title: "Ara", contact: gone.id });
    club.owe(club.accountOf(gone.id), 40_000, TODAY);
    const account = club.accountOf(gone.id);
    club.call("party.duplicates.merge", {
      keep: kept.id,
      merge: gone.id,
      version: found?.version,
    });
    expect(club.get("party.contact", kept.id)).toMatchObject({
      school: "Atatürk",
      grade: "5",
      owed: 40_000,
    });
    expect(
      club.call("program.member.groups", { contact: kept.id })
    ).toMatchObject([{ from: "2026-10-01", to: null }]);
    expect(club.call("messaging.invitations", { subject })).toMatchObject([
      { contact: kept.id, answer: "yes" },
    ]);
    const { data } = club.engine();
    for (const id of [gone.id, account])
      expect(findPartyReferences(data.db, id)).toEqual([]);
    expect(data.journal.verify().ok).toBe(true);
    expect(
      club.refusal("party.duplicates.merge", {
        keep: kept.id,
        merge: kept.id,
        version: 1,
      })
    ).toBe("INVALID");
  });
});

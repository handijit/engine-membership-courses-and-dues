import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

const CHILD = {
  spec: { roles: ["child", "guardian", "owner", "tenant"] },
} as const;

const kindOf = (club: Club, label: string): Row =>
  club
    .page("attachments.kind")
    .rows.find((row) => row["label"] === label) as Row;

type Print = { readonly html: string; readonly title: string };
const print = (
  club: Club,
  output: string,
  record: string,
  params: Record<string, unknown> = {},
  layout?: string
): Print =>
  club.call<Print>("outputs.render", {
    output,
    record,
    params,
    ...(layout === undefined ? {} : { layout }),
  });

describe("the kinds of document", () => {
  it("keeps the list, each label once", () => {
    const club = openClub();
    const visa = club.add("attachments.kind", {
      label: "Vize",
      required: true,
      warn_days: 45,
    });
    expect(visa).toMatchObject({
      label: "Vize",
      required: true,
      warn_days: 45,
      active: true,
    });
    const again = { id: null, version: null, label: "vize" };
    expect(club.refusal("attachments.kind:save", again)).toBe("CONFLICT");
    const licence = club.change("attachments.kind", visa, {
      label: "Lisans",
      active: false,
    });
    // The code stays: a new "Vize" gets one of its own.
    club.add("attachments.kind", { label: "Vize" });
    expect(
      club.read(
        "SELECT code FROM membership_value WHERE label IN ('Vize', 'Lisans') ORDER BY created_at, id"
      )
    ).toEqual([{ code: "vize" }, { code: "vize 2" }]);
    expect(
      club
        .page("attachments.kind", { filters: { active: false } })
        .rows.map(({ id }) => id)
    ).toEqual([licence.id]);
    const ada = club.person("Ada");
    club.document(ada.id, "vize");
    expect(
      club.refusal("attachments.kind:remove", {
        id: licence.id,
        version: licence.version,
      })
    ).toBe("CONFLICT");
    const other = kindOf(club, "Diğer");
    club.call("attachments.kind:remove", {
      id: other.id,
      version: other.version,
    });
    club.restart();
    expect(kindOf(club, "Diğer")).toBeUndefined();
  });
});

describe("the documents", () => {
  it("a paper without its file stands for its kind only where its number and day are enough", () => {
    const club = openClub();
    const kinds = club.page("attachments.kind").rows;
    for (const label of ["Kimlik fotokopisi", "Sağlık raporu"])
      club.change(
        "attachments.kind",
        kinds.find((row) => row["label"] === label) as Row,
        { required: true }
      );
    const ada = club.person("Ada");
    const missing = (): unknown =>
      club.call<{ rows: readonly { missing: unknown }[] }>(
        "attachments.missing",
        {}
      ).rows[0]?.missing;
    expect(missing()).toEqual(["Kimlik fotokopisi", "Sağlık raporu"]);
    club.document(ada.id, "identity", undefined, false);
    // What is still empty is said by its name.
    const health = club.document(ada.id, "health", undefined, false);
    const write = (values: Record<string, unknown>): void => {
      club.change(
        "attachments.document",
        club.get("attachments.document", health),
        values
      );
    };
    const gap = (what: string): string[] => [
      "Kimlik fotokopisi",
      `Sağlık raporu: ${what}`,
    ];
    expect(missing()).toEqual(gap("belge no ve son geçerlilik tarihi"));
    write({ number: "SR-7" });
    expect(missing()).toEqual(gap("son geçerlilik tarihi"));
    write({ number: null, expires_on: "2027-06-01" });
    expect(missing()).toEqual(gap("belge no"));
    // One person's alone, for their page.
    const can = club.person("Can");
    expect(club.call("attachments.missing", { contact: can.id })).toMatchObject(
      { total: 1, rows: [{ name: "Can" }] }
    );
    write({ number: "SR-7" });
    expect(missing()).toEqual(["Kimlik fotokopisi"]);
    club.document(ada.id, "identity");
    expect(club.call("attachments.missing", { contact: ada.id })).toMatchObject(
      { total: 0 }
    );
  });

  it("a paper with its file needs neither, and one half written takes no other's place", () => {
    const club = openClub();
    const health = club
      .page("attachments.kind")
      .rows.find((row) => row["label"] === "Sağlık raporu") as Row;
    club.change("attachments.kind", health, { required: true });
    const [ada, ece] = [club.person("Ada"), club.person("Ece")];
    club.document(ada.id, "health");
    club.document(ece.id, "health", "2026-12-28");
    club.document(ece.id, "health", undefined, false, "SR-8");
    expect(club.call("attachments.missing", {})).toMatchObject({
      total: 1,
      rows: [{ name: "Ece", missing: [], ending: [{ isOver: false }] }],
    });
    expect(
      club.call<{ rows: unknown[] }>("dashboard.report.page", {
        id: "document-expiry",
      }).rows
    ).toHaveLength(1);
  });

  it("lists them with the days left, and changes, removes and restores one", () => {
    const club = openClub();
    const ada = club.person("Ada");
    const health = club.document(ada.id, "health", "2027-01-05");
    club.document(ada.id, "identity");
    const { rows } = club.page("attachments.document", {
      filters: { contact: [ada.id] },
    });
    expect(rows.map(({ title, days_left: left }) => [title, left])).toEqual([
      ["health", 14],
      ["identity", null],
    ]);
    const row = club.get("attachments.document", health);
    const changed = club.change("attachments.document", row, {
      title: "Sağlık raporu",
      number: "SR-7",
      issued_on: "2026-01-05",
      expires_on: "2027-02-01",
      document_kind: null,
    });
    expect(changed).toMatchObject({
      title: "Sağlık raporu",
      number: "SR-7",
      issued_on: "2026-01-05",
      expires_on: "2027-02-01",
      document_kind: null,
    });
    // One field alone leaves the rest as it was.
    expect(
      club.change("attachments.document", changed, { number: "SR-8" })
    ).toMatchObject({
      title: changed["title"],
      expires_on: changed["expires_on"],
    });
    const now = club.get("attachments.document", health);
    club.call("attachments.document:save", {
      id: health,
      version: now.version,
      title: "Rapor (yeni)",
    });
    expect(club.get("attachments.document", health)).toMatchObject({
      title: "Rapor (yeni)",
      number: "SR-8",
    });
    for (const [expires, total] of [
      [{ from: "2027-01-01" }, 1],
      [{ to: "2027-01-31", from: null }, 0],
    ] as const)
      expect(
        club.page("attachments.document", {
          filters: { contact: [ada.id], expires },
        }).total
      ).toBe(total);
    const kind = kindOf(club, "Sağlık raporu");
    const back = club.change(
      "attachments.document",
      club.get("attachments.document", health),
      {
        document_kind: kind.id,
        number: null,
        title: "Rapor",
      }
    );
    expect(back).toMatchObject({ document_kind: kind.id, number: null });
    expect(
      club.page("attachments.document", {
        filters: {
          kind: [kind.id],
          expires: { from: "2027-01-01", to: "2027-02-01" },
        },
      }).total
    ).toBe(1);
    expect(
      club.refusal("attachments.document:save", {
        id: health,
        version: back.version,
        expires_on: "2025-01-01",
      })
    ).toBe("INVALID");
    expect(
      club.refusal("attachments.document:save", {
        id: null,
        version: null,
        title: "Yeni",
      })
    ).toBe("INVALID");
    club.call("attachments.document:remove", {
      id: health,
      version: back.version,
    });
    expect(club.page("attachments.document").total).toBe(1);
    club.call("attachments.document:restore", {
      id: health,
      version: back.version + 1,
    });
    expect(club.page("attachments.document").total).toBe(2);
  });

  it("says whose document is missing, ending or over; a guardian owes none", () => {
    const club = openClub(CHILD);
    const health = kindOf(club, "Sağlık raporu");
    club.change("attachments.kind", health, { required: true });
    club.change("attachments.kind", kindOf(club, "Kimlik fotokopisi"), {
      required: true,
    });
    const [ada, ece, efe] = ["Ada", "Ece", "Efe"].map((name) =>
      club.person(name)
    ) as [Row, Row, Row];
    const elif = club.person("Elif", {
      role_child: false,
      role_guardian: true,
      phone: "05321112233",
    });
    club.call("party.link", {
      contact: ada.id,
      related: elif.id,
      kind: "guardian",
    });
    club.document(ece.id, "identity");
    club.document(ece.id, "health", "2027-01-05");
    club.document(efe.id, "identity");
    club.document(efe.id, "health", "2026-12-01");
    // The new report took the old one's place.
    club.document(ece.id, "health", "2026-06-01");
    expect(club.call("attachments.missing", {})).toEqual({
      total: 3,
      rows: [
        {
          contact: ada.id,
          name: "Ada",
          phone: "+905321112233",
          missing: ["Kimlik fotokopisi", "Sağlık raporu"],
          ending: [],
        },
        {
          contact: ece.id,
          name: "Ece",
          phone: null,
          missing: [],
          ending: [
            expect.objectContaining({
              label: "Sağlık raporu",
              expiresOn: "2027-01-05",
              isOver: false,
            }),
          ],
        },
        {
          contact: efe.id,
          name: "Efe",
          phone: null,
          missing: ["Sağlık raporu"],
          ending: [
            expect.objectContaining({ expiresOn: "2026-12-01", isOver: true }),
          ],
        },
      ],
    });
    expect(
      club
        .page("party.contact", { filters: { missing: true } })
        .rows.map(({ name }) => name)
    ).toEqual(["Ada", "Efe"]);
    expect(
      club.page("party.contact", { filters: { missing: false } }).total
    ).toBe(2);
    expect(club.get("party.contact", elif.id)["is_missing_document"]).toBe(
      false
    );
    const report = club.call<{ rows: { values: { name: string } }[] }>(
      "dashboard.report.page",
      { id: "document-expiry" }
    );
    expect(report.rows.map(({ values }) => values.name)).toEqual([
      "Efe",
      "Ece",
    ]);
  });
});

describe("the letters", () => {
  const letter = (
    club: Club,
    kind: string,
    record: string,
    more = {}
  ): string => {
    const { output, params } = club.call<{
      output: string;
      params: Record<string, unknown>;
    }>("attachments.letter", { kind, record, ...more });
    return print(club, output, record, params).html;
  };

  it("gives a letter of no debt only to who owes nothing due", () => {
    const club = openClub(CHILD);
    const ada = club.accountOf(club.person("Ada Kaya").id);
    club.owe(ada, 20_000, TODAY, "2027-01-15");
    const html = letter(club, "no-debt", ada);
    expect(html).toContain(
      "Kayıtlarımıza göre Ada Kaya adına 22.12.2026 günü itibarıyla vadesi gelmiş borç yoktur."
    );
    club.owe(ada, 10_000, "2026-12-01", TODAY);
    expect(
      club.refusal("attachments.letter", { kind: "no-debt", record: ada })
    ).toBe("BLOCKED");
    expect(
      club.refusal("attachments.letter", { kind: "no-debt", record: "yok" })
    ).toBe("NOT_FOUND");
  });

  it("gives a membership letter to who is enrolled", () => {
    const club = openClub();
    const ada = club.person("Ada Kaya");
    expect(
      club.refusal("attachments.letter", { kind: "membership", record: ada.id })
    ).toBe("BLOCKED");
    const [item] = club.page("catalog.revenue-item").rows;
    const service = club.add("catalog.service", {
      name: "Yüzme",
      price: 100,
      revenue_item: item?.id,
    });
    club
      .engine()
      .data.db.prepare(
        `INSERT INTO membership_enrollment (id, version, created_at, updated_at, enrollment_no, contact_id,
         account_id, service_id, starts_on, status, list_price, net_amount, currency)
       VALUES ('0193a000-0000-7000-8000-000000000003', 1, '2026-12-01', '2026-12-01', 'K1', ?, ?, ?, '2026-09-01', 'active', 0, 0, 'TRY')`
      )
      .run(ada.id, club.accountOf(ada.id), service.id);
    expect(letter(club, "membership", ada.id)).toContain(
      "Ada Kaya, 01.09.2026 tarihinden bu yana kurumumuzda Yüzme için kayıtlıdır."
    );
    expect(club.get("party.contact", ada.id)["name"]).toBe("Ada Kaya");
  });

  it("writes a flat's notice with the compensation of the law, run on what was open", () => {
    const club = openClub(CHILD);
    const flat = club.add("units.unit", { name: "5", kind: "apartment" });
    const [ali, can] = [club.person("Ali Er"), club.person("Can Su")];
    const holder = (role: string, contact: string): string =>
      club
        .call<{ role: string; account: string }[]>("units.owner.change", {
          unit: flat.id,
          role,
          contact,
          on: "2026-01-01",
        })
        .find((row) => row.role === role)?.account as string;
    const [owner, tenant] = [holder("owner", ali.id), holder("tenant", can.id)];
    club.owe(owner, 100_000, "2026-10-01", "2026-11-22");
    club.pay(owner, 40_000, "2026-12-07");
    const notice = { dueBy: "2027-01-05", signer: "Naz Tan" };
    const html = letter(club, "dues-notice", owner, notice);
    // 15 days on 1.000,00, 15 days on 600,00 at 5 % a month: 25,00 + 15,00.
    expect(html).toContain("aylık %5): 40,00 TL. Toplam: 640,00 TL.");
    expect(html).toContain("05.01.2027 gününe kadar");
    expect(html).toContain("Yönetici: Naz Tan");
    expect(html).not.toContain("Kiracı olarak");
    expect(html).not.toContain("Hesap: TR");
    club.owe(tenant, 50_000, "2026-10-01", "2026-12-01");
    club.engine().services.treasury.createAccount({
      kind: "bank",
      name: "Banka",
      currency: "TRY",
      iban: "TR330006100519786457841326",
    } as never);
    const theirs = letter(club, "dues-notice", tenant, { dueBy: TODAY });
    expect(theirs).toContain("Kiracı olarak sorumluluğunuz");
    expect(theirs).toContain("Hesap: TR33 0006 1005 1978 6457 8413 26.");
    expect(theirs).not.toContain("Yönetici:");
    const code = (record: string, more = {}) =>
      club.refusal("attachments.letter", {
        kind: "dues-notice",
        record,
        ...more,
      });
    expect(code(owner)).toBe("INVALID");
    expect(code(owner, { dueBy: "2026-12-01" })).toBe("INVALID");
    expect(code(club.accountOf(ali.id), notice)).toBe("BLOCKED");
    expect(letter(club, "no-debt", club.accountOf(ali.id))).toContain(
      "Ali Er adına"
    );
    club.pay(owner, 60_000, TODAY);
    expect(letter(club, "no-debt", owner)).toContain("Ali Er (5) adına");
  });

  it("gives a flat's letter of no debt only when none of who holds it owes anything", () => {
    const club = openClub(CHILD);
    const flat = club.add("units.unit", { name: "5", kind: "apartment" });
    const ask = { kind: "no-debt", record: flat.id };
    const why = (): string => club.why("attachments.letter", ask);
    expect(why()).toContain("5 için malik ya da kiracı yazılmamış");
    const holder = (role: string, name: string): string =>
      club
        .call<{ role: string; account: string }[]>("units.owner.change", {
          unit: flat.id,
          role,
          contact: club.person(name).id,
          on: "2026-01-01",
        })
        .find((row) => row.role === role)?.account as string;
    const [owner, tenant] = [
      holder("owner", "Ali Er"),
      holder("tenant", "Can Su"),
    ];
    club.owe(tenant, 50_000, "2026-10-01", "2026-12-01");
    expect(why()).toContain(
      "5 için 500,00 TL borç var (kiracı Can Su: 500,00 TL); vadesi gelmemiş borç da sayılır, borcu yoktur yazısı verilmez."
    );
    club.owe(owner, 100_000, "2026-10-01", "2026-12-01");
    expect(why()).toContain(
      "1.500,00 TL borç var (malik Ali Er: 1.000,00 TL, kiracı Can Su: 500,00 TL)"
    );
    club.pay(owner, 100_000, TODAY);
    club.pay(tenant, 50_000, TODAY);
    expect(letter(club, "no-debt", flat.id)).toContain(
      "5 (malik Ali Er, kiracı Can Su) adına 22.12.2026 günü itibarıyla borç yoktur."
    );
    // What is not due yet is owed as well.
    club.owe(owner, 20_000, TODAY, "2027-03-15");
    expect(why()).toContain("200,00 TL borç var (malik Ali Er: 200,00 TL)");
  });

  it("reminds of what is overdue", () => {
    const club = openClub();
    const ada = club.accountOf(club.person("Ada Kaya").id);
    expect(
      club.refusal("attachments.letter", {
        kind: "payment-reminder",
        record: ada,
      })
    ).toBe("BLOCKED");
    club.owe(ada, 10_000, "2026-12-01", "2026-12-10");
    const html = letter(club, "payment-reminder", ada);
    expect(html).toContain("Toplam: 100,00 TL.");
    expect(html).not.toContain("numarasından");
    const { version } = club.call<Row>("core.company.get");
    club.call("core.company.save", {
      version,
      name: "Mavi Kurs",
      phone: "0212 111 22 33",
    });
    expect(letter(club, "payment-reminder", ada)).toContain(
      "0212 111 22 33 numarasından"
    );
    const { version: next } = club.call<Row>("core.company.get");
    club.call("core.company.save", {
      version: next,
      name: "Mavi Kurs",
      phone: "444 1 555",
    });
    expect(letter(club, "payment-reminder", ada)).toContain(
      "444 1 555 numarasından"
    );
  });
});

describe("the printouts", () => {
  it("prints a statement and gives it as a file", () => {
    const club = openClub();
    const elif = club.person("Elif Kaya", { phone: "05321112233" });
    const own = club.accountOf(elif.id);
    club.owe(own, 10_000, "2026-12-01");
    const paper = print(club, "account-statement", own, {
      from: "2026-12-01",
      to: TODAY,
    }).html;
    expect(paper).toContain("Elif Kaya");
    // One's own statement does not call them a family.
    expect(paper).toContain("Ödeyen");
    expect(paper).not.toMatch(/aile/iu);
    const family = club.add("party.account", {
      name: "Kaya ailesi",
      kind: "family",
      contact: elif.id,
    });
    expect(print(club, "account-statement", family.id).title).toBe(
      "Hesap dökümü · Kaya ailesi"
    );
    expect(
      club.call("outputs.excel", { output: "account-statement", record: own })
    ).toMatchObject({ tables: [expect.anything()] });
    expect(
      club.refusal("outputs.render", {
        output: "account-statement",
        record: "yok",
      })
    ).toBe("NOT_FOUND");
  });

  it("lists whom to call: those chosen by who answers for them, or all who owe", () => {
    const club = openClub(CHILD);
    const ada = club.person("Ada Kaya");
    const elif = club.person("Elif Kaya", { phone: "05321112233" });
    club.call("party.link", {
      contact: ada.id,
      related: elif.id,
      kind: "guardian",
    });
    const chosen = print(club, "call-list", "", {
      contacts: [ada.id, elif.id],
      reason: "Ders iptali",
    }).html;
    expect(chosen).toContain("Ada Kaya · Elif Kaya");
    expect(chosen).toContain("Ders iptali");
    expect(print(club, "call-list", "", { contacts: [ada.id] }).html).toContain(
      "Ada Kaya · Elif Kaya"
    );
    club.owe(club.accountOf(ada.id), 10_000, "2026-12-01", "2027-02-01");
    expect(print(club, "call-list", "").html).toContain("Borç 100,00 TL");
    expect(
      print(club, "account-statement", club.accountOf(ada.id)).html
    ).toContain("Ada Kaya");
    expect(print(club, "call-list", "", { overdue: true }).html).not.toContain(
      "Ada Kaya"
    );
  });

  it("prints a card at its own size and on plain paper", () => {
    const club = openClub();
    const ada = club.person("Ada Kaya", { card_no: "4711" });
    const card = print(club, "card", ada.id);
    expect(card.title).toBe("Kart · Ada Kaya");
    expect(card.html).toContain("4711");
    expect(print(club, "card", ada.id, {}, "A4").html).toContain("dashed");
    const bare = club.person("Bora", { role_member: false });
    expect(print(club, "card", bare.id).html).toContain("Bora");
    expect(
      club.refusal("outputs.render", { output: "card", record: "yok" })
    ).toBe("NOT_FOUND");
  });
});

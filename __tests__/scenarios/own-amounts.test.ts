import { describe, expect, it } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import { openClub } from "../support/club";
import type { Club } from "../support/club";

const OLD = 7_777_777;
const [OLD_TEXT, FEE_TEXT] = ["77.777,77", "1.200,00"];

/** A program of this kind with its sample, where every account owes an old debt besides. */
const openOwing = (kind: string): Club => {
  const club = openClub({ program: PROGRAM, sector: { sample: SAMPLE } });
  club.call("core.setup.apply", { kind });
  club.call("sample.load");
  for (const { id } of club.read<{ id: string }>(
    "SELECT id FROM party_account"
  ))
    club.owe(id, OLD, "2023-05-01", "2023-05-01");
  return club;
};
const html = (club: Club, output: string, record: string, params = {}) =>
  club.call<{ html: string }>("outputs.render", { output, record, params })
    .html;
/** Every record a table has, on this paper. */
const papersOf = (club: Club, output: string, sql: string): string[] =>
  club.read<{ id: string }>(sql).map(({ id }) => html(club, output, id));

/** What is handed to a customer, and the records it is printed of. */
const HANDED = [
  ["contract", "SELECT id FROM membership_enrollment"],
  ["enrollment-form", "SELECT id FROM membership_enrollment"],
  [
    "payment",
    "SELECT id FROM treasury_movement WHERE party_movement_id IS NOT NULL AND amount > 0",
  ],
  ["card", "SELECT id FROM party_contact"],
  ["issue-list", "SELECT DISTINCT contact_id AS id FROM membership_issue"],
] as const;

describe("a paper is named by whom it is of", () => {
  /** Every paper of a record of one's own, and whose name each record has. */
  const NAMED: Readonly<Record<string, readonly [string, string][]>> = {
    course: [
      [
        "contract",
        "SELECT e.id, c.name FROM membership_enrollment e JOIN party_contact c ON c.id = e.contact_id",
      ],
      [
        "enrollment-form",
        "SELECT e.id, c.name FROM membership_enrollment e JOIN party_contact c ON c.id = e.contact_id",
      ],
      [
        "payment",
        "SELECT id, party_name AS name FROM treasury_movement WHERE party_movement_id IS NOT NULL AND amount > 0",
      ],
      ["card", "SELECT id, name FROM party_contact"],
      ["account-statement", "SELECT id, name FROM party_account"],
      [
        "issue-list",
        "SELECT DISTINCT c.id, c.name FROM membership_issue i JOIN party_contact c ON c.id = i.contact_id",
      ],
      [
        "report-card",
        "SELECT v.id, c.name FROM assessment_evaluation v JOIN party_contact c ON c.id = v.subject_id",
      ],
      [
        "squad",
        "SELECT id, opponent AS name FROM membership_match WHERE deleted_at IS NULL",
      ],
      [
        "attendance-sheet",
        "SELECT id, name FROM membership_group WHERE name = 'Cumartesi sabah'",
      ],
    ],
    site: [
      ["fund-report", "SELECT id, name FROM membership_fund"],
      [
        "letter",
        "SELECT a.id, c.name FROM party_account a JOIN party_contact c ON c.id = a.contact_id",
      ],
    ],
  };
  it.each(
    Object.entries(NAMED).flatMap(([kind, papers]) =>
      papers.map(([output, sql]) => [output, kind, sql] as const)
    )
  )("the %s of a %s", (output, kind, sql) => {
    const club = openOwing(kind);
    const records = club.read<{ id: string; name: string }>(sql);
    expect(records.length).toBeGreaterThan(0);
    const params =
      output === "attendance-sheet"
        ? { from: "2026-12-01", to: "2026-12-22" }
        : output === "letter"
          ? { kind: "payment-reminder" }
          : {};
    for (const { id, name } of records.slice(0, 3)) {
      const { fileName, title } = club.call<{
        title: string;
        fileName: { of: string; document: string; detail: string | null };
      }>("outputs.render", { output, record: id, params });
      expect(title).toContain(` · ${name}`);
      // Its file is found again by whose it is; a card alone may have no number.
      expect(`${fileName.of} `).toContain(`${name} `);
      expect(fileName.document).not.toBe("");
      expect(output === "card" || fileName.detail !== null).toBe(true);
    }
  });
});

describe("a paper tells of its own amounts", () => {
  it.each(HANDED)("no older debt stands on the %s", (output, sql) => {
    const club = openOwing("course");
    const papers = papersOf(club, output, sql);
    expect(papers.length).toBeGreaterThan(0);
    for (const paper of papers) expect(paper).not.toContain(OLD_TEXT);
  });

  it("nor on the receipt and the invoice of a new charge; the statement has it", () => {
    const club = openOwing("site");
    const { id: account } = club.read<{ id: string }>(
      `SELECT a.id FROM party_account a JOIN asset_ownership w ON w.party_id = a.id
       ORDER BY a.id LIMIT 1`
    )[0] as { id: string };
    club.call("core.company.save", {
      version: club.call<{ version: number }>("core.company.get").version,
      name: "Çınar Sitesi",
      legal_name: "Çınar Sitesi Yönetimi",
      tax_office: "Kadıköy",
      tax_number: "1234567890",
      address: "Moda Cad. 1",
      district: "Kadıköy",
      city: "İstanbul",
    });
    const { id: accrual } = club.call<{ id: string }>("billing.charge", {
      account,
      item: club.page("catalog.revenue-item").rows[0]?.id,
      amount: 120_000,
      dueOn: "2026-12-22",
      description: "Otopark kartı",
    });
    const { movement } = club.call<{ movement: string }>("billing.collect", {
      account,
      amount: 120_000,
      method: "cash",
    });
    const draft = club.call<{ id: string }>("billing.invoice.draft", {
      account,
      accruals: [accrual],
    });
    for (const [output, record] of [
      ["payment", movement],
      ["invoice", draft.id],
    ] as const) {
      const paper = html(club, output, record);
      expect(paper).toContain(FEE_TEXT);
      expect(paper).not.toContain(OLD_TEXT);
    }
    // The older debt is what the statement is of: every day of it, with nothing chosen.
    const statement = html(club, "account-statement", account);
    expect(statement).toContain("Başlangıçtan bugüne");
    expect(statement).toContain("01.05.2023");
    expect(statement).toContain(OLD_TEXT);
    const { opening, rows } = club.call<{
      opening: number;
      rows: readonly { date: string }[];
    }>("party.account.statement", { account });
    expect(opening).toBe(0);
    expect(rows[0]?.date).toBe("2023-05-01");
  });
});

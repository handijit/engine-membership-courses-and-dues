import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Draft = { readonly id: string; readonly version: number };

/** A business that can give an invoice, and a service sold without VAT by the rate `by` gives. */
const openWithoutVat = (
  by: "service" | "item" | "company",
  code: string | null = null
) => {
  const club = openClub();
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
  const item = club.page("catalog.revenue-item").rows[0] as Row;
  if (by === "item") club.change("catalog.revenue-item", item, { vat_pct2: 0 });
  if (by === "company")
    club.call("core.settings.save", { key: "company.vat_rate", value: 0 });
  const service = club.add("catalog.service", {
    name: "İngilizce",
    kind: "term_course",
    price: 100_000,
    revenue_item: item.id,
    billing_period: "installments",
    vat_pct2: by === "service" ? 0 : null,
    exemption_code: code,
  });
  const { account, enrollment } = club.call<{
    account: string;
    enrollment: string;
  }>("enrollment.wizard.submit", {
    person: { name: "Ada Kaya" },
    service: service.id,
    startsOn: "2027-01-04",
    installments: 2,
    firstDueOn: TODAY,
    isSure: true,
  });
  const draft = (exemption: string | null = null): Draft =>
    club.call("billing.invoice.draft", {
      account,
      accruals: club
        .call<{ accrual: string }[]>("billing.invoice.lines", { account })
        .map(({ accrual }) => accrual),
      exemption,
    });
  return { club, draft, enrollment, service };
};
const codesOf = (club: Club, { id }: Draft): (string | null)[] | undefined =>
  club
    .engine()
    .services.documents.get(id)
    ?.lines.map(({ exemptionCode }) => exemptionCode);

describe("an invoice without VAT", () => {
  it("takes the code of its service's card on every line and is cut", () => {
    const { club, draft } = openWithoutVat("service", "201");
    const made = draft();
    expect(codesOf(club, made)).toEqual(["201", "201"]);
    expect(
      club.refusal("billing.invoice.issue", {
        invoice: made.id,
        version: made.version,
      })
    ).toBeUndefined();
  });

  it("is given back with the code it was cut with", () => {
    const { club, draft, enrollment } = openWithoutVat("service", "201");
    const { id: invoice, version } = draft();
    club.call("billing.invoice.issue", { invoice, version });
    club.call("enrollment.cancel", {
      enrollment,
      on: TODAY,
      reason: "Taşındı",
      payout: "credit_left",
    });
    const back = club.call<Draft>("billing.invoice.return", { invoice });
    const codes = codesOf(club, back);
    expect(codes?.length).toBeGreaterThan(0);
    expect(new Set(codes)).toEqual(new Set(["201"]));
  });

  it.each(["item", "company"] as const)(
    "asks once for every line when the rate is the %s's",
    (by) => {
      const { club, draft } = openWithoutVat(by, "201");
      const { id: invoice, version } = draft();
      expect(codesOf(club, { id: invoice, version })).toEqual([null, null]);
      expect(club.why("billing.invoice.issue", { invoice, version })).toContain(
        "exemption:"
      );
      club.call("billing.invoice.issue", {
        invoice,
        version,
        exemption: "351",
      });
      expect(codesOf(club, { id: invoice, version })).toEqual(["351", "351"]);
    }
  );

  it("takes the code asked before it is drafted, and one no list has not at all", () => {
    const { club, draft } = openWithoutVat("item");
    expect(codesOf(club, draft("351"))).toEqual(["351", "351"]);
    const other = openWithoutVat("item");
    expect(() => other.draft("999")).toThrow("KDV istisna kodunu seçin.");
  });

  it("lets one line of a draft have a reason of its own", () => {
    const { club, draft } = openWithoutVat("company");
    const { id: invoice, version } = draft();
    const [first] = club.engine().services.documents.get(invoice)
      ?.lines as readonly { readonly id: string }[];
    club.call("billing.invoice.exemption", {
      invoice,
      version,
      exemption: "201",
      lines: [first?.id],
    });
    club.call("billing.invoice.issue", {
      invoice,
      version: club.get("billing.invoice", invoice).version,
      exemption: "351",
    });
    expect(codesOf(club, { id: invoice, version })).toEqual(["201", "351"]);
  });

  it("forgets the code of a service that takes VAT again", () => {
    const { club, service } = openWithoutVat("service", "201");
    expect(club.get("catalog.service", service.id)["exemption_code"]).toBe(
      "201"
    );
    const changed = club.change(
      "catalog.service",
      club.get("catalog.service", service.id),
      { vat_pct2: 1_000 }
    );
    expect(changed["exemption_code"]).toBeNull();
  });
});

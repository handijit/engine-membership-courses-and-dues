import { describe, expect, it } from "vitest";

import { openClub } from "../support/club";
import type { Club, Row } from "../support/club";

type Line = {
  readonly label: string;
  readonly amount: number;
  readonly open: number;
  readonly takenOff: number;
};
type Detail = { readonly row: Row; readonly lines: readonly Line[] };
type Enrolled = {
  readonly enrollment: string;
  readonly account: string;
  readonly contact: string;
};

const course = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("catalog.service", {
    name: "Gitar",
    kind: "term_course",
    price: 100_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "installments",
    ...values,
  });
const enrol = (
  club: Club,
  service: Row,
  values: Record<string, unknown> = {}
): Enrolled =>
  club.call("enrollment.wizard.submit", {
    person: { name: "Elif Ak" },
    service: service.id,
    startsOn: "2026-12-01",
    installments: 4,
    firstDueOn: "2026-12-05",
    isSure: true,
    ...values,
  });
const detail = (club: Club, { enrollment }: Enrolled): Detail =>
  club.call("enrollment.detail", { enrollment });
const opens = (club: Club, enrolled: Enrolled): readonly number[] =>
  detail(club, enrolled)
    .lines.filter(({ amount }) => amount > 0)
    .map(({ open }) => open);
const discount = (
  club: Club,
  { enrollment }: Enrolled,
  given: object | null,
  isSure = false
): Row =>
  club.call("enrollment.discount", { enrollment, discount: given, isSure });
const whyNot = (
  club: Club,
  { enrollment }: Enrolled,
  given: object | null
): string => club.why("enrollment.discount", { enrollment, discount: given });
const paper = (club: Club, output: string, record: string): string =>
  club.call<{ html: string }>("outputs.render", { output, record }).html;
const balance = (club: Club, account: string): number =>
  club.call<{ balance: number }>("party.account.state", { account }).balance;

describe("a discount on the whole of an enrolment, given later", () => {
  it("comes off what is left, the last instalment first, and is taken back", () => {
    const club = openClub();
    const ada = enrol(club, course(club));
    club.pay(ada.account, 30_000, "2026-12-10");
    expect(opens(club, ada)).toEqual([0, 20_000, 25_000, 25_000]);
    expect(discount(club, ada, { rate: 3_000 })).toMatchObject({
      net_amount: 70_000,
      list_price: 100_000,
      rebate: "%30",
      owed: 40_000,
    });
    expect(opens(club, ada)).toEqual([0, 20_000, 20_000, 0]);
    expect(balance(club, ada.account)).toBe(40_000);
    // Another in its place is of the price before it, and one said again writes nothing.
    expect(discount(club, ada, { amount: 10_000 })).toMatchObject({
      net_amount: 90_000,
      rebate: "100,00",
    });
    discount(club, ada, { amount: 10_000 });
    expect(opens(club, ada)).toEqual([0, 20_000, 25_000, 15_000]);
    expect(
      detail(club, ada).lines.filter(({ amount }) => amount < 0)
    ).toMatchObject([{ label: "Gitar · İskonto", amount: -10_000 }]);
    // The account says it is no payment, and nothing of the one taken back.
    const { rows } = club.call<{
      rows: readonly { type: string; description: string; credit: number }[];
    }>("party.account.statement", { account: ada.account });
    expect(
      rows
        .filter(({ description }) => description.includes("İskonto"))
        .map(({ type, credit }) => [type, credit])
    ).toEqual([["Düzeltme", 10_000]]);
    expect(discount(club, ada, null)).toMatchObject({
      net_amount: 100_000,
      rebate: null,
    });
    expect(opens(club, ada)).toEqual([0, 20_000, 25_000, 25_000]);
  });

  it("passes neither the price nor what is still owed", () => {
    const club = openClub();
    const ada = enrol(club, course(club));
    club.pay(ada.account, 80_000, "2026-12-10");
    expect(whyNot(club, ada, { amount: 100_001 })).toContain(
      "İskonto ücretten (1.000,00 TL) çok olamaz."
    );
    expect(whyNot(club, ada, { amount: 20_001 })).toContain("200,00");
    expect(discount(club, ada, { amount: 20_000 })["owed"]).toBe(0);
    const can = enrol(club, course(club), { person: { name: "Can" } });
    club.pay(can.account, 100_000, "2026-12-10");
    expect(whyNot(club, can, { rate: 1_000 })).toContain(
      "borcu kalmadı; iskonto yapılamaz"
    );
  });

  it("stands on the contract, the form and the invoice, and is closed by the invoice", () => {
    const club = openClub();
    const ada = enrol(club, course(club), { installments: 1 });
    discount(club, ada, { rate: 1_000 });
    const contract = paper(club, "contract", ada.enrollment);
    expect(contract).toContain("İskonto (%10)");
    expect(contract).toContain("900,00");
    const [line] = club.call<
      { accrual: string; amount: number; rebate: number }[]
    >("billing.invoice.lines", { account: ada.account });
    expect(line).toMatchObject({ amount: 90_000, rebate: 10_000 });
    const draft = club.call<{ id: string; version: number }>(
      "billing.invoice.draft",
      { account: ada.account, accruals: [line?.accrual] }
    );
    club.call("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    expect(club.get("billing.invoice", draft.id)).toMatchObject({
      payable: 90_000,
    });
    const invoice = paper(club, "invoice", draft.id);
    expect(invoice).toContain("İskonto");
    expect(invoice).toContain("1.000,00");
    expect(whyNot(club, ada, null)).toContain("faturası kesilmiş");
    // Nothing is given back by the invoice: it asked for the price with the discount.
    expect(club.why("billing.invoice.return", { invoice: draft.id })).toContain(
      "iade edilecek bir şey yok"
    );
  });

  it("leaves no instalment on the contract that it took off whole", () => {
    const club = openClub();
    const ada = enrol(club, course(club));
    expect(paper(club, "contract", ada.enrollment)).toContain("4. taksit");
    discount(club, ada, { rate: 2_500 });
    expect(paper(club, "contract", ada.enrollment)).not.toContain("4. taksit");
  });

  it("is of the dues to come, not of a month already asked for", () => {
    let now = Date.parse("2026-12-22T09:00:00Z");
    const club = openClub({ now: () => now });
    const monthly = course(club, {
      billing_period: "monthly",
      freeze_allowance_days: 60,
      freeze_allowance_count: 5,
    });
    const ada = enrol(club, monthly, { installments: 1 });
    expect(balance(club, ada.account)).toBe(100_000);
    now += 1_000;
    expect(discount(club, ada, { rate: 5_000 })).toMatchObject({
      net_amount: 50_000,
    });
    expect(balance(club, ada.account)).toBe(100_000);
    expect(
      club.call("billing.run.preview", { month: "2027-01" })
    ).toMatchObject({ total: 50_000 });
    // Days frozen of the month asked for at the old price come off at the old price.
    club.call("enrollment.freeze", {
      enrollment: ada.enrollment,
      startsOn: "2026-12-01",
      endsOn: "2026-12-31",
      reason: "Seyahat",
    });
    expect(balance(club, ada.account)).toBe(0);
  });

  it("asks before more than MEB lets is taken off", () => {
    const club = openClub();
    const ada = enrol(club, course(club, { refund_regime: "meb" }));
    expect(
      club.refusal("enrollment.discount", {
        enrollment: ada.enrollment,
        discount: { rate: 6_000 },
      })
    ).toBe("BLOCKED");
    expect(discount(club, ada, { rate: 6_000 }, true)["net_amount"]).toBe(
      40_000
    );
  });

  it("is not of a cancelled enrolment, of a flat's dues or of an opening debt", () => {
    const club = openClub();
    const service = course(club);
    const carried = club.add("enrollment.enrollment", {
      contact: club.person("Ece").id,
      service: service.id,
      starts_on: "2026-11-01",
    });
    expect(
      club.why("enrollment.discount", {
        enrollment: carried.id,
        discount: { rate: 1_000 },
      })
    ).toContain("açılış borcu");
    const dues = course(club, { name: "Aidat", billing_period: "monthly" });
    const unit = club.add("units.unit", { name: "7", kind: "apartment" });
    club.call("units.owner.change", {
      unit: unit.id,
      role: "owner",
      contact: club.person("Can").id,
      on: "2020-01-01",
    });
    const { added } = club.call<{ added: readonly string[] }>(
      "enrollment.units.enroll",
      { service: dues.id, startsOn: "2027-01-01" }
    );
    expect(
      club.why("enrollment.discount", {
        enrollment: added[0],
        discount: { rate: 1_000 },
      })
    ).toContain("Aidat tablosuna");
  });

  it("goes with an enrolment written by mistake, and lowers a refund", () => {
    const club = openClub();
    const ada = enrol(club, course(club));
    discount(club, ada, { rate: 1_000 });
    club.call("enrollment.takeBack", { enrollments: [ada.enrollment] });
    expect(balance(club, ada.account)).toBe(0);
    const can = enrol(club, course(club), {
      person: { name: "Can" },
      endsOn: "2027-01-11",
    });
    discount(club, can, { rate: 1_000 });
    club.pay(can.account, 90_000, "2026-12-10");
    expect(
      club.call("enrollment.cancel.preview", {
        enrollment: can.enrollment,
        on: "2026-12-21",
      })
    ).toMatchObject({ contract: 90_000, paid: 90_000 });
  });
});

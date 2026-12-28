// @vitest-environment jsdom
// An invoice without VAT asks for its exemption code once: in the window that cuts it, and on the
// draft's page. One that takes VAT is asked nothing.
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { fireEvent, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { InvoiceDialog } from "../../lib/react/dialogs/ledger";
import { InvoicePage } from "../../lib/react/pages/InvoicePages";
import { openBench, pick } from "../support/bench";
import { COURSES } from "../support/programs";

vi.mock("@handijitcom/electron/renderer", () => ({
  syncTheme: () => () => undefined,
  updateClient: {},
}));
vi.mock("@handijitcom/electron/update-ui", () => ({
  UpdateGate: ({ children }: { children: ReactNode }) => children,
  UpdateBanner: () => null,
}));
vi.mock("@handijitcom/license", () => ({ readOnlyNoticeOf: () => null }));
vi.mock("@handijitcom/license/react", () => ({
  LicenseGate: ({ children }: { children: ReactNode }) => children,
  LicenseBanner: () => null,
  LicenseSettings: () => null,
  useLicense: () => ({ status: "active" }),
}));

type Saved = { readonly id: string; readonly version: number };

/** Someone who owes for a service sold at this rate, by a company that can give an invoice. */
const owing = (rate: number) => {
  const world = createTestWorld({ program: COURSES });
  world.call("core.setup.apply", { kind: "course" });
  const add = (channel: string, values: object): Saved =>
    world.call(`${channel}:save`, { id: null, version: null, ...values });
  world.call("core.company.save", {
    version: world.call<Saved>("core.company.get").version,
    name: "Mavi Kurs",
    legal_name: "Mavi Kurs Ltd. Şti.",
    tax_office: "Kadıköy",
    tax_number: "1234567890",
    address: "Moda Cad. 1",
    district: "Kadıköy",
    city: "İstanbul",
  });
  const service = add("catalog.service", {
    name: "İngilizce",
    kind: "term_course",
    price: 100_000,
    vat_pct2: rate,
    revenue_item: add("catalog.revenue-item", { name: "Kurs ücreti" }).id,
    billing_period: "installments",
  });
  const { account } = world.call<{ account: string }>(
    "enrollment.wizard.submit",
    {
      person: { name: "Ada Kaya" },
      service: service.id,
      startsOn: "2026-12-01",
      isSure: true,
    }
  );
  return { account, world };
};
const openOver = async (
  world: ReturnType<typeof owing>["world"],
  draw: () => ReactNode
) => {
  const bench = await openBench(draw, {}, [], { program: COURSES, world });
  await bench.idle();
  fireEvent.click(
    screen.getAllByRole("link", { name: "Tezgâh" })[0] as HTMLElement
  );
  await bench.idle();
  return bench;
};
const CODE = "KDV istisna kodu";
const cut = (): HTMLElement =>
  screen.getAllByRole("button", { name: "Faturayı kes" }).at(-1) as HTMLElement;

it("asks in the window that cuts the invoice, and cuts it with the code", async () => {
  const { account, world } = owing(0);
  const onMade = vi.fn();
  const bench = await openOver(world, () => (
    <InvoiceDialog
      account={{ id: account, name: "Ada Kaya" }}
      onClose={() => undefined}
      onMade={onMade}
    />
  ));
  fireEvent.click(cut());
  await bench.idle();
  expect(screen.getByText("KDV istisna kodunu seçin.")).toBeTruthy();
  expect(bench.asked("billing.invoice.draft")).toEqual([]);
  await pick(CODE, /^351/);
  fireEvent.click(cut());
  await bench.idle();
  expect(bench.asked("billing.invoice.draft")).toMatchObject([
    { exemption: "351" },
  ]);
  expect(
    world.call("billing.invoice:get", onMade.mock.calls[0]?.[0])
  ).toMatchObject({ status: "final" });
});

it("asks nothing of an invoice with VAT", async () => {
  const { account, world } = owing(1_000);
  const bench = await openOver(world, () => (
    <InvoiceDialog
      account={{ id: account, name: "Ada Kaya" }}
      onClose={() => undefined}
      onMade={() => undefined}
    />
  ));
  expect(screen.queryByText(CODE)).toBeNull();
  fireEvent.click(cut());
  await bench.idle();
  expect(bench.asked("billing.invoice.issue")).toHaveLength(1);
});

it("asks on the draft's page, once, and writes a line's own code", async () => {
  const { account, world } = owing(0);
  const { id } = world.call<Saved>("billing.invoice.draft", {
    account,
    accruals: world
      .call<{ accrual: string }[]>("billing.invoice.lines", { account })
      .map(({ accrual }) => accrual),
  });
  const bench = await openOver(world, () => <InvoicePage id={id} />);
  fireEvent.click(screen.getByRole("button", { name: "Diğer işlemler" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: CODE }));
  await pick(CODE, /^201/);
  fireEvent.click(
    within(screen.getByTestId("invoice-exemption-dialog")).getByRole("button", {
      name: "Kaydet",
    })
  );
  await bench.idle();
  expect(bench.asked("billing.invoice.exemption")).toMatchObject([
    { invoice: id, exemption: "201" },
  ]);
  fireEvent.click(cut());
  await bench.idle();
  expect(screen.queryByTestId("invoice-exemption-dialog")).toBeNull();
  expect(world.call("billing.invoice:get", id)).toMatchObject({
    status: "final",
  });
});

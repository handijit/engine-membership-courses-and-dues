import { ProgramRecordDialog } from "@handijitcom/app-kit/program-react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { useState } from "react";
import { expect, it, vi } from "vitest";

import { ReturnDialog } from "../../lib/react/dialogs/equipment";
import { NumberField } from "../../lib/react/kit";
import type { Named } from "../../lib/react/kit";
import { ServiceChoice } from "../../lib/react/service";
import { button, LONG, openBench, pick } from "../support/bench";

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

/** Types into a field and leaves it; `shown`: what stands in it then, the text itself by default. */
const type = async (
  label: RegExp,
  typed: string,
  shown = typed
): Promise<void> => {
  const field = await screen.findByLabelText<HTMLInputElement>(label, {}, LONG);
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: typed } });
  fireEvent.blur(field);
  expect(field.value).toBe(shown);
};
const nothing = (): undefined => undefined;

it("saves no count that is not one, and says so where it was typed", async () => {
  const bench = await openBench(
    () => (
      <ReturnDialog
        issue={
          {
            id: "i",
            name: "Ada",
            item: "Forma",
            size: "M",
            qty: 20,
            issuedOn: "2026-12-01",
          } as never
        }
        onClose={nothing}
        onSaved={nothing}
      />
    ),
    { "equipment.return": () => "Teslim alındı." }
  );
  for (const wrong of ["-5", "1,5"]) {
    await type(/^Gelen adet/, wrong);
    fireEvent.click(button("Teslim al"));
    await bench.idle();
    expect(bench.asked("equipment.return")).toEqual([]);
  }
  await type(/^Gelen adet/, "5");
  fireEvent.click(button("Teslim al"));
  await waitFor(() =>
    expect(bench.asked("equipment.return")).toMatchObject([{ qty: 5 }])
  );
});

it("keeps a lesson's minutes empty while no number stands in them", async () => {
  const given: string[] = [];
  const Minutes = () => {
    const [value, setValue] = useState("60");
    return (
      <NumberField
        label="Süre (dakika)"
        value={value}
        onChange={(minutes) => {
          given.push(minutes);
          setValue(minutes);
        }}
      />
    );
  };
  await openBench(() => <Minutes />);
  await type(/^Süre/, "-90");
  expect(given).toEqual([""]);
  await type(/^Süre/, "90");
  expect(given.at(-1)).toBe("90");
});

it("reads 1.500 of a land share as fifteen hundred", async () => {
  const bench = await openBench(() => (
    <ProgramRecordDialog
      record="units.unit"
      title="Yeni daire"
      fields={["name", "kind", "land_share"]}
      initial={{ name: "7", kind: "apartment" }}
      onClose={nothing}
      onSaved={nothing}
    />
  ));
  await type(/^Arsa payı/, "-3");
  fireEvent.click(button("Kaydet"));
  await bench.idle();
  expect(bench.asked("units.unit:save")).toEqual([]);
  await type(/^Arsa payı/, "1.500");
  fireEvent.click(button("Kaydet"));
  await waitFor(() =>
    expect(bench.asked("units.unit:save")).toMatchObject([{ land_share: 1500 }])
  );
  expect(bench.refused()).toEqual([]);
});

it("writes no expense of minus fifty", async () => {
  const bench = await openBench(() => (
    <ProgramRecordDialog
      record="treasury.expense"
      title="Gider ekle"
      onClose={nothing}
      onSaved={nothing}
    />
  ));
  await type(/^Tutar/, "-50");
  fireEvent.click(button("Kaydet"));
  await bench.idle();
  expect(bench.asked("treasury.expense:save")).toEqual([]);
});

it("writes a service where one is asked for, 1,500 being fifteen hundred, and chooses it", async () => {
  const Service = () => {
    const [service, setService] = useState<Named | null>(null);
    return <ServiceChoice value={service} onChange={setService} />;
  };
  const bench = await openBench(() => <Service />);
  await screen.findByRole("combobox", { name: /^Hizmet/ }, LONG);
  fireEvent.click(button("Yeni hizmet"));
  const form = await screen.findByTestId("record-dialog-service", {}, LONG);
  fireEvent.change(within(form).getByLabelText(/^Ad/), {
    target: { value: "Aylık" },
  });
  await type(/^Fiyat/, "1,500", "1.500,00");
  await pick(/^(Gelir|Ücret) kalemi/, /^Aidat/);
  fireEvent.click(button("Kaydet", form));
  await waitFor(() =>
    expect(screen.queryByTestId("record-dialog-service")).toBeNull()
  );
  expect(bench.asked("catalog.service:save")).toMatchObject([
    { price: 150_000 },
  ]);
  expect(
    screen.getByRole("combobox", { name: /^Hizmet/ }).textContent
  ).toContain("Aylık");
  expect(bench.refused()).toEqual([]);
});

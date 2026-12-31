// A wrong value takes no field off its form: it stays as it was typed, marked and explained in its
// place, and saving says why it waits. Nothing typed is turned into another number or dropped.
import { todayIso } from "@handijitcom/app-kit";
import { addMonths } from "@handijitcom/date";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import type { TestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { AccountPanel } from "../../lib/react/account";
import { ResolutionDialog } from "../../lib/react/dialogs/board";
import { CancelDialog } from "../../lib/react/dialogs/enrollment";
import { ResultDialog } from "../../lib/react/dialogs/exam";
import { SeriesDialog, SessionDialog } from "../../lib/react/dialogs/lesson";
import { EnrollPage } from "../../lib/react/pages/EnrollPage";
import { button, LONG, openBench, pick, settle } from "../support/bench";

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

const nothing = (): void => undefined;
const field = (label: RegExp, at = 0): HTMLInputElement =>
  screen.getAllByLabelText<HTMLInputElement>(label)[at]!;
const type = async (label: RegExp, value: string, at = 0): Promise<void> => {
  fireEvent.focus(field(label, at));
  fireEvent.change(field(label, at), { target: { value } });
  fireEvent.blur(field(label, at));
  await settle();
};
/** What is said under a field, as a screen reader reads it with the field. */
const saidOf = (label: RegExp, at = 0): string =>
  (field(label, at).getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
const isMarked = (label: RegExp, at = 0): boolean =>
  field(label, at).getAttribute("aria-invalid") === "true";
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(button(name));
  await settle();
};

/** A course of 12.000 TL paid by instalments, and the form that enrols into it. */
const openEnrolment = async () => {
  const world = createTestWorld();
  const [item] = world.call<{ rows: { id: string }[] }>(
    "catalog.revenue-item:list",
    { limit: 1 }
  ).rows;
  world.call("catalog.service:save", {
    id: null,
    version: null,
    name: "İngilizce A1",
    kind: "term_course",
    price: 1_200_000,
    revenue_item: item?.id,
    billing_period: "installments",
  });
  const bench = await openBench(() => <EnrollPage />, {}, [], { world });
  await screen.findByLabelText(/^Taksit sayısı/, {}, LONG);
  await type(/^Ad soyad/, "Elif Deneme");
  await type(/^Bitiş/, "2027-06-30");
  await bench.idle();
  return { bench, world };
};
const enrolled = (world: TestWorld): number =>
  world.call<{ total: number }>("enrollment.enrollment:list", { limit: 1 })
    .total;

it("a down payment above the fee stays to be put right, said under it", async () => {
  const { bench, world } = await openEnrolment();
  await type(/^Peşinat/, "20.000");
  await bench.idle();
  expect(field(/^Peşinat/).value).toBe("20.000,00");
  expect(isMarked(/^Peşinat/)).toBe(true);
  expect(saidOf(/^Peşinat/)).toContain("Peşinat ücretten az olmalı.");
  expect(field(/^Taksit sayısı/)).toBeTruthy();
  expect(field(/^Bitiş/).value).toBe("2027-06-30");
  await press("Kaydet");
  expect(enrolled(world)).toBe(0);
  expect(screen.getAllByText("Peşinat ücretten az olmalı.").length).toBe(2);
  await type(/^Peşinat/, "2.000");
  await bench.idle();
  expect(isMarked(/^Peşinat/)).toBe(false);
  await press("Kaydet");
  await waitFor(() => expect(enrolled(world)).toBe(1), LONG);
});

it("with a down payment the first instalment waits a month, unless its day is written", async () => {
  const { bench, world } = await openEnrolment();
  const today = todayIso();
  const first = /^İlk taksit günü/;
  expect(field(first).value).toBe(today);
  await type(/^Peşinat/, "2.000");
  await bench.idle();
  expect(field(first).value).toBe(addMonths(today, 1));
  await type(/^Peşinat/, "");
  await bench.idle();
  expect(field(first).value).toBe(today);
  const written = addMonths(today, 2);
  await type(first, written);
  await type(/^Peşinat/, "2.000");
  await bench.idle();
  expect(field(first).value).toBe(written);
  await type(/^Peşinat/, "");
  await bench.idle();
  expect(field(first).value).toBe(written);
  expect(enrolled(world)).toBe(0);
});

it("what falls due of an enrolment with a down payment is the down payment alone", async () => {
  const { bench, world } = await openEnrolment();
  await type(/^Peşinat/, "2.000");
  await type(/^Taksit sayısı/, "4");
  await bench.idle();
  await press("Kaydet");
  await waitFor(() => expect(enrolled(world)).toBe(1), LONG);
  const { rows } = world.call<{ rows: Record<string, unknown>[] }>(
    "party.account:list",
    { filters: { due: true } }
  );
  expect(rows).toMatchObject([{ due_amount: 200_000, balance: 1_200_000 }]);
});

it.each(["0", "99", "120"])(
  "%s instalments are refused under the field with the most there may be",
  async (count) => {
    const { bench, world } = await openEnrolment();
    await type(/^Taksit sayısı/, count);
    await bench.idle();
    expect(field(/^Taksit sayısı/).value).toBe(count);
    expect(isMarked(/^Taksit sayısı/)).toBe(true);
    expect(saidOf(/^Taksit sayısı/)).toContain("1 ile 60 arasında yazın.");
    // No plan is drawn of a number nobody wrote.
    expect(
      screen.queryByRole("columnheader", { name: "Son ödeme" })
    ).toBeNull();
    await press("Kaydet");
    expect(enrolled(world)).toBe(0);
    await type(/^Taksit sayısı/, "4");
    await bench.idle();
    expect(isMarked(/^Taksit sayısı/)).toBe(false);
    expect(field(/^Bitiş/).value).toBe("2027-06-30");
  }
);

it.each(["-3", "2,5"])("%s instalments are not saved as one", async (count) => {
  const { bench, world } = await openEnrolment();
  await type(/^Taksit sayısı/, count);
  await bench.idle();
  expect(field(/^Taksit sayısı/).value).toBe(count);
  await press("Kaydet");
  await bench.idle();
  expect(enrolled(world)).toBe(0);
});

it("a phone with digits missing is asked for again, whose it is", async () => {
  const { bench, world } = await openEnrolment();
  await type(/^Telefon/, "532 111");
  await press("Kaydet");
  await bench.idle();
  expect(enrolled(world)).toBe(0);
  expect(saidOf(/^Telefon/)).toContain("Telefon numarası 10 haneli olmalı");
  await type(/^Telefon/, "0532 111 22 33");
  await type(/^Ad soyad/, "Ayşe Deneme", 1);
  await type(/^Telefon/, "12", 1);
  await press("Kaydet");
  await bench.idle();
  expect(enrolled(world)).toBe(0);
  expect(isMarked(/^Telefon/)).toBe(false);
  expect(saidOf(/^Telefon/, 1)).toContain("Telefon numarası 10 haneli olmalı");
});

it("more used than the fee is said under it, and the rest of the window stays", async () => {
  const world = createTestWorld();
  const [item] = world.call<{ rows: { id: string }[] }>(
    "catalog.revenue-item:list",
    { limit: 1 }
  ).rows;
  const service = world.call<{ id: string }>("catalog.service:save", {
    id: null,
    version: null,
    name: "Kitap seti",
    kind: "one_time",
    price: 100_000,
    revenue_item: item?.id,
    billing_period: "once",
  });
  const { enrollment } = world.call<{ enrollment: string }>(
    "enrollment.wizard.submit",
    {
      person: { name: "Ada" },
      service: service.id,
      startsOn: new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Europe/Istanbul",
      }).format(new Date()),
    }
  );
  const bench = await openBench(
    () => (
      <CancelDialog
        enrollment={{ id: enrollment, name: "Ada" }}
        onClose={nothing}
        onSaved={nothing}
      />
    ),
    {},
    [],
    { world }
  );
  await screen.findByLabelText(/Ne kadarı kullanıldı/, {}, LONG);
  await type(/Ne kadarı kullanıldı/, "5.000");
  await bench.idle();
  expect(isMarked(/Ne kadarı kullanıldı/)).toBe(true);
  expect(saidOf(/Ne kadarı kullanıldı/)).toContain(
    "Kullanılan kısım ücretten çok olamaz."
  );
  await press("İptal et");
  expect(bench.asked("enrollment.cancel")).toEqual([]);
});

it("votes left empty are asked for, never counted as none", async () => {
  const bench = await openBench(
    () => (
      <ResolutionDialog
        meeting="m1"
        present={12}
        onClose={nothing}
        onSaved={nothing}
      />
    ),
    { "board.resolution.add": () => null }
  );
  await screen.findByLabelText(/^Karar\b.*zorunlu/s, {}, LONG);
  await type(/^Karar\b.*zorunlu/s, "Çatı onarılsın.");
  await type(/^Ret/, "");
  await press("Karar defterine yaz");
  expect(bench.asked("board.resolution.add")).toEqual([]);
  expect(isMarked(/^Ret/)).toBe(true);
  await type(/^Ret/, "2");
  await press("Karar defterine yaz");
  expect(bench.asked("board.resolution.add")).toMatchObject([
    { votesFor: 10, votesAgainst: 2, votesAbstain: 0 },
  ]);
});

it.each(["", "2", "5000"])(
  "a lesson of '%s' minutes is refused under the field, once or week by week",
  async (minutes) => {
    const ada = { id: "g1", version: 1, name: "A1" };
    const group = {
      "program.group:list": () => ({ rows: [ada], total: 1, nextCursor: null }),
    };
    const bench = await openBench(
      () => <SeriesDialog onClose={nothing} onSaved={nothing} />,
      group
    );
    await screen.findByLabelText(/^Süre/, {}, LONG);
    await pick(/^Grup/, "A1");
    fireEvent.click(screen.getByText(/^Sal/u));
    await type(/^Süre/, minutes);
    await press("Programa yaz");
    expect(bench.asked("schedule.series.create")).toEqual([]);
    expect(saidOf(/^Süre/)).toContain("5 ile 1.440 arasında yazın.");
  }
);

it("a single lesson without minutes is refused under the field", async () => {
  const bench = await openBench(
    () => <SessionDialog lesson={null} onClose={nothing} onSaved={nothing} />,
    {
      "program.group:list": () => ({
        rows: [{ id: "g1", version: 1, name: "A1" }],
        total: 1,
        nextCursor: null,
      }),
    }
  );
  await screen.findByLabelText(/^Süre/, {}, LONG);
  await pick(/^Grup/, "A1");
  await type(/^Süre/, "");
  await press("Kaydet");
  expect(bench.asked("schedule.session.save")).toEqual([]);
  expect(saidOf(/^Süre/)).toContain("5 ile 1.440 arasında yazın.");
});

it("a result with no number typed is asked for, not written as nought", async () => {
  const bench = await openBench(
    () => (
      <ResultDialog
        exam="e1"
        sections={[{ code: "tr", name: "Türkçe", questions: 40 } as never]}
        onClose={nothing}
        onSaved={nothing}
      />
    ),
    {
      "party.contact:list": () => ({
        rows: [{ id: "Ada", version: 1, name: "Ada", phone: null }],
        total: 1,
        nextCursor: null,
      }),
      "exams.result.enter": () => null,
    }
  );
  await pick(/^(Kişi|Öğrenci|Üye)/, "Ada");
  await press("Kaydet");
  expect(bench.asked("exams.result.enter")).toEqual([]);
  await type(/doğru/iu, "12");
  await press("Kaydet");
  expect(bench.asked("exams.result.enter")).toHaveLength(1);
});

it("a payment taken back says so, on the account it is gone from", async () => {
  const world = createTestWorld();
  const { id } = world.call<{ id: string }>("party.contact:save", {
    id: null,
    version: null,
    name: "Ada",
  });
  const [account] = world.call<{ id: string }[]>("party.accounts", {
    contact: id,
  });
  world.call("billing.collect", {
    account: account?.id,
    amount: 20_000,
    method: "cash",
    accept: ["over_debt"],
  });
  await openBench(
    () => (
      <AccountPanel
        account={account?.id ?? ""}
        onInvoice={nothing}
        onChanged={nothing}
      />
    ),
    {},
    [],
    { world }
  );
  fireEvent.click(await screen.findByText(/^TH-/, {}, LONG));
  fireEvent.click(
    await screen.findByRole("button", { name: "Tahsilatı geri al" }, LONG)
  );
  fireEvent.click(await screen.findByRole("button", { name: "Geri al" }, LONG));
  await screen.findByText("Tahsilat geri alındı.", {}, LONG);
  await settle();
  await settle();
  expect(screen.queryByText("Tahsilat geri alındı.")).toBeTruthy();
});

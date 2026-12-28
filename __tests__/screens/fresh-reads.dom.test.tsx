import { fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { CoverDialog } from "../../lib/react/dialogs/absence";
import {
  CertificateDialog,
  LevelsDialog,
} from "../../lib/react/dialogs/assessment";
import { CollectFor, CollectFrom } from "../../lib/react/dialogs/collect";
import {
  CancelDialog,
  FreezeDialog,
  UnitsDialog,
} from "../../lib/react/dialogs/enrollment";
import {
  BulkIssueDialog,
  IssueDialog,
} from "../../lib/react/dialogs/equipment";
import { ExamFileWizard } from "../../lib/react/dialogs/exam";
import { PlanHistoryDialog } from "../../lib/react/dialogs/facility";
import { PickupDialog } from "../../lib/react/dialogs/handover";
import { InvoiceDialog, PaymentDialog } from "../../lib/react/dialogs/ledger";
import { LessonDialog, SeriesDialog } from "../../lib/react/dialogs/lesson";
import { CostDialog, SquadDialog } from "../../lib/react/dialogs/match";
import { MemberDialog } from "../../lib/react/dialogs/member";
import { MergeDialog } from "../../lib/react/dialogs/person";
import { LegalDialog } from "../../lib/react/legal";
import { BankPage } from "../../lib/react/pages/BankPage";
import { DuesRunPage } from "../../lib/react/pages/DuesRunPage";
import { EnrollPage } from "../../lib/react/pages/EnrollPage";
import { LogbookPage } from "../../lib/react/pages/LogbookPage";
import { MarksPage } from "../../lib/react/pages/MarksPage";
import { MetersPage } from "../../lib/react/pages/MetersPage";
import { RoutePage } from "../../lib/react/pages/RoutePage";
import { SharePage } from "../../lib/react/pages/SharePage";
import {
  button,
  closedBy,
  FAILED,
  LONG,
  openBench,
  optionsOf,
  pick,
  settle,
} from "../support/bench";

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

const READING = "Bilgiler okunuyor.";
const nothing = (): void => undefined;
const named = (id: string, more: object = {}) => ({
  id,
  version: 1,
  name: id,
  phone: null,
  ...more,
});
const list =
  (...rows: readonly object[]) =>
  () => ({ rows, total: rows.length, nextCursor: null });
const people = { "party.contact:list": list(named("Ada"), named("Can")) };
const day = async (label: string, value: string): Promise<void> => {
  fireEvent.change(screen.getByLabelText(label, { exact: false }), {
    target: { value },
  });
  await settle();
};
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(button(name));
  await settle();
};
const box = (name: RegExp): HTMLInputElement =>
  screen.getByRole("checkbox", { name });
const enrollment = { id: "e1", name: "Ada" };

describe("a form never writes what the last choice read", () => {
  it("Malzeme ver: the last item's sizes are gone at once, and nothing is given before the new ones", async () => {
    const bench = await openBench(
      () => (
        <IssueDialog
          person={named("Ada")}
          onClose={nothing}
          onSaved={nothing}
        />
      ),
      {
        "equipment.item:list": list(named("Forma"), named("Eşofman")),
        "equipment.sizes": ({ item }: { item: string }) => [
          { id: `${item}-tek`, size: "Tek", stock: 3 },
        ],
        "equipment.issue": () => ["i1"],
      }
    );
    await pick(/Malzeme/, "Forma");
    await waitFor(() => expect(closedBy("Malzeme ver")).toBeNull());
    bench.hold("equipment.sizes");
    await pick(/Malzeme/, "Eşofman");
    expect(closedBy("Malzeme ver")).toBe(READING);
    expect(await optionsOf(/Beden/)).toEqual([]);
    await bench.release("equipment.sizes");
    await press("Malzeme ver");
    expect(bench.asked("equipment.issue")).toMatchObject([
      { rows: [{ contact: "Ada", variant: "Eşofman-tek" }] },
    ]);
  });

  it("Toplu malzeme dağıt: another group's people and another item's sizes are waited for", async () => {
    const bench = await openBench(
      () => <BulkIssueDialog onClose={nothing} onSaved={nothing} />,
      {
        "program.group:list": list(named("U12"), named("U15")),
        "equipment.item:list": list(named("Forma"), named("Eşofman")),
        "equipment.sizes": ({ item }: { item: string }) => [
          { id: `${item}-tek`, size: "Tek", stock: 3 },
        ],
        "program.group.members": ({ group }: { group: string }) => [
          { contact: `${group}-ada`, name: `${group} Ada`, isNow: true },
        ],
      }
    );
    await pick(/Grup/, "U12");
    await pick(/Malzeme/, "Forma");
    await screen.findByText("U12 Ada");
    bench.hold("program.group.members");
    await pick(/Grup/, "U15");
    expect(screen.queryByText("U12 Ada")).toBeNull();
    expect(closedBy(/ağıt$/)).toBe(READING);
    await bench.release("program.group.members");
    await screen.findByText("U15 Ada");
    bench.hold("equipment.sizes");
    await pick(/Malzeme/, "Eşofman");
    expect(closedBy(/ağıt$/)).toBe(READING);
    await bench.release("equipment.sizes");
    expect(closedBy("1 kişiye dağıt")).toBeNull();
  });

  it("Sertifika ver: another person's enrolments are never offered", async () => {
    const bench = await openBench(
      () => (
        <CertificateDialog person={null} onClose={nothing} onSaved={nothing} />
      ),
      {
        ...people,
        "enrollment.enrollment:list": ({
          filters: { contact },
        }: {
          filters: { contact: [string] };
        }) => ({
          rows: [
            named(`e-${contact[0]}`, {
              service_name: `${contact[0]} kursu`,
              starts_on: "2026-10-01",
            }),
          ],
          total: 1,
        }),
      }
    );
    const kind = /Kayıt|Kaydı/;
    await pick(/Kişi|Öğrenci|Üye/, "Ada");
    expect((await optionsOf(kind)).join()).toContain("Ada kursu");
    bench.hold("enrollment.enrollment:list");
    await pick(/Kişi|Öğrenci|Üye/, "Can");
    expect(closedBy("Ver ve yazdır")).toBe(READING);
    expect(screen.queryByText(/Ada kursu/)).toBeNull();
    await bench.release("enrollment.enrollment:list");
    expect(closedBy("Ver ve yazdır")).toBeNull();
  });

  it("İptal ve iade: the refund that is written is the one of the day on the screen", async () => {
    const bench = await openBench(
      () => (
        <CancelDialog
          enrollment={enrollment}
          onClose={nothing}
          onSaved={nothing}
        />
      ),
      {
        "enrollment.cancel.preview": ({ on }: { on: string }) => ({
          regime: "subscription",
          basis: "days",
          used: 1,
          total: 30,
          contract: 100_000,
          counted: [{ from: "2026-12-01", to: "2026-12-31" }],
          paid: 100_000,
          nonRefundable: 0,
          earned: 0,
          deduction: 0,
          kept: 0,
          refund: on === "2026-12-01" ? 90_000 : 50_000,
          owed: 0,
          absence: { units: 0, amount: 0 },
          halfDay: { units: 0, amount: 0 },
          payBy: null,
        }),
        "enrollment.cancel": () => ({}),
      }
    );
    await screen.findByText(/500,00/);
    // Which months the sum is of is said beside it.
    screen.getByText(/Hesaba katılan günler: 01\.12\.2026 – 31\.12\.2026/);
    bench.hold("enrollment.cancel.preview");
    await day("Ayrıldığı gün", "2026-12-01");
    fireEvent.change(screen.getByLabelText(/Neden/), {
      target: { value: "Taşındı" },
    });
    expect(closedBy("İptal et ve iade yaz")).toBe(READING);
    await press("İptal et ve iade yaz");
    expect(bench.asked("enrollment.cancel")).toEqual([]);
    await bench.release("enrollment.cancel.preview");
    await screen.findByText(/900,00/);
    await press("İptal et ve iade yaz");
    expect(bench.asked("enrollment.cancel")).toMatchObject([
      { on: "2026-12-01" },
    ]);
  });

  it("Dairelere aidat başlat: the flats of another dues are waited for", async () => {
    const bench = await openBench(
      () => <UnitsDialog onClose={nothing} onSaved={nothing} />,
      {
        "catalog.service:list": list(named("Aidat"), named("Yakıt")),
        "catalog.price.preview": () => ({ firstMonth: null }),
        "enrollment.units.without": ({ service }: { service: string }) => [
          {
            unit: `${service}-1`,
            name: `${service} 1`,
            contact: "ada",
            payer: "Ada",
          },
        ],
      }
    );
    await pick(/Hizmet/, "Aidat");
    await screen.findByText("Aidat 1");
    bench.hold("enrollment.units.without");
    await pick(/Hizmet/, "Yakıt");
    expect(closedBy("1 daireye başlat")).toBe(READING);
    await bench.release("enrollment.units.without");
    expect(closedBy("1 daireye başlat")).toBeNull();
  });

  it("Seri oluştur: a changed plan is written only after its clashes are read", async () => {
    const bench = await openBench(
      () => <SeriesDialog onClose={nothing} onSaved={nothing} />,
      {
        "program.group:list": list(named("U12")),
        "schedule.series.preview": () => ({ count: 4, clashes: [] }),
      }
    );
    await pick(/Grup/, "U12");
    await press("Pazartesi");
    await waitFor(() => expect(closedBy("Programa yaz")).toBeNull());
    bench.hold("schedule.series.preview");
    await press("Salı");
    expect(closedBy("Programa yaz")).toBe(READING);
    await bench.release("schedule.series.preview");
    expect(closedBy("Programa yaz")).toBeNull();
  });

  it("Servis föyü: another day's sheet takes the last one's place, never beside its ticks", async () => {
    const rider = (name: string) => ({
      contact: name,
      name,
      phone: null,
      phoneOf: name,
      boarded: null,
    });
    const sheetOf = (on: string) => ({
      closed: null,
      runs: [
        {
          run: "outbound",
          label: "Gidiş",
          isEntered: false,
          stops: [
            { id: "s1", name: "İskele", time: "07:40", riders: [rider("Ada")] },
          ],
          off: [{ ...rider("Can"), change: `off-${on}`, why: "Veli alacak" }],
        },
      ],
    });
    const bench = await openBench(() => <RoutePage id="r1" />, {
      "routes.route:get": () => named("Moda servisi"),
      "routes.passengers": () => [
        {
          contact: "Ada",
          name: "Ada",
          outbound: "s1",
          return: null,
          days: [1],
        },
      ],
      "routes.stops": () => [],
      "routes.day": ({ day: on }: { day: string }) => sheetOf(on),
      "routes.change.reverse": () => null,
      "routes.boarding.enter": () => ({}),
    });
    await screen.findByRole("button", { name: "Binecek" }, LONG);
    bench.hold("routes.day");
    await day("Gün", "2026-12-01");
    // "Binecek" would have taken back the last day's change.
    expect(screen.queryByRole("button", { name: "Binecek" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Binenleri kaydet" })
    ).toBeNull();
    await bench.release("routes.day");
    await press("Binecek");
    expect(bench.asked("routes.change.reverse")).toEqual([
      { change: "off-2026-12-01" },
    ]);
    // The sheet is read again after a change: until then the ticks are not written.
    bench.hold("routes.day");
    await press("Binecek");
    expect(closedBy("Binenleri kaydet")).toBe(READING);
    await bench.release("routes.day");
    expect(closedBy("Binenleri kaydet")).toBeNull();
  });

  it("Sayaç okuma: one kind's meters are never shown, nor changed, as another's", async () => {
    const bench = await openBench(() => <MetersPage />, {
      "allocation.meter.sheet": ({ kind }: { kind: string }) => [
        {
          unit: `${kind}-1`,
          name: `Daire ${kind}`,
          last: { on: "2026-11-30", value: 1000 },
        },
      ],
    });
    await screen.findByText("Daire water", {}, LONG);
    bench.hold("allocation.meter.sheet");
    await pick(/Sayaç/, /Isı|Kalori/);
    expect(screen.queryByText("Daire water")).toBeNull();
    expect(closedBy("Sayaç değişti")).toBe(READING);
    await bench.release("allocation.meter.sheet");
    await screen.findByText("Daire heat");
    expect(closedBy("Sayaç değişti")).toBeNull();
  });

  it("Tahsil et: nothing is taken before what is owed is read", async () => {
    const bench = await openBench(
      () => <CollectFrom onClose={nothing} onCollected={nothing} />,
      {
        "party.account:list": list(named("Ada"), named("Can")),
        "party.account.state": () => ({
          offered: 5000,
          balance: 5000,
          isBankOnly: false,
          owedOn: [],
        }),
      }
    );
    await pick(/Kimden/, "Ada");
    bench.hold("party.account.state");
    await pick(/Kimden/, "Can");
    expect(closedBy("Tahsil et")).toBe(READING);
    await bench.release("party.account.state");
    expect(closedBy("Tahsil et")).toBeNull();
    bench.fail("party.account.state");
    await pick(/Kimden/, "Ada");
    expect(await screen.findAllByText(FAILED)).not.toEqual([]);
    expect(button("Yeniden dene")).toBeTruthy();
  });
});

const row = {
  service: "Kurs",
  members: 1,
  capacity: null,
  serviceName: "Kurs",
};
const enrolling = {
  ...people,
  "catalog.discount:list": list(
    named("Burs", { active: true, when: "manual" })
  ),
  "catalog.service:list": list(named("Kurs", { active: true })),
  "program.group.suggest": () => [
    { id: "g1", name: "A1", ...row, misfits: ["age"] },
  ],
  "catalog.price.preview": ({
    discounts,
  }: {
    discounts: readonly string[];
  }) => ({
    list: 100_000,
    net: discounts.length > 0 ? 40_000 : 100_000,
    discounts: [],
    plan: [],
    isTight: discounts.length > 0,
    billing: "once",
    most: 1,
    first: null,
    firstMonth: null,
    needsEnd: false,
    suggestedEnd: null,
  }),
  "enrollment.wizard.submit": () => ({ enrollment: "e1", contact: "Ada" }),
};

describe("Yeni kayıt", () => {
  it("waits for the price and the group's warnings of what is on the screen", async () => {
    const bench = await openBench(() => <EnrollPage />, enrolling);
    const [name] = await screen.findAllByLabelText(/Ad soyad/, {}, LONG);
    fireEvent.change(name as HTMLElement, {
      target: { value: "Ada Şahin" },
    });
    await waitFor(() => expect(closedBy("Kaydet")).toBeNull());
    bench.hold("catalog.price.preview");
    fireEvent.click(box(/Burs/));
    await settle();
    expect(closedBy("Kaydet")).toBe(READING);
    await bench.release("catalog.price.preview");
    expect(closedBy("Kaydet")).toBeNull();
    // More than half off is asked about by its own tick.
    await press("Kaydet");
    expect(bench.asked("enrollment.wizard.submit")).toEqual([]);
    fireEvent.click(box(/Kurum personelinin/));
    await press("Kaydet");
    expect(bench.asked("enrollment.wizard.submit")).toMatchObject([
      { isSure: true },
    ]);
  });

  it("forgets that an unfit group was said yes to once another person is chosen", async () => {
    await openBench(() => <EnrollPage group="g1" />, enrolling);
    const [known] = await screen.findAllByText("Kayıtlı", {}, LONG);
    fireEvent.click(known as HTMLElement);
    await settle();
    const who = /^(Kişi|Öğrenci|Üye)/;
    await pick(who, "Ada");
    fireEvent.click(
      await screen.findByRole("checkbox", { name: /Yine de ekle/ })
    );
    expect(box(/Yine de ekle/).checked).toBe(true);
    await pick(who, "Can");
    await waitFor(() => expect(box(/Yine de ekle/).checked).toBe(false));
  });
});

describe("a yes is said to what it was asked of", () => {
  const refusal = (message: string) => ({
    ok: false,
    code: "BLOCKED",
    message,
    fields: [],
    details: {},
  });

  it("Gruba ekle: another person is not added against the rules by the last one's tick", async () => {
    const bench = await openBench(
      () => (
        <MemberDialog
          person={null}
          from={null}
          to={named("U12")}
          onClose={nothing}
          onSaved={nothing}
        />
      ),
      { ...people, "program.member.move": () => refusal("Yaşı uymuyor.") }
    );
    await pick("Kişi", "Ada").catch(() => pick(/Öğrenci|Üye/, "Ada"));
    await press("Ekle");
    fireEvent.click(
      await screen.findByRole("checkbox", { name: /Yine de ekle/ })
    );
    await pick(/Kişi|Öğrenci|Üye/, "Can");
    await press("Ekle");
    expect(bench.asked("program.member.move")).toMatchObject([
      { contact: "Ada", isSure: false },
      { contact: "Can", isSure: false },
    ]);
  });

  it("Dondur: other days over the limit are said yes to anew", async () => {
    const bench = await openBench(
      () => (
        <FreezeDialog
          enrollment={enrollment}
          onClose={nothing}
          onSaved={nothing}
        />
      ),
      { "enrollment.freeze": () => refusal("Sınır aşılıyor.") }
    );
    fireEvent.change(await screen.findByLabelText(/Neden/, {}, LONG), {
      target: { value: "Tatil" },
    });
    await press("Dondur");
    fireEvent.click(await screen.findByRole("checkbox", { name: /sınırını/ }));
    await day("Son gün", "2027-12-01");
    await press("Dondur");
    expect(bench.asked("enrollment.freeze")).toMatchObject([
      { isSure: false },
      { isSure: false, endsOn: "2027-12-01" },
    ]);
  });
});

/** Each form with the read it cannot do without and its button. */
const FORMS: readonly (readonly [
  string,
  string,
  string | RegExp,
  () => ReactElement,
])[] = [
  [
    "Yerine ver",
    "schedule.absence.lessons",
    "Yerine ver",
    () => (
      <CoverDialog
        absence={{
          id: "a",
          staff: "s",
          name: "Ela",
          from: "2026-12-01",
          to: "2026-12-02",
          start: null,
          end: null,
          note: null,
          lessons: 1,
        }}
        onClose={nothing}
        onSaved={nothing}
      />
    ),
  ],
  [
    "Seviye geçişi",
    "assessment.levels.propose",
    /kişiyi geçir/,
    () => (
      <LevelsDialog group="g" period="p" onClose={nothing} onMoved={nothing} />
    ),
  ],
  [
    "Teslim et",
    "handover.takers",
    "Teslim et",
    () => (
      <PickupDialog person={named("Ada")} onClose={nothing} onSaved={nothing} />
    ),
  ],
  [
    "Tahsilat",
    "billing.payment.detail",
    "Makbuzu yazdır",
    () => <PaymentDialog movement="m" onClose={nothing} onChanged={nothing} />,
  ],
  [
    "Tahsil et",
    "party.account.state",
    "Tahsil et",
    () => (
      <CollectFor
        account={named("Ada")}
        onClose={nothing}
        onCollected={nothing}
      />
    ),
  ],
  [
    "Fatura kes",
    "billing.invoice.lines",
    "Faturayı kes",
    () => (
      <InvoiceDialog
        account={named("Ada")}
        onClose={nothing}
        onMade={nothing}
      />
    ),
  ],
  [
    "Kadroyu kur",
    "match.candidates",
    /adroya al/,
    () => <SquadDialog match="m" onClose={nothing} onSaved={nothing} />,
  ],
  [
    "Masraf ekle",
    "treasury.account:list",
    "Masrafı yaz",
    () => <CostDialog match="m" onClose={nothing} onSaved={nothing} />,
  ],
  [
    "Birleştir",
    "party.duplicates.find",
    "Birleştir",
    () => (
      <MergeDialog
        keep={named("Ada")}
        phone={null}
        onClose={nothing}
        onMerged={nothing}
      />
    ),
  ],
  [
    "Hukuki takip",
    "billing.legal.pursued",
    /takibe al/,
    () => (
      <LegalDialog account={named("Ada")} onClose={nothing} onSaved={nothing} />
    ),
  ],
];

const debts = { "party.account.state": () => ({ debts: [] }) };

describe("a read that failed", () => {
  it.each(FORMS)(
    "%s says so, keeps its button closed and reads again",
    async (_, channel, save, form) => {
      const bench = await openBench(form, { ...debts }, [channel]);
      await screen.findByRole("button", { name: "Yeniden dene" }, LONG);
      expect(screen.getAllByText(FAILED).length).toBeGreaterThan(0);
      expect(closedBy(save)).toBe(FAILED);
      const before = bench.asked(channel).length;
      await press("Yeniden dene");
      expect(bench.asked(channel)).toHaveLength(before + 1);
    }
  );

  it("is not told as nothing being there", async () => {
    await openBench(
      () => (
        <>
          <PlanHistoryDialog
            plan={named("Asansör")}
            onClose={nothing}
            onChanged={nothing}
          />
          <LessonDialog
            title="Telafi"
            submitLabel="Yaz"
            onSubmit={() => Promise.resolve()}
            onClose={nothing}
          />
          <CostDialog match="m" onClose={nothing} onSaved={nothing} />
        </>
      ),
      {},
      ["facility.plan.history", "schedule.board", "treasury.category:list"]
    );
    await waitFor(
      () => expect(screen.getAllByText(FAILED)).toHaveLength(3),
      LONG
    );
    expect(screen.queryByText("Henüz yapılmış bakım yok.")).toBeNull();
  });

  it("Toplu aidat says that the months written before could not be read", async () => {
    await openBench(
      () => <DuesRunPage />,
      {
        "billing.run.preview": () => ({
          token: "t",
          lines: [],
          charged: 0,
          frozen: [],
          exempt: [],
        }),
      },
      ["billing.run.list"]
    );
    await screen.findByRole("button", { name: "Yeniden dene" }, LONG);
    expect(screen.getAllByText(FAILED).length).toBeGreaterThan(0);
  });
});

describe("a file's columns", () => {
  const read = (mapping: Record<string, number | null>, count: number) => ({
    headers: ["No", "Doğru", "Net"],
    fields: [{ key: "correct", label: "Doğru sayısı", isRequired: true }],
    mapping,
    isRemembered: false,
    count,
    absent: 0,
    replaced: 0,
    short: 0,
    open: [],
    booklets: [],
  });

  it("are written as they were last said, once the file is read by them", async () => {
    const bench = await openBench(
      () => (
        <ExamFileWizard
          exam="x"
          file={{ name: "sonuc.xlsx", rows: [["1", "2", "3"]] }}
          seen={read({ correct: 1 }, 5)}
          onClose={nothing}
          onImported={nothing}
        />
      ),
      {
        "exams.read": ({ mapping }: { mapping: Record<string, number> }) =>
          read(mapping, 7),
        "exams.import": () => ({ written: 7, left: 0 }),
      }
    );
    await screen.findByText(/5 sonuç okundu/, {}, LONG);
    bench.hold("exams.read");
    await pick(/Doğru sayısı/, "Net");
    // The choice stands at once; the step waits for what it reads.
    expect(
      screen.getByRole("combobox", { name: /Doğru sayısı/ }).textContent
    ).toContain("Net");
    expect(closedBy("İleri")).toBe(READING);
    await bench.release("exams.read");
    await press("İleri");
    await press("Sonuçları al");
    expect(bench.asked("exams.import")).toMatchObject([
      { mapping: { correct: 2 } },
    ]);
  });
});

it("Gider dağıt: a reading picked for one meter is not another's", async () => {
  const bench = await openBench(() => <SharePage />, {
    "allocation.expenses": list(
      {
        id: "x1",
        date: "2026-12-01",
        category: "Su",
        description: "Su",
        party: null,
        amount: 1000,
        key: "k-water",
      },
      {
        id: "x2",
        date: "2026-12-01",
        category: "Yakıt",
        description: "Yakıt",
        party: null,
        amount: 2000,
        key: "k-heat",
      }
    ),
    "allocation.key:list": list(
      named("k-water", { meter: "water" }),
      named("k-heat", { meter: "heat" })
    ),
    "allocation.meter.rounds": ({ kind }: { kind: string }) =>
      kind === "water"
        ? [
            { to: "2026-12-10", from: "2026-11-10" },
            { to: "2026-11-10", from: "2026-10-10" },
          ]
        : [{ to: "2026-12-15", from: "2026-11-15" }],
    "allocation.run.preview": () => ({
      token: "t",
      total: 0,
      lines: [],
      runs: 1,
    }),
  });
  const ticks = await screen.findAllByRole("checkbox", {}, LONG);
  fireEvent.click(ticks.at(-2) as HTMLElement);
  await press("İleri");
  await pick("Hangi okuma", "10.11.2026");
  fireEvent.click(button("Geri", screen.getByTestId("share")));
  await settle();
  fireEvent.click(screen.getAllByRole("checkbox").at(-2) as HTMLElement);
  fireEvent.click(screen.getAllByRole("checkbox").at(-1) as HTMLElement);
  await press("İleri");
  await press("İleri");
  expect(bench.asked("allocation.run.preview")).toMatchObject([
    { expenses: ["x2"], round: "2026-12-15" },
  ]);
});

/** A page of a group, and a button that asks it for the other one. */
const Moving = ({
  children,
}: {
  readonly children: (group: string) => ReactElement;
}): ReactElement => {
  const [group, setGroup] = useState("Papatya");
  return (
    <>
      <button type="button" onClick={() => setGroup("Lale")}>
        Öteki sınıf
      </button>
      {children(group)}
    </>
  );
};

describe("a grid is only of the group it names", () => {
  const groups = [named("Papatya"), named("Lale")];
  const childOf = (group: string): string =>
    group === "Papatya" ? "Ada" : "Can";

  it("Günlük kayıt: the last class's children are gone at once", async () => {
    const bench = await openBench(
      () => <Moving>{(group) => <LogbookPage group={group} />}</Moving>,
      {
        "logbook.groups": () =>
          groups.map((group) => ({ ...group, people: 1, written: 0 })),
        "logbook.sheet": ({ group }: { group: string }) => ({
          group,
          name: group,
          kinds: [{ value: "meal", label: "Yemek" }],
          people: [
            {
              contact: childOf(group),
              name: childOf(group),
              isAbsent: false,
              entries: {},
              summaryAt: null,
            },
          ],
        }),
      }
    );
    await screen.findByText("Ada", {}, LONG);
    bench.hold("logbook.sheet");
    await press("Öteki sınıf");
    expect(screen.queryByText("Ada")).toBeNull();
    await bench.release("logbook.sheet");
    expect(screen.getByText("Can")).toBeTruthy();
  });

  it("Not gir: the last group's people are gone at once", async () => {
    const bench = await openBench(
      () => <Moving>{(group) => <MarksPage group={group} />}</Moving>,
      {
        "assessment.sheet": ({ group }: { group: string }) => ({
          templates: [named("Karne")],
          groups: groups.map((each) => ({ ...each, hasLevel: false })),
          periods: [named("Güz", { isClosed: false })],
          template: "Karne",
          group,
          period: "Güz",
          rubrics: [
            {
              scale: { min: 1, max: 5, passing: 3 },
              criteria: [{ code: "c1", label: "Dinleme", weight: 1 }],
            },
          ],
          people: [
            {
              contact: childOf(group),
              name: childOf(group),
              version: null,
              evaluation: null,
              rubric: 0,
              scores: {},
              result: null,
              comment: "",
            },
          ],
        }),
      }
    );
    await screen.findByText("Ada", {}, LONG);
    bench.hold("assessment.sheet");
    await press("Öteki sınıf");
    expect(screen.queryByText("Ada")).toBeNull();
    await bench.release("assessment.sheet");
    expect(screen.getByText("Can")).toBeTruthy();
  });
});

it("Ekstre yükle: the lines are taken in by the columns as they were last said", async () => {
  const bench = await openBench(() => <BankPage />, {
    "treasury.statement.lines": list(),
    "treasury.account:list": list(named("Banka", { kind: "bank" })),
    "transfer:read-sheet": () => ({
      fileName: "ekstre.xlsx",
      sheets: [{ name: "a", rows: [] }],
    }),
    "treasury.statement.read": ({ mapping }: { mapping?: object }) => ({
      headers: ["Tutar", "Bakiye"],
      fields: [{ key: "amount", label: "Tutar sütunu", isRequired: true }],
      mapping: mapping ?? { amount: 0 },
      isRemembered: false,
      count: 1,
      known: 0,
      from: "2026-12-01",
      to: "2026-12-01",
      issues: [],
    }),
    "treasury.statement.add": () => ({ id: null, added: 1, known: 0 }),
  });
  fireEvent.click(
    await screen.findByRole("button", { name: "Ekstre yükle" }, LONG)
  );
  await screen.findByRole("combobox", { name: /Tutar sütunu/ }, LONG);
  bench.hold("treasury.statement.read");
  await pick(/Tutar sütunu/, "Bakiye");
  // The choice stands at once; the lines wait for what it reads.
  expect(
    screen.getByRole("combobox", { name: /Tutar sütunu/ }).textContent
  ).toContain("Bakiye");
  expect(closedBy("Satırları al")).toBe(READING);
  await bench.release("treasury.statement.read");
  await press("Satırları al");
  expect(bench.asked("treasury.statement.add")).toMatchObject([
    { mapping: { amount: 1 } },
  ]);
});

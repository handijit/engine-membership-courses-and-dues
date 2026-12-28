// A read the engine refuses is told by a sentence or, worse, by an empty list, and a form that waits
// for it stays closed for ever: every screen and form is opened over a filled file, and the engine
// must answer all they ask for.
import { todayIso } from "@handijitcom/app-kit";
import { useNavigation } from "@handijitcom/app-kit/react";
import type { Route } from "@handijitcom/engine-membership-courses-and-dues/react";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import type { TestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { act } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { expect, it, onTestFinished, vi } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import { AbsenceDialog, CoverDialog } from "../../lib/react/dialogs/absence";
import type { Absence } from "../../lib/react/dialogs/absence";
import {
  CertificateDialog,
  LevelsDialog,
} from "../../lib/react/dialogs/assessment";
import { BoardMemberDialog } from "../../lib/react/dialogs/board";
import { BondDialog } from "../../lib/react/dialogs/bond";
import {
  ChargeDialog,
  CollectFor,
  CollectFrom,
  DepositDialog,
} from "../../lib/react/dialogs/collect";
import { CancelDialog, UnitsDialog } from "../../lib/react/dialogs/enrollment";
import {
  BulkIssueDialog,
  IssueDialog,
} from "../../lib/react/dialogs/equipment";
import { ResultDialog } from "../../lib/react/dialogs/exam";
import {
  AssignDialog,
  PlanHistoryDialog,
} from "../../lib/react/dialogs/facility";
import { ArrivalDialog, PickupDialog } from "../../lib/react/dialogs/handover";
import { HolderDialog, UnitMoveDialog } from "../../lib/react/dialogs/holder";
import { InvoiceDialog, PaymentDialog } from "../../lib/react/dialogs/ledger";
import {
  LessonDialog,
  SeriesDialog,
  SessionDialog,
  SheetDialog,
} from "../../lib/react/dialogs/lesson";
import {
  CostDialog,
  PlayerDialog,
  SquadDialog,
} from "../../lib/react/dialogs/match";
import { MemberDialog } from "../../lib/react/dialogs/member";
import { MergeDialog } from "../../lib/react/dialogs/person";
import { PassengerDialog } from "../../lib/react/dialogs/route";
import { LegalDialog } from "../../lib/react/legal";
import { openBench } from "../support/bench";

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

type Row = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly name: string;
};

const nothing = (): void => undefined;
const does = (): Promise<void> => Promise.resolve();
type To = {
  readonly view: string;
  readonly id?: string;
  readonly tab?: string;
};
/** Every tab a screen has (`routes.ts`). */
const TABS: Readonly<Record<string, readonly string[]>> = {
  people: ["active", "debtors", "missing", "passive", "all", "document-kinds"],
  units: ["debtors", "rented", "empty", "all"],
  groups: ["open", "planned", "closed", "all", "periods", "levels"],
  enrollments: ["active", "ending", "low", "frozen", "over", "all", "rules"],
  leads: ["new", "contacted", "trial", "lost", "all", "queue", "rules"],
  attendance: ["today", "unclosed", "all", "makeups", "rules"],
  flow: [
    "expected",
    "late",
    "arrived",
    "picked_up",
    "absent",
    "routes",
    "rules",
  ],
  equipment: ["out", "collect", "all", "items"],
  matches: ["planned", "played", "all"],
  facility: ["open", "assigned", "closed", "all", "due", "plans", "kinds"],
  contracts: ["active", "ending", "ended", "all"],
  meetings: ["planned", "done", "resolutions", "rules"],
  exams: ["current", "all", "rules"],
  assessment: ["cards", "certificates", "templates"],
  gate: ["desk", "today", "refused", "all", "rules"],
  visitors: ["inside", "today", "all"],
  dues: ["due", "overdue", "all", "families", "legal", "rules"],
  invoices: ["drafts", "missing", "all"],
  bank: ["waiting", "matched", "ignored", "all"],
  cash: [
    "expenses",
    "unshared",
    "shared",
    "deposits",
    "funds",
    "days",
    "accounts",
    "categories",
    "keys",
  ],
  services: ["active", "all", "discounts", "items"],
  staff: ["active", "left", "all", "absences", "skills", "earnings", "rules"],
};
const PLAIN = [
  "today",
  "schedule",
  "sheet",
  "enroll",
  "logbook",
  "marks",
  "dues-run",
  "late",
  "day-end",
  "share",
  "meters",
  "budget",
  "levy",
  "earnings",
  "reports",
  "term",
];
/** The pages of a record: the list its ids are of, and its tabs. */
const PAGES: Readonly<Record<string, readonly [string, ...string[]]>> = {
  person: [
    "party.contact",
    "summary",
    "groups",
    "account",
    "documents",
    "exams",
    "assessment",
    "equipment",
    "bonds",
    "enrollments",
    "units",
  ],
  enrollment: ["enrollment.enrollment"],
  unit: [
    "units.unit",
    "summary",
    "people",
    "account",
    "dues",
    "meters",
    "faults",
  ],
  group: ["program.group", "members", "lessons", "summary"],
  route: ["routes.route", "day", "passengers", "stops"],
  fault: ["facility.request"],
  contract: ["contracts.contract", "summary", "payments", "files"],
  meeting: ["board.meeting", "summary", "agenda", "resolutions", "members"],
  "attendance-roll": ["board.meeting"],
  match: ["match.match", "squad", "costs", "summary"],
  exam: ["exams.exam", "results", "topics", "study", "guidance"],
  "exam-questions": ["exams.exam"],
  account: ["party.account"],
  invoice: ["billing.invoice"],
  fund: ["fund.fund"],
  service: ["catalog.service"],
};

/** What a site has not: its screens, then its forms. */
const NOT_OF_A_SITE: ReadonlySet<string> = new Set([
  ..."groups leads attendance flow equipment matches exams assessment gate schedule sheet logbook marks earnings term".split(
    " "
  ),
  ..."absence cover certificate levels issue bulkIssue result arrival pickup lesson series session sheet cost player squad member memberOf passenger".split(
    " "
  ),
]);

/** What `endEach` finds something to do to: one that is refused since would go unwalked. */
const ENDED_IN_A_COURSE =
  "enrollment.cancel enrollment.cancel.reverse enrollment.takeBack billing.invoice.issue billing.invoice.cancel billing.invoice.return billing.charge.reverse billing.collect.reverse treasury.expense.reverse treasury.deposit.refund treasury.deposit.reverse facility.cancel facility.close facility.reopen contracts.terminate board.resolution.cancel board.cancel schedule.session.cancel schedule.series.end equipment.return equipment.issue.reverse gate.pass.reverse handover.takeBack routes.change.reverse leads.advance messaging.task.cancel match.match:save program.group:save party.contact:save catalog.service:save".split(
    " "
  );
const ENDED_ON_A_SITE =
  "allocation.run.reverse enrollment.cancel enrollment.cancel.reverse billing.invoice.issue billing.invoice.cancel billing.charge.reverse billing.collect.reverse treasury.expense.reverse facility.cancel facility.close facility.reopen contracts.terminate board.resolution.cancel board.cancel party.contact:save catalog.service:save".split(
    " "
  );

/**
 * Cancels, closes or takes back one of everything the sample has: what was done, and the pages of
 * the records it was done to.
 */
const endEach = (
  world: TestWorld
): { readonly done: readonly string[]; readonly pages: readonly To[] } => {
  const done: string[] = [];
  const pages: To[] = [];
  const used = new Set<string>();
  const reason = "Yanlış yazıldı";
  const on = todayIso();
  /** Does it to the first record that allows it and has had nothing done to it yet. */
  const end = (
    channel: string,
    ids: string,
    input: (id: string, row: Row) => unknown,
    ...shownOn: readonly (readonly [view: string, column: string])[]
  ): void => {
    const row = world.read<Row>(ids).find((each) => {
      if (used.has(each.id)) return false;
      try {
        world.call(channel, input(each.id, each));
        return true;
      } catch {
        return false;
      }
    });
    if (row === undefined) return;
    used.add(row.id);
    done.push(channel);
    for (const [view, column] of shownOn) {
      const [, ...tabs] = PAGES[view] ?? [""];
      const id = String(row[column]);
      pages.push(
        ...(tabs.length === 0
          ? [{ view, id }]
          : tabs.map((tab) => ({ view, id, tab })))
      );
    }
  };
  // Before its shares are invoiced.
  end("allocation.run.reverse", "SELECT * FROM costallocation_run", (run) => ({
    runs: [run],
    reason,
  }));
  const enrolled =
    "SELECT * FROM membership_enrollment WHERE deleted_at IS NULL";
  const ofEnrollment = [
    ["enrollment", "id"],
    ["person", "contact_id"],
    ["account", "account_id"],
  ] as const;
  const cancel = (enrollment: string) => ({
    enrollment,
    on,
    payout: "credit_left",
    reason,
  });
  end("enrollment.cancel", enrolled, cancel, ...ofEnrollment);
  end(
    "enrollment.cancel.reverse",
    enrolled,
    (enrollment) => {
      world.call("enrollment.cancel", cancel(enrollment));
      return { enrollment, reason };
    },
    ...ofEnrollment
  );
  end(
    "enrollment.takeBack",
    enrolled,
    (id) => ({ enrollments: [id] }),
    ["person", "contact_id"],
    ["account", "account_id"]
  );
  const accruals =
    "SELECT * FROM billingschedule_accrual WHERE side = 'debit' ORDER BY id DESC";
  const invoiced = (
    channel: string,
    input: (invoice: Row) => unknown
  ): void => {
    let invoice = "";
    end(
      channel,
      accruals,
      (id, row) => {
        const draft = world.call<Row>("billing.invoice.draft", {
          account: row["account_id"],
          accruals: [id],
        });
        invoice = draft.id;
        return input(draft);
      },
      ["account", "account_id"]
    );
    if (invoice !== "") pages.push({ view: "invoice", id: invoice });
  };
  const issued = ({ id, version }: Row): object => ({ invoice: id, version });
  invoiced("billing.invoice.issue", issued);
  invoiced("billing.invoice.cancel", (draft) => {
    world.call("billing.invoice.issue", issued(draft));
    return { invoice: draft.id };
  });
  // What was invoiced and then cancelled is given back with an invoice of its own.
  end(
    "billing.invoice.return",
    enrolled,
    (enrollment, row) => {
      const draft = world.call<Row>("billing.invoice.draft", {
        account: row["account_id"],
        accruals: world
          .read<Row>(
            "SELECT id FROM billingschedule_accrual WHERE source_id = ?",
            enrollment
          )
          .map(({ id }) => id),
      });
      world.call("billing.invoice.issue", issued(draft));
      world.call("enrollment.cancel", cancel(enrollment));
      pages.push({ view: "invoice", id: draft.id });
      return { invoice: draft.id };
    },
    ...ofEnrollment
  );
  end(
    "billing.charge.reverse",
    "SELECT * FROM party_account",
    (account) => {
      const [item] = world.read<Row>(
        "SELECT id FROM billingschedule_revenue_item"
      );
      world.call("billing.charge", {
        account,
        item: item?.id,
        amount: 10_000,
        dueOn: on,
      });
      const [accrual] = world.read<Row>(
        "SELECT id FROM billingschedule_accrual WHERE account_id = ? ORDER BY id DESC",
        account
      );
      return { accrual: accrual?.id, reason };
    },
    ["account", "id"]
  );
  end(
    "billing.collect.reverse",
    "SELECT * FROM treasury_movement WHERE party_account_id IS NOT NULL",
    (movement) => ({ movement, reason }),
    ["account", "party_account_id"]
  );
  end(
    "treasury.expense.reverse",
    "SELECT * FROM treasury_movement WHERE amount < 0",
    (expense) => ({ expense, reason })
  );
  end("treasury.deposit.refund", "SELECT * FROM treasury_deposit", (id) => ({
    deposit: id,
    amount: 10_000,
    method: "cash",
    note: "",
  }));
  end(
    "treasury.deposit.reverse",
    "SELECT * FROM treasury_deposit_event ORDER BY id DESC",
    (event) => ({ event, reason })
  );
  const faults = "SELECT * FROM workorder_work_order";
  for (const [channel, given] of [
    ["facility.cancel", { reason }],
    ["facility.close", { workDone: "Onarıldı" }],
    ["facility.reopen", { reason }],
  ] as const)
    end(channel, faults, (fault) => ({ fault, ...given }), ["fault", "id"]);
  end(
    "contracts.terminate",
    "SELECT * FROM contract_contract",
    (contract) => ({ contract, on, reason }),
    ["contract", "id"],
    ["account", "account_id"]
  );
  const meetings = "SELECT * FROM membership_meeting";
  end(
    "board.resolution.cancel",
    "SELECT * FROM membership_resolution",
    (resolution) => ({ resolution, reason }),
    ["meeting", "meeting_id"]
  );
  end(
    "board.cancel",
    meetings,
    (meeting) => ({ meeting }),
    ["meeting", "id"],
    ["attendance-roll", "id"]
  );
  end(
    "schedule.session.cancel",
    "SELECT * FROM scheduling_session WHERE status <> 'done'",
    (session) => ({ session, reason }),
    ["lesson", "id"],
    ["group", "group_id"]
  );
  end(
    "schedule.series.end",
    "SELECT * FROM scheduling_series",
    (_id, row) => ({ group: row["group_id"], from: on }),
    ["group", "group_id"]
  );
  for (const [channel, given] of [
    ["equipment.return", { qty: 1 }],
    ["equipment.issue.reverse", null],
  ] as const)
    end(
      channel,
      "SELECT * FROM membership_issue",
      (issue) => (given === null ? { issues: [issue] } : { issue, ...given }),
      ["person", "contact_id"]
    );
  end(
    "gate.pass.reverse",
    "SELECT * FROM entrycontrol_pass",
    (pass) => ({ pass, reason }),
    ["person", "subject_id"]
  );
  end(
    "handover.takeBack",
    "SELECT * FROM membership_pickup ORDER BY id DESC",
    (_id, row) => ({ contact: row["contact_id"] }),
    ["person", "contact_id"]
  );
  end(
    "routes.change.reverse",
    "SELECT * FROM route_change",
    (change) => ({ change }),
    ["person", "contact_id"]
  );
  end("leads.advance", "SELECT * FROM opportunity_opportunity", (lead) => ({
    lead,
    stage: "lost",
    lostReason: "price",
  }));
  end(
    "messaging.task.cancel",
    "SELECT * FROM reminder_task",
    (id, row) => ({ id, version: row["version"], note: reason }),
    ["person", "target_id"]
  );
  // A state picked on the record itself.
  for (const [channel, table, view, field, state] of [
    ["match.match", "membership_match", "match", "status", "cancelled"],
    ["program.group", "membership_group", "group", "status", "closed"],
    ["party.contact", "party_contact", "person", "status", "passive"],
    ["catalog.service", "membership_service", "service", "active", false],
  ] as const)
    end(
      `${channel}:save`,
      `SELECT * FROM ${table} WHERE deleted_at IS NULL`,
      (id, row) => ({
        id,
        version: row["version"],
        [field]: state,
      }),
      [view, "id"]
    );
  return { done, pages };
};

it.each(["course", "site"])(
  "every screen and form of a %s is answered by the engine",
  { timeout: 170_000 },
  async (kind) => {
    // A working day: on an official holiday the sample's school service does not run.
    vi.useFakeTimers({
      toFake: ["Date"],
      now: Date.parse("2026-12-22T09:00:00Z"),
    });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const world = createTestWorld({
      program: PROGRAM,
      sector: { sample: SAMPLE },
    });
    world.call("core.setup.apply", { kind });
    world.call("sample.load");
    /** The rows of a list; none of a part this kind of business has not. */
    const list = (channel: string): readonly Row[] => {
      try {
        return world.call<{ rows: readonly Row[] }>(`${channel}:list`, {
          limit: 50,
        }).rows;
      } catch (error) {
        if ((error as Error).message.includes("kapalı")) return [];
        throw error;
      }
    };
    const NONE: Row = { id: "", name: "" };
    const one = (channel: string): Row => list(channel)[0] ?? NONE;
    const [ada, group, account, match, enrolled, period, route, plan] = [
      "party.contact",
      "program.group",
      "party.account",
      "match.match",
      "enrollment.enrollment",
      "program.period",
      "routes.route",
      "facility.plan",
    ].map(one) as [Row, Row, Row, Row, Row, Row, Row, Row];
    const payment = world.read<{ id: string }>(
      "SELECT id FROM treasury_movement WHERE party_account_id IS NOT NULL LIMIT 1"
    )[0];
    const absence =
      kind === "site"
        ? undefined
        : world.call<readonly Absence[]>("schedule.absence.list", {})[0];
    const base = { onClose: nothing, onSaved: nothing };
    /** The forms, each with the row it cannot be opened without. */
    const forms: Readonly<
      Record<
        string,
        readonly [{ readonly id: string } | undefined, () => ReactElement]
      >
    > = {
      cover: [
        absence,
        () => <CoverDialog absence={absence as Absence} {...base} />,
      ],
      absence: [ada, () => <AbsenceDialog absence={null} {...base} />],
      certificate: [ada, () => <CertificateDialog person={ada} {...base} />],
      levels: [
        period.id === "" ? undefined : group,
        () => (
          <LevelsDialog
            group={group.id}
            period={period.id}
            onClose={nothing}
            onMoved={nothing}
          />
        ),
      ],
      boardMember: [ada, () => <BoardMemberDialog meeting="m" {...base} />],
      bond: [ada, () => <BondDialog person={ada} {...base} />],
      charge: [account, () => <ChargeDialog account={account} {...base} />],
      collectFor: [
        account,
        () => (
          <CollectFor
            account={account}
            onClose={nothing}
            onCollected={nothing}
          />
        ),
      ],
      collectFrom: [
        account,
        () => <CollectFrom onClose={nothing} onCollected={nothing} />,
      ],
      deposit: [account, () => <DepositDialog {...base} />],
      cancel: [
        enrolled,
        () => <CancelDialog enrollment={enrolled} {...base} />,
      ],
      units: [ada, () => <UnitsDialog {...base} />],
      issue: [ada, () => <IssueDialog {...base} />],
      bulkIssue: [ada, () => <BulkIssueDialog {...base} />],
      result: [ada, () => <ResultDialog exam="x" sections={[]} {...base} />],
      assign: [
        ada,
        () => <AssignDialog fault="f" staff={null} vendor="" {...base} />,
      ],
      history: [
        plan,
        () => (
          <PlanHistoryDialog
            plan={plan}
            onClose={nothing}
            onChanged={nothing}
          />
        ),
      ],
      arrival: [ada, () => <ArrivalDialog {...base} />],
      pickup: [ada, () => <PickupDialog person={ada} {...base} />],
      invoice: [
        account,
        () => (
          <InvoiceDialog account={account} onClose={nothing} onMade={nothing} />
        ),
      ],
      payment: [
        payment,
        () => (
          <PaymentDialog
            movement={payment?.id ?? ""}
            onClose={nothing}
            onChanged={nothing}
          />
        ),
      ],
      lesson: [
        ada,
        () => (
          <LessonDialog
            title="Ders"
            submitLabel="Seç"
            onSubmit={does}
            onClose={nothing}
          />
        ),
      ],
      series: [ada, () => <SeriesDialog {...base} />],
      session: [ada, () => <SessionDialog lesson={null} {...base} />],
      sheet: [
        ada,
        () => (
          <SheetDialog
            title="Föy"
            submitLabel="Yazdır"
            onSubmit={does}
            onClose={nothing}
          />
        ),
      ],
      cost: [match, () => <CostDialog match={match.id} {...base} />],
      player: [match, () => <PlayerDialog match={match.id} {...base} />],
      squad: [match, () => <SquadDialog match={match.id} {...base} />],
      member: [
        ada,
        () => <MemberDialog person={ada} from={null} to={null} {...base} />,
      ],
      memberOf: [
        group,
        () => <MemberDialog person={null} from={null} to={group} {...base} />,
      ],
      merge: [
        ada,
        () => (
          <MergeDialog
            keep={ada}
            phone={null}
            onClose={nothing}
            onMerged={nothing}
          />
        ),
      ],
      passenger: [
        route,
        () => (
          <PassengerDialog
            route={route.id}
            stops={[]}
            passenger={null}
            {...base}
          />
        ),
      ],
      holder: [
        ada,
        () => <HolderDialog unit={ada} role="owner" current={null} {...base} />,
      ],
      unitMove: [
        ada,
        () => <UnitMoveDialog unit={ada} people={[]} {...base} />,
      ],
      legal: [account, () => <LegalDialog account={account} {...base} />],
    };
    let navigate: (route: Route) => void = nothing;
    const Bench = ({ form }: { readonly form: string }): ReactNode => {
      navigate = useNavigation<Route>().navigate;
      return forms[form]?.[1]();
    };
    const bench = await openBench((id = "") => <Bench form={id} />, {}, [], {
      program: PROGRAM,
      world,
    });
    await bench.idle();

    const routes: readonly To[] = [
      ...PLAIN.map((view) => ({ view })),
      ...Object.entries(TABS).flatMap(([view, tabs]) =>
        tabs.map((tab) => ({ view, tab }))
      ),
      ...Object.entries(PAGES).flatMap(([view, [channel, ...tabs]]) =>
        list(channel)
          .slice(0, 1)
          .flatMap(({ id }) =>
            tabs.length === 0
              ? [{ view, id }]
              : tabs.map((tab) => ({ view, id, tab }))
          )
      ),
      ...Object.entries(forms).flatMap(([id, [needs]]) =>
        needs === undefined || needs.id === ""
          ? []
          : [{ view: "sector:bench", id }]
      ),
    ];

    const refused: string[] = [];
    bench.refused();
    const walk = async (all: readonly To[]): Promise<number> => {
      const own = all.filter(
        ({ view, id }) =>
          kind !== "site" ||
          !NOT_OF_A_SITE.has(view === "sector:bench" ? String(id) : view)
      );
      for (const to of own) {
        act(() => navigate(to as Route));
        await bench.idle();
        refused.push(
          ...bench.refused().map((why) => `${JSON.stringify(to)} ${why}`)
        );
      }
      return own.length;
    };
    expect(await walk(routes)).toBeGreaterThan(kind === "site" ? 80 : 190);
    expect(refused).toEqual([]);

    // Whatever became of a record its page opens, and the lists it is on.
    const { done, pages } = endEach(world);
    expect(done).toEqual(kind === "site" ? ENDED_ON_A_SITE : ENDED_IN_A_COURSE);
    await walk([...routes.filter(({ view }) => view in TABS), ...pages]);
    expect(refused).toEqual([]);
  }
);

import { companyVatRate } from "@handijitcom/app-kit";
import type { Kurus, Pct2 } from "@handijitcom/decimal";
import { mergePermissions } from "@handijitcom/access";
import { readCompany } from "@handijitcom/data/sqlite";
import type { TableDefinition } from "@handijitcom/data";
import type { DataContext } from "@handijitcom/data/sqlite";
import { createAssessmentService } from "@handijitcom/domain-assessment/sqlite";
import { createAssetService } from "@handijitcom/domain-asset/sqlite";
import type { AssetService } from "@handijitcom/domain-asset/sqlite";
import { createAttachmentStore } from "@handijitcom/domain-attachment/sqlite";
import { BILLING_SCHEDULE_MOVEMENT_KINDS } from "@handijitcom/domain-billing-schedule";
import { createBillingScheduleService } from "@handijitcom/domain-billing-schedule/sqlite";
import type { BillingScheduleService } from "@handijitcom/domain-billing-schedule/sqlite";
import {
  CASE_FILE_PERMISSIONS,
  CASE_FILE_TYPE,
  CASE_FILE_WORKFLOW,
} from "@handijitcom/domain-case-file";
import { createCaseFileService } from "@handijitcom/domain-case-file/sqlite";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import {
  COMMERCIAL_DOCUMENT_TABLES,
  createCommercialDocumentService,
  createSalesInvoices,
} from "@handijitcom/domain-commercial-document/sqlite";
import { createCommissionService } from "@handijitcom/domain-commission/sqlite";
import { createContractService } from "@handijitcom/domain-contract/sqlite";
import { createBudgetService } from "@handijitcom/domain-budget/sqlite";
import { createCostAllocationService } from "@handijitcom/domain-cost-allocation/sqlite";
import { createDynamicFormService } from "@handijitcom/domain-dynamic-form/sqlite";
import { createEmployeeService } from "@handijitcom/domain-employee/sqlite";
import type { EmployeeService } from "@handijitcom/domain-employee/sqlite";
import { createEntitlementService } from "@handijitcom/domain-entitlement/sqlite";
import { createEntryControlService } from "@handijitcom/domain-entry-control/sqlite";
import { createExamAnalysisService } from "@handijitcom/domain-exam-analysis/sqlite";
import { createOpportunityService } from "@handijitcom/domain-opportunity/sqlite";
import type { Account, AccountId, Contact } from "@handijitcom/domain-party";
import type { SessionId } from "@handijitcom/domain-treasury";
import { createPartyStore } from "@handijitcom/domain-party/sqlite";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import { createProductService } from "@handijitcom/domain-product/sqlite";
import { createPromotionService } from "@handijitcom/domain-promotion/sqlite";
import { createTaskService } from "@handijitcom/domain-reminder";
import type { TaskService } from "@handijitcom/domain-reminder";
import {
  createFollowupService,
  createSqliteReminderStore,
} from "@handijitcom/domain-reminder/sqlite";
import { createRouteService } from "@handijitcom/domain-route/sqlite";
import { createSchedulingService } from "@handijitcom/domain-scheduling/sqlite";
import { createStockService } from "@handijitcom/domain-stock/sqlite";
import {
  createTreasuryService,
  TREASURY_TABLES,
} from "@handijitcom/domain-treasury/sqlite";
import type { TreasuryService } from "@handijitcom/domain-treasury/sqlite";
import { holidaysOn } from "@handijitcom/tr-codes";
import {
  compileWorkOrderWorkflows,
  WORK_ORDER_PERMISSIONS,
  WORK_ORDER_TYPE,
} from "@handijitcom/domain-work-order";
import { createWorkOrderService } from "@handijitcom/domain-work-order/sqlite";
import type {
  CompanyClock,
  EngineContext,
  SettingStore,
} from "@handijitcom/engine-kit/sqlite";
import {
  ASSET_WORDS,
  DISCOUNT_FACTS,
  EARNING_TEXTS,
  PARTY_WORDS,
  TREASURY_WORDS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { createMatchingService } from "@handijitcom/matching/sqlite";
import { WORKFLOW_PERMISSIONS } from "@handijitcom/workflow";
import { createWorkflowService } from "@handijitcom/workflow/sqlite";

import type { MembershipHooks } from "./hooks";
import { pastLocks } from "./locks";
import {
  createCardMove,
  mergePeople,
  moveReferences,
  referencesTo,
} from "./merge";
import { withLivingNames } from "./names";
import { MEMBERSHIP_TABLES } from "./schema";

/** Who a file's steps are written by: a program has no users, and the flow's ledger wants a name. */
const PROGRAM_ACTOR = "program";
/** The till's count is asked about once it is this far off (1.000,00 TL). */
const LARGE_DIFFERENCE = 100_000 as Kurus;

const CONTACT_TYPE = "party.contact";
/** Whom a charge written by hand is for (`whose.ts`). */
const CHARGED_PERSON = {
  table: "billingschedule_accrual",
  column: "source_id",
};
const ACCOUNT_TYPE = "party.account";
const SERVICE_TYPE = "membership.service";

const ACCOUNT_REFERENCES = [
  ...referencesTo(MEMBERSHIP_TABLES, "party_account"),
  // A deposit is held for an account without standing on it.
  { table: "treasury_deposit", column: "source_id" },
];

/** What is settled against a bank statement's lines: the treasury's live movements. */
const SETTLED_SQL = `SELECT statement_line_id AS line_id, amount FROM treasury_movement
  WHERE statement_line_id IS NOT NULL AND deleted_at IS NULL
    AND reversed_by IS NULL AND reversal_of IS NULL`;

/** The domain packages' services of one open file. */
type MembershipServices = {
  readonly party: PartyStore;
  readonly treasury: TreasuryService;
  /** Opens a till's last closed day again: the one write that passes the closed day's lock. */
  readonly reopenDay: (session: string, reason: string) => void;
  readonly billingSchedule: BillingScheduleService;
  readonly contracts: ReturnType<typeof createContractService>;
  readonly invoices: ReturnType<typeof createSalesInvoices>;
  readonly documents: ReturnType<typeof createCommercialDocumentService>;
  readonly employee: EmployeeService;
  readonly assets: AssetService;
  readonly attachments: ReturnType<typeof createAttachmentStore>;
  readonly entitlements: ReturnType<typeof createEntitlementService>;
  readonly promotions: ReturnType<typeof createPromotionService>;
  readonly tasks: TaskService;
  /** An application's file and its stages; the modules over them come with their parts. */
  readonly caseFiles: ReturnType<typeof createCaseFileService>;
  readonly workflow: ReturnType<typeof createWorkflowService>;
  readonly scheduling: ReturnType<typeof createSchedulingService>;
  readonly opportunities: ReturnType<typeof createOpportunityService>;
  readonly matching: ReturnType<typeof createMatchingService>;
  readonly assessments: ReturnType<typeof createAssessmentService>;
  readonly exams: ReturnType<typeof createExamAnalysisService>;
  readonly commissions: ReturnType<typeof createCommissionService>;
  readonly routes: ReturnType<typeof createRouteService>;
  readonly products: ReturnType<typeof createProductService>;
  readonly stock: ReturnType<typeof createStockService>;
  readonly workOrders: ReturnType<typeof createWorkOrderService>;
  readonly costs: ReturnType<typeof createCostAllocationService>;
  readonly budgets: ReturnType<typeof createBudgetService>;
};

/** Those of a lesson's list who take no seat in it. */
const SEATLESS: ReadonlySet<string> = new Set([
  "waiting",
  "offer_expired",
  "cancelled_on_time",
  "cancelled_late",
  "excused",
  "sick",
]);

/**
 * The seats of a lesson that are taken: its group's people of that day but those who said they
 * will not come, and its guests. `except` is the one a seat is asked for.
 */
const seatsOf = (
  data: DataContext,
  session: string,
  rows: readonly { readonly contactId: string; readonly status: string }[],
  except: string | null
): number => {
  const seated = new Set(
    (
      data.db
        .prepare(
          `SELECT m.contact_id AS id FROM scheduling_session s JOIN membership_group_member m ON m.group_id = s.group_id
           WHERE s.id = ? AND m.deleted_at IS NULL AND m.makeup = 0 AND m.starts_on <= substr(s.starts_at, 1, 10)
             AND (m.ends_on IS NULL OR m.ends_on >= substr(s.starts_at, 1, 10))`
        )
        .all(session) as { id: string }[]
    ).map(({ id }) => id)
  );
  for (const { contactId, status } of rows)
    if (SEATLESS.has(status)) seated.delete(contactId);
    else seated.add(contactId);
  if (except !== null) seated.delete(except);
  return seated.size;
};

/** Makes the domain packages' services over the file, each told what the others need. */
const createServices = (
  { data, events }: EngineContext,
  {
    clock,
    hooks,
    sectorTables,
    settings,
    words,
  }: {
    readonly clock: CompanyClock;
    readonly hooks: MembershipHooks;
    /** The sector's own tables: their rows of a person move with the merged card. */
    readonly sectorTables: readonly TableDefinition[];
    readonly settings: SettingStore;
    /** The program's words, of the kind chosen at the first start. */
    readonly words: (key: string) => string;
  }
): MembershipServices => {
  const onEvent = events.emit;
  // Whose moments are business facts (a till's day, a file's stage): they read the company's
  // moment, which a sample moves to its past; every other row keeps the file's own stamp.
  const facts: DataContext = { ...data, now: clock.now };

  /** Every package in the chain that names a card: a module's package is added here with its tables. */
  const moveCard = createCardMove(() => ({
    subjects: [
      assessments,
      assets,
      attachments,
      caseFiles,
      commissions,
      contracts,
      employee,
      entitlements,
      entryControl,
      exams,
      followups,
      forms,
      matching,
      opportunities,
      products,
      promotions,
      routes,
      scheduling,
      stock,
      workOrders,
    ],
    accounts: [treasury, documents, billingSchedule],
  }));

  const treasuryOver = (context: DataContext): TreasuryService =>
    createTreasuryService(context, {
      ledger: () => party.ledger,
      onEvent,
      requireReversalReason: true,
      ask: { largeDifference: LARGE_DIFFERENCE },
      texts: TREASURY_WORDS,
    });
  const treasury = treasuryOver(facts);
  const store = createPartyStore(data, {
    cash: treasury.cashBridge,
    kinds: BILLING_SCHEDULE_MOVEMENT_KINDS,
    onEvent,
    texts: PARTY_WORDS,
    // Rows a merge writes: taken back, they are searched by what they say again.
    tables: [
      ...MEMBERSHIP_TABLES,
      ...sectorTables,
      ...Object.values(COMMERCIAL_DOCUMENT_TABLES),
      ...Object.values(TREASURY_TABLES),
    ],
    isContactInUse: (contactId) =>
      hooks.inUse
        .map((check) => check(CONTACT_TYPE, contactId))
        .find((why) => why !== null) ?? null,
    onContactMerge: (from, to) => {
      moveCard(CONTACT_TYPE, from, to);
      const open = pastLocks(data);
      mergePeople(open, from, to);
      moveReferences(open, [CHARGED_PERSON], from, to);
      moveReferences(
        open,
        referencesTo(sectorTables, "party_contact"),
        from,
        to
      );
    },
    onAccountMerge: (from, to) => {
      moveCard(ACCOUNT_TYPE, from, to);
      moveReferences(data, ACCOUNT_REFERENCES, from, to);
    },
  });
  // The staff's cards stand on the contacts: they are made below and read on a rename.
  const party = withLivingNames(data, store, () => employee.staff);
  /** Whom an account is of: an account has its contact as long as it lives. */
  const contactOf = (accountId: string): Contact =>
    party.contacts.get(
      (party.accounts.get(accountId as AccountId) as Account).contactId
    ) as Contact;

  const billingSchedule = createBillingScheduleService(data, {
    ledger: party.ledger,
    onEvent,
  });
  const documents = createCommercialDocumentService(data, {
    ledger: () => party.ledger,
    partyOf: (accountId) => {
      const contact = contactOf(accountId);
      return { ...contact, phone: contact.phoneE164 };
    },
    // An invoice is the paper of a charge already on the account: it writes no second debt.
    unpostedTypes: [...SALES_INVOICE_TYPES, "proforma"],
    onEvent,
  });
  const followups = createFollowupService({ context: data, triggers: [] });
  const employee = createEmployeeService(data, {
    contacts: party.contacts,
    onEvent,
  });
  const products = createProductService(data, {
    companyRate: () => companyVatRate(settings) as Pct2 | null,
    onEvent,
  });
  const assets = createAssetService(data, { onEvent, texts: ASSET_WORDS });
  const attachments = createAttachmentStore(data);
  const stock = createStockService(data, { onEvent });
  const entitlements = createEntitlementService(data, { onEvent });
  const forms = createDynamicFormService(data, { onEvent });
  const promotions = createPromotionService(data, {
    facts: DISCOUNT_FACTS,
    onEvent,
  });
  const scheduling = createSchedulingService(data, {
    onEvent,
    // Read when the file is opened.
    offers: { minutes: settings.read("waitlist.offer_min") as number },
    seats: ({ id }, rows) => seatsOf(data, id, rows, hooks.seating.contact),
  });
  const commissions = createCommissionService(data, {
    texts: EARNING_TEXTS,
    // One removed after they taught is still paid for it, by name.
    staff: { get: (id) => employee.staff.get(id, { deleted: true }) },
    onEvent,
  });
  const contracts = createContractService(data);
  const assessments = createAssessmentService(data, { forms });
  const exams = createExamAnalysisService(data);
  const routes = createRouteService(data, {
    // An eve is worked until noon: the service runs.
    closedDay: (day) =>
      holidaysOn(day as never).find(({ halfDay }) => !halfDay)?.name ?? null,
  });
  const entryControl = createEntryControlService(data);
  const matching = createMatchingService(data, {
    accountType: "treasury.account",
    partyType: ACCOUNT_TYPE,
    settledSql: SETTLED_SQL,
  });
  // The flow is made last: the records that move by it read it on every call.
  const flow = (): typeof workflow => workflow;
  const workOrders = createWorkOrderService(data, {
    workflow: flow,
    party: party as never,
    today: clock.today,
  });
  const caseFiles = createCaseFileService(facts, {
    workflow: flow,
    attachments,
    actor: () => PROGRAM_ACTOR,
  });
  const opportunities = createOpportunityService(data, { caseFiles });
  const workflow: ReturnType<typeof createWorkflowService> =
    createWorkflowService(facts, {
      workflows: [CASE_FILE_WORKFLOW, ...compileWorkOrderWorkflows()],
      subjects: {
        [CASE_FILE_TYPE]: caseFiles.subject,
        ...workOrders.workflowParts.subjects,
      },
      requirements: workOrders.workflowParts.requirements,
      // Told of every subject's steps: a lead's are not a work order's.
      onTransition: (event) => {
        if (event.record.subjectType === WORK_ORDER_TYPE)
          workOrders.workflowParts.onTransition(event);
      },
      // No program has users (ORTAK): whoever is at the computer may do every step.
      permissions: { has: () => true },
      permissionRegistry: mergePermissions(
        WORKFLOW_PERMISSIONS,
        CASE_FILE_PERMISSIONS,
        WORK_ORDER_PERMISSIONS
      ),
    });
  return {
    party,
    treasury,
    reopenDay: (session, reason) => {
      treasuryOver(pastLocks(facts)).reopenSession(session as SessionId, {
        reason,
      });
    },
    billingSchedule,
    contracts,
    documents,
    invoices: createSalesInvoices(documents, {
      contactOf,
      company: () => readCompany(data),
      eInvoice: true,
      // The address and the tax number are on the payer's own card, a family's too.
      customer: {
        get name() {
          return words("person");
        },
        get of() {
          return words("person.gen");
        },
      },
    }),
    employee,
    assets,
    attachments,
    entitlements,
    promotions,
    caseFiles,
    workflow,
    scheduling,
    opportunities,
    matching,
    assessments,
    exams,
    commissions,
    routes,
    products,
    stock,
    workOrders,
    costs: createCostAllocationService(data),
    budgets: createBudgetService(data),
    tasks: createTaskService({
      store: createSqliteReminderStore({ context: data }),
      now: clock.now,
    }),
  };
};

export type { MembershipServices };
export {
  ACCOUNT_TYPE,
  CONTACT_TYPE,
  createServices,
  PROGRAM_ACTOR,
  SERVICE_TYPE,
};

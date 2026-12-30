import type { DataHost } from "@handijitcom/data/node";
import type { MembershipProgramDefinition } from "@handijitcom/engine-membership-courses-and-dues";
import {
  RECORDS,
  SETUP_KIND,
} from "@handijitcom/engine-membership-courses-and-dues";
import { createEngineDataHost } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  OperationTable,
  SamplePart,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { createAccounts } from "./account";
import { createAllocation } from "./allocation";
import { registerAllocationOutputs } from "./allocation-outputs";
import { createBudgets } from "./budget";
import { createBilling } from "./billing";
import { MEMBERSHIP_MIGRATION_CHAIN } from "./chain";
import { createAssessments } from "./assessment";
import { createAbsences } from "./absences";
import { createAttendance } from "./attendance";
import { createAttendanceBook } from "./attendance-book";
import { createCertificates } from "./certificates";
import { createCommission } from "./commission";
import { registerContracts } from "./contracts";
import { createDeposits } from "./deposits";
import { createDues } from "./dues";
import { createDuesRuns } from "./dues-run";
import { createEnrollments } from "./enrollment";
import { createEquipment } from "./equipment";
import { createTerm } from "./term";
import { termModule } from "./modules/term";
import { registerExamOutputs } from "./exam-outputs";
import { createExams } from "./exams";
import { createFunds, registerFundOutputs } from "./fund";
import { createGate } from "./gate";
import { createGroups } from "./groups";
import { createHandover } from "./handover";
import { createInvoices } from "./invoices";
import { registerLessonOutputs } from "./lesson-outputs";
import { createLeads } from "./leads";
import { createLetters } from "./letters";
import { createLegal } from "./legal";
import { createLevels } from "./levels";
import { createLogbook } from "./logbook";
import { writeGuard } from "./locks";
import { createLiveProgram } from "./live-program";
import { allocationModule } from "./modules/allocation";
import { attachmentsModule } from "./modules/attachments";
import { attendanceModule } from "./modules/attendance";
import { catalogModule } from "./modules/catalog";
import { barModule } from "./modules/bar";
import { billingModule } from "./modules/billing";
import { commissionModule } from "./modules/commission";
import { coreModule } from "./modules/core";
import { dashboardModule } from "./modules/dashboard";
import { enrollmentModule } from "./modules/enrollment";
import { equipmentModule } from "./modules/equipment";
import { examsModule } from "./modules/exams";
import { fundModule } from "./modules/fund";
import { gateModule } from "./modules/gate";
import { handoverModule } from "./modules/handover";
import { leadsModule } from "./modules/leads";
import { assessmentModule } from "./modules/assessment";
import { logbookModule } from "./modules/logbook";
import { matchModule } from "./modules/match";
import { boardModule } from "./modules/board";
import { contractsModule } from "./modules/contracts";
import { facilityModule } from "./modules/facility";
import { messagingModule } from "./modules/messaging";
import { partyModule } from "./modules/party";
import { programModule } from "./modules/program";
import { routesModule } from "./modules/routes";
import { sampleModule } from "./modules/sample";
import { scheduleModule } from "./modules/schedule";
import { shellModule } from "./modules/shell";
import { staffModule } from "./modules/staff";
import { transferModule } from "./modules/transfer";
import { treasuryModule } from "./modules/treasury";
import { unitsModule } from "./modules/units";
import { registerMoneyOutputs } from "./money-outputs";
import { registerOutputs } from "./outputs";
import { createMatches } from "./match";
import { createBoard } from "./board";
import { createFacility } from "./facility";
import { createPartners } from "./partners";
import { registerBoardOutputs } from "./board-outputs";
import { createPeople } from "./people";
import { createPricing } from "./pricing";
import { installPresets, installUnitTypes } from "./presets";
import { createQueue } from "./queue";
import { createRebates } from "./rebate";
import { createRefunds } from "./refunds";
import { createRosters } from "./roster";
import { createRoutes } from "./routes";
import { createSchedule } from "./schedule";
import { ENGINE } from "./schema";
import { createStatements } from "./statement";
import { createTill } from "./till";
import { createUsage } from "./usage";
import { createUnits } from "./units";
import { registerUses } from "./uses";
import { createWorld } from "./world";
import type { MembershipWorld } from "./world";

type MembershipDataHostOptions = {
  readonly program: MembershipProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()` of `@handijitcom/print/node`). */
  readonly stylesheet: string;
  /** The sector's data part: its `paket_` tables, its operations and its sample. */
  readonly sector?: {
    readonly modules?: readonly EngineModule[];
    readonly operations?: (world: MembershipWorld) => OperationTable;
    readonly sample?: SampleScript;
    /** Its tables whose rows a sample record is whole with, by the column naming it. */
    readonly sampleParts?: readonly SamplePart[];
  };
  /** The clock in milliseconds; default `Date.now()`. */
  readonly now?: () => number;
};

/** The data process's host of a program on the engine, over `data.sqlite`. */
const createMembershipDataHost = ({
  program: definition,
  stylesheet,
  sector = {},
  now,
}: MembershipDataHostOptions): DataHost => {
  // The modules and the words are read when asked: the kind is chosen while the file is open.
  const program = createLiveProgram(definition);
  return createEngineDataHost({
    engine: ENGINE,
    databaseFile: "data.sqlite",
    modules: MEMBERSHIP_MIGRATION_CHAIN,
    records: RECORDS,
    isModuleOn: program.isModuleOn,
    text: program.text,
    ...(now === undefined ? {} : { now }),
    ...(sector.modules === undefined
      ? {}
      : { sector: { modules: sector.modules } }),
    beforeWrite: writeGuard(program),
    operations: (engine) => {
      const world = createWorld(engine, {
        definition,
        program,
        stylesheet,
        sectorModules: sector.modules,
      });
      engine.context.transaction(() => {
        const kind = world.settings.read(SETUP_KIND) as string | null;
        program.become(kind);
        installUnitTypes(world);
        // A program with a choice of kind gets its lists when the kind is chosen.
        if (definition.setup === null || kind !== null) installPresets(world);
      });
      const accounts = createAccounts(world);
      const people = createPeople(world);
      const pricing = createPricing(world, people);
      const units = createUnits(world, { accounts, people });
      const groups = createGroups(world, people);
      const dues = createDues(world);
      const enrollments = createEnrollments(world, {
        accounts,
        dues,
        groups,
        people,
        pricing,
        units,
      });
      const usage = createUsage(world, accounts);
      const refunds = createRefunds(world, {
        accounts,
        dues,
        enrollments,
        usage,
      });
      const rebates = createRebates(world, { accounts, dues, enrollments });
      const rosters = createRosters(world);
      const attendance = createAttendance(world, rosters, usage);
      const letters = createLetters(world, { accounts, people });
      const schedule = createSchedule(world, { people, rosters });
      const book = createAttendanceBook(world, rosters);
      const handover = createHandover(world, { attendance, people, rosters });
      const billing = createBilling(world, accounts);
      const invoices = createInvoices(world);
      const runs = createDuesRuns(world, { accounts, dues, usage });
      const till = createTill(world);
      const deposits = createDeposits(world);
      const statements = createStatements(world, { accounts, billing, till });
      const leads = createLeads(world, { attendance, people, rosters });
      const gate = createGate(world, { accounts, attendance, people, rosters });
      const queue = createQueue(world, people);
      const assessments = createAssessments(world, people);
      const board = createBoard(world, people);
      const allocation = createAllocation(world, accounts);
      const budgets = createBudgets(world, allocation);
      const funds = createFunds(world, allocation);
      const levels = createLevels(world, assessments);
      registerOutputs(world, { accounts, letters, people });
      registerBoardOutputs(world, board);
      registerLessonOutputs(world, { book, schedule });
      registerContracts(world, { enrollments, people });
      registerExamOutputs(world);
      registerAllocationOutputs(world, { allocation, budgets });
      registerFundOutputs(world, funds);
      registerMoneyOutputs(world, invoices);
      const operations = {
        ...coreModule(world),
        ...partyModule(world, { accounts, people }),
        ...staffModule(world),
        ...catalogModule(world, { pricing }),
        ...unitsModule(world, units),
        ...messagingModule(world, people),
        ...attachmentsModule(world, { letters, people }),
        ...programModule(world, { groups, people }),
        ...enrollmentModule(world, {
          dues,
          enrollments,
          rebates,
          refunds,
        }),
        ...scheduleModule(world, {
          absences: createAbsences(world, schedule),
          attendance,
          schedule,
        }),
        ...attendanceModule(world, {
          attendance,
          book,
        }),
        ...leadsModule(world, { leads, queue }),
        ...commissionModule(world, createCommission(world, { rosters, till })),
        ...gateModule(world, gate),
        ...handoverModule(world, handover),
        ...logbookModule(world, createLogbook(world, people)),
        ...routesModule(world, createRoutes(world, people)),
        ...assessmentModule(world, {
          assessments,
          certificates: createCertificates(world, people),
          levels,
        }),
        ...examsModule(world, createExams(world, { groups, people })),
        ...equipmentModule(world, createEquipment(world, people)),
        ...matchModule(world, createMatches(world, { people, till })),
        ...boardModule(world, board),
        ...facilityModule(world, createFacility(world)),
        ...contractsModule(world, createPartners(world, accounts)),
        ...billingModule(world, {
          billing,
          invoices,
          legal: createLegal(world, accounts),
          runs,
        }),
        ...treasuryModule(world, {
          allocation,
          deposits,
          statements,
          till,
        }),
        ...allocationModule(world, { allocation, budgets }),
        ...fundModule(world, funds),
        ...termModule(
          world,
          createTerm(world, { dues, enrollments, groups, levels, pricing })
        ),
        ...shellModule(world, people),
        ...dashboardModule(world),
        ...barModule(world, { book, handover }),
        ...transferModule(world),
        ...sampleModule(world, sector),
        ...sector.operations?.(world),
      };
      registerUses(world, sector.modules ?? []);
      world.outputs.install();
      return operations;
    },
  });
};

export type { MembershipDataHostOptions };
export { createMembershipDataHost };

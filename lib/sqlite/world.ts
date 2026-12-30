import type { DataContext } from "@handijitcom/data/sqlite";
import type { Outputs } from "@handijitcom/doc-template/sqlite";
import {
  createDocTemplateStore,
  createOutputs,
} from "@handijitcom/doc-template/sqlite";
import { VAT_RATE_SETTING } from "@handijitcom/app-kit";
import {
  BANK_ACCOUNTS_SETTING,
  serviceRecordOps,
} from "@handijitcom/engine-kit";
import type { RecordDefinition, RecordService } from "@handijitcom/engine-kit";
import {
  companyLetterhead,
  createCompanyClock,
  createSettingStore,
} from "@handijitcom/engine-kit/sqlite";
import type {
  CompanyClock,
  EngineModule,
  EngineWorld,
  OperationTable,
  OperationWorld,
  SettingStore,
} from "@handijitcom/engine-kit/sqlite";
import {
  messageDefaults,
  OUTPUT_NAMES,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { MembershipProgramDefinition } from "@handijitcom/engine-membership-courses-and-dues";

import { DOCUMENT_RULES } from "./document-rules";
import { createHooks } from "./hooks";
import type { MembershipHooks } from "./hooks";
import { createLists } from "./lists";
import type { Lists } from "./lists";
import type { LiveProgram } from "./live-program";
import { SETTING_TABLE } from "./schema";
import { createServices } from "./services";
import type { MembershipServices } from "./services";

import { createTakeBack } from "./undo";
import type { TakeBack } from "./undo";

/** What a world is made with. */
type WorldOptions = {
  readonly definition: MembershipProgramDefinition;
  readonly program: LiveProgram;
  /** The documents' stylesheet (`readDocumentCss()`). */
  readonly stylesheet: string;
  /** The sector's tables. */
  readonly sectorModules?: readonly EngineModule[] | undefined;
};

/** One open file's services (`createWorld`). */
type MembershipWorld = EngineWorld & {
  readonly definition: MembershipProgramDefinition;
  /** The program as the kind chosen at the first start says it. */
  readonly program: LiveProgram;
  readonly data: DataContext;
  readonly operations: OperationWorld;
  readonly takeBack: TakeBack;
  readonly clock: CompanyClock;
  readonly settings: SettingStore;
  readonly outputs: Outputs;
  /** The domain packages' services. */
  readonly services: MembershipServices;
  /** What the later modules and the sector add to the earlier ones. */
  readonly hooks: MembershipHooks;
  readonly lists: Lists;
  /**
   * A record's channels over the service that keeps it, known from then on to the records that
   * refer to it.
   */
  readonly bridge: (id: string, service: RecordService) => OperationTable;
  /** The service of a record a module bridged. */
  readonly record: (id: string) => RecordService;
};

/** What a paper is called on the screen and as a file: its kind, and whom or what it is of. */
const aboutOf = (
  name: string,
  { document }: Readonly<Record<string, unknown>>
): string =>
  [name, (document as { readonly subtitle?: string } | undefined)?.subtitle]
    .filter(Boolean)
    .join(" · ");

/**
 * One open file's services, made once and handed to every module: engine-kit's world, the
 * company's clock, the settings, the outputs and the domain packages.
 */
const createWorld = (
  engine: EngineWorld,
  { definition, program, stylesheet, sectorModules = [] }: WorldOptions
): MembershipWorld => {
  const { context, undo } = engine;
  const { data } = context;
  const hooks = createHooks(context.events);
  const records = new Map<string, RecordService>();
  const takeBack = createTakeBack(engine, sectorModules);
  const operations: OperationWorld = {
    isModuleOn: program.isModuleOn,
    track: undo.track,
    transaction: takeBack.transaction,
  };
  const clock = createCompanyClock(data);
  const settings = createSettingStore(data, {
    table: SETTING_TABLE,
    defaults: {
      ...SETTING_DEFAULTS,
      [BANK_ACCOUNTS_SETTING]: [],
      ...messageDefaults(definition.personMark),
      [VAT_RATE_SETTING]: definition.vatPct2,
    },
  });
  const outputs = createOutputs({
    data,
    store: createDocTemplateStore(data),
    company: () => companyLetterhead(data, settings),
    stylesheet,
  });
  return {
    ...engine,
    definition,
    program,
    data,
    operations,
    takeBack,
    clock,
    settings,
    outputs: {
      ...outputs,
      register: (provider) => {
        const name = OUTPUT_NAMES[provider.code];
        outputs.register({
          choices: DOCUMENT_RULES[provider.code] ?? {},
          ...(name === undefined
            ? {}
            : {
                title: (_record, _params, printed) => aboutOf(name, printed),
              }),
          ...provider,
        });
      },
    },
    hooks,
    services: createServices(context, {
      clock,
      hooks,
      sectorTables: sectorModules.flatMap(({ tables }) => tables),
      settings,
      words: (key) => program.term(key),
    }),
    lists: createLists(data),
    bridge: (id, service) => {
      records.set(id, service);
      return serviceRecordOps(
        definition.records.find(
          (record) => record.id === id
        ) as RecordDefinition,
        service,
        {
          track: undo.track,
          isModuleOn: program.isModuleOn,
          text: program.text,
          transaction: takeBack.transaction,
          batches: engine.serviceImports,
          refs: (record) => records.get(record),
        }
      );
    },
    record: (id) => records.get(id) as RecordService,
  };
};

export type { MembershipWorld, WorldOptions };
export { createWorld };

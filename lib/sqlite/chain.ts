import { ACCESS_MODULE } from "@handijitcom/access/sqlite";
import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { ASSESSMENT_MODULE } from "@handijitcom/domain-assessment/sqlite";
import { ASSET_MODULE } from "@handijitcom/domain-asset/sqlite";
import { ATTACHMENT_MODULE } from "@handijitcom/domain-attachment/sqlite";
import { BILLING_SCHEDULE_MODULE } from "@handijitcom/domain-billing-schedule/sqlite";
import { BUDGET_MODULE } from "@handijitcom/domain-budget/sqlite";
import { CASE_FILE_MODULE } from "@handijitcom/domain-case-file/sqlite";
import { COMMERCIAL_DOCUMENT_MODULE } from "@handijitcom/domain-commercial-document/sqlite";
import { COMMISSION_MODULE } from "@handijitcom/domain-commission/sqlite";
import { CONTRACT_MODULE } from "@handijitcom/domain-contract/sqlite";
import { COST_ALLOCATION_MODULE } from "@handijitcom/domain-cost-allocation/sqlite";
import { CUSTOM_FIELD_MODULE } from "@handijitcom/domain-custom-field/sqlite";
import { DYNAMIC_FORM_MODULE } from "@handijitcom/domain-dynamic-form/sqlite";
import { EMPLOYEE_MODULE } from "@handijitcom/domain-employee/sqlite";
import { ENTITLEMENT_MODULE } from "@handijitcom/domain-entitlement/sqlite";
import { ENTRY_CONTROL_MODULE } from "@handijitcom/domain-entry-control/sqlite";
import { EXAM_ANALYSIS_MODULE } from "@handijitcom/domain-exam-analysis/sqlite";
import { OPPORTUNITY_MODULE } from "@handijitcom/domain-opportunity/sqlite";
import { PARTY_MODULE } from "@handijitcom/domain-party/sqlite";
import { PRODUCT_MODULE } from "@handijitcom/domain-product/sqlite";
import { PROMOTION_MODULE } from "@handijitcom/domain-promotion/sqlite";
import { REMINDER_MODULE } from "@handijitcom/domain-reminder/sqlite";
import { ROUTE_MODULE } from "@handijitcom/domain-route/sqlite";
import { SCHEDULING_MODULE } from "@handijitcom/domain-scheduling/sqlite";
import { STOCK_MODULE } from "@handijitcom/domain-stock/sqlite";
import { TAX_MODULE } from "@handijitcom/domain-tax/sqlite";
import { TREASURY_MODULE } from "@handijitcom/domain-treasury/sqlite";
import { WORK_ORDER_MODULE } from "@handijitcom/domain-work-order/sqlite";
import { MATCHING_MODULE } from "@handijitcom/matching/sqlite";
import { PRINT_MODULE } from "@handijitcom/print/sqlite";
import { REPORT_MODULE } from "@handijitcom/report/sqlite";
import { WORKFLOW_MODULE } from "@handijitcom/workflow/sqlite";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineModuleSpec,
} from "@handijitcom/engine-kit/sqlite";

import {
  ENGINE,
  MEMBERSHIP_SCHEMA_V1_SQL,
  MEMBERSHIP_SCHEMA_V2_SQL,
  MEMBERSHIP_SCHEMA_V3_SQL,
  MEMBERSHIP_TABLES,
} from "./schema";

/** The packages' tables, in the engine document's order (section 3.4). */
const PACKAGE_MODULES: readonly EngineModuleSpec[] = [
  ACCESS_MODULE,
  WORKFLOW_MODULE,
  PRINT_MODULE,
  REPORT_MODULE,
  DOC_TEMPLATE_MODULE,
  PARTY_MODULE,
  TAX_MODULE,
  CUSTOM_FIELD_MODULE,
  ATTACHMENT_MODULE,
  REMINDER_MODULE,
  DYNAMIC_FORM_MODULE,
  PRODUCT_MODULE,
  STOCK_MODULE,
  COMMERCIAL_DOCUMENT_MODULE,
  TREASURY_MODULE,
  BILLING_SCHEDULE_MODULE,
  ASSET_MODULE,
  SCHEDULING_MODULE,
  EMPLOYEE_MODULE,
  WORK_ORDER_MODULE,
  CASE_FILE_MODULE,
  OPPORTUNITY_MODULE,
  CONTRACT_MODULE,
  COMMISSION_MODULE,
  ENTITLEMENT_MODULE,
  PROMOTION_MODULE,
  ASSESSMENT_MODULE,
  EXAM_ANALYSIS_MODULE,
  ROUTE_MODULE,
  ENTRY_CONTROL_MODULE,
  COST_ALLOCATION_MODULE,
  BUDGET_MODULE,
  MATCHING_MODULE,
];

/** The engine's own module. */
const MEMBERSHIP_MODULE: EngineModule = defineEngineModule({
  name: ENGINE.name,
  layer: "engine",
  tables: MEMBERSHIP_TABLES,
  steps: [
    MEMBERSHIP_SCHEMA_V1_SQL,
    MEMBERSHIP_SCHEMA_V2_SQL,
    MEMBERSHIP_SCHEMA_V3_SQL,
  ],
});

/** The migration chain (engine document section 3.4): it only ever grows. */
const MEMBERSHIP_MIGRATION_CHAIN: readonly EngineModule[] = Object.freeze([
  ...PACKAGE_MODULES.map((module) => defineEngineModule(module)),
  MEMBERSHIP_MODULE,
]);

export { MEMBERSHIP_MIGRATION_CHAIN, MEMBERSHIP_MODULE };

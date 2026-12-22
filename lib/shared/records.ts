import type { RecordDefinition } from "@handijitcom/engine-kit";

import { DOCUMENT_KIND, FAULT_KIND } from "./lists";
import { REPORT_TEMPLATE } from "./records/assessment";
import { EQUIPMENT_ITEM } from "./records/equipment";
import { EXAM } from "./records/exams";
import { DOCUMENT } from "./records/attachments";
import { INVOICE } from "./records/billing";
import { LEGAL } from "./records/legal";
import { DISCOUNT, LATE_RULE, REVENUE_ITEM, SERVICE } from "./records/catalog";
import { PAY_RULE } from "./records/commission";
import { ENROLLMENT } from "./records/enrollment";
import { VISITOR } from "./records/gate";
import { MATCH } from "./records/match";
import { MEETING } from "./records/board";
import { SHARE_KEY } from "./records/allocation";
import { FUND } from "./records/fund";
import { CONTRACT, PARTNER } from "./records/contracts";
import { FAULT, MAINTENANCE } from "./records/facility";
import { ROUTE } from "./records/routes";
import { LEAD, QUEUE_ENTRY } from "./records/leads";
import { ACCOUNT, CONTACT } from "./records/party";
import { GROUP, LEVEL, PERIOD } from "./records/program";
import { EMPLOYEE, SKILL } from "./records/staff";
import { CASH_CATEGORY, EXPENSE, MONEY_ACCOUNT } from "./records/treasury";
import { UNIT } from "./records/units";

/** The records engine-kit keeps itself (their tables come from the definition). */
const RECORDS: readonly RecordDefinition[] = Object.freeze([]);

/** The records a domain package or the engine's own service keeps (`serviceRecordOps`). */
const SERVICE_RECORDS = Object.freeze([
  CONTACT,
  ACCOUNT,
  EMPLOYEE,
  SKILL,
  LATE_RULE,
  REVENUE_ITEM,
  SERVICE,
  DISCOUNT,
  UNIT,
  PERIOD,
  LEVEL,
  GROUP,
  ENROLLMENT,
  LEAD,
  QUEUE_ENTRY,
  PAY_RULE,
  VISITOR,
  ROUTE,
  REPORT_TEMPLATE,
  EXAM,
  EQUIPMENT_ITEM,
  MATCH,
  MEETING,
  FAULT,
  FAULT_KIND,
  MAINTENANCE,
  PARTNER,
  CONTRACT,
  INVOICE,
  LEGAL,
  MONEY_ACCOUNT,
  CASH_CATEGORY,
  EXPENSE,
  SHARE_KEY,
  FUND,
  DOCUMENT_KIND,
  DOCUMENT,
] as unknown as readonly RecordDefinition[]);

/** Every record, in the order the export and the import list them. */
const ALL_RECORDS: readonly RecordDefinition[] = Object.freeze([
  ...RECORDS,
  ...SERVICE_RECORDS,
]);

/** Whether a record goes into the Excel export; one that declares no columns stays out. */
const isExported = (record: Pick<RecordDefinition, "export">): boolean =>
  typeof record.export === "object";

/** Whether a spreadsheet can bring the record in. */
const isImported = (record: Pick<RecordDefinition, "import">): boolean =>
  typeof record.import === "object";

export { ALL_RECORDS, isExported, isImported, RECORDS, SERVICE_RECORDS };

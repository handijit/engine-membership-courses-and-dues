import {
  statementDocumentData,
  statementTemplate,
} from "@handijitcom/domain-commission";
import type { CommissionPeriods } from "@handijitcom/domain-commission";
import {
  commissionPeriodOps,
  commissionRuleRecord,
} from "@handijitcom/domain-commission/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  EARNING_TEXTS,
  membershipError,
  OUTPUT_NAMES,
  PAY_RULE,
} from "@handijitcom/engine-membership-courses-and-dues";

import { fileName } from "../file-name";
import type { MembershipWorld } from "../world";

/** `commission`: what a lesson pays its teacher, and the months computed, approved and paid. */
const commissionModule = (
  { bridge, clock, operations, outputs, services }: MembershipWorld,
  periods: CommissionPeriods
): OperationTable => {
  const rules = commissionRuleRecord(services.commissions, {
    scopes: { groups: "group", skills: "skill" },
  }) as RecordService;
  const record: RecordService = {
    ...rules,
    // A rule keeps only what its way of paying asks for.
    save: (input, previous) => {
      const method = input.values["method"] ?? previous?.["method"];
      return rules.save(
        {
          ...input,
          values: {
            ...input.values,
            ...(method === "percent" ? { amount: null } : { rate: null }),
            ...(method === "per_participant"
              ? {}
              : { min_participants: null, floor_amount: null }),
          },
        },
        previous
      );
    },
  };
  const title = OUTPUT_NAMES["commission-statement"] as string;
  outputs.register({
    code: "commission-statement",
    fileName: (period) =>
      fileName(
        "commission-statement",
        null,
        periods.statement(period).period.label
      ),
    layouts: { A4: statementTemplate(EARNING_TEXTS) },
    title: (period) => `${title} · ${periods.statement(period).period.label}`,
    data: (period, company) => {
      const statement = periods.statement(period);
      if (statement.entries.length === 0)
        throw membershipError("NOT_FOUND", "Bu ay hakediş yok.");
      return statementDocumentData({
        statement,
        company,
        printedOn: clock.today(),
        sourceOf: periods.sourceOf,
        texts: EARNING_TEXTS,
      }) as unknown as Record<string, unknown>;
    },
  });
  return {
    ...bridge(PAY_RULE.id, record),
    ...commissionPeriodOps(operations, periods, {
      pay: true,
      texts: EARNING_TEXTS,
    }),
  };
};

export { commissionModule };

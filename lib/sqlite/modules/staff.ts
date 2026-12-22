import { skillRecord, staffRecord } from "@handijitcom/domain-employee/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  EMPLOYEE,
  SKILL,
} from "@handijitcom/engine-membership-courses-and-dues";

import type { MembershipWorld } from "../world";

/** `staff`: who teaches, trains or works here, and the branches. */
const staffModule = ({
  bridge,
  data,
  services: { employee, party },
}: MembershipWorld): OperationTable => ({
  ...bridge(SKILL.id, skillRecord(employee, { all: true })),
  ...bridge(
    EMPLOYEE.id,
    staffRecord(data, employee, { contacts: party.contacts })
  ),
});

export { staffModule };

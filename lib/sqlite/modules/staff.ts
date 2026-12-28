import type { ContactId } from "@handijitcom/domain-party";
import { skillRecord, staffRecord } from "@handijitcom/domain-employee/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  EMPLOYEE,
  SKILL,
} from "@handijitcom/engine-membership-courses-and-dues";

import { refuseUsed, STAFF_TYPE } from "../hooks";
import type { MembershipWorld } from "../world";

/** domain-employee's card, which knows its own ledger: what else names the person is asked here. */
const employeeRecord = ({
  data,
  hooks,
  services: { employee, party },
}: MembershipWorld): RecordService => {
  const record = staffRecord(data, employee, {
    contacts: party.contacts,
  });
  /** The person's card behind the staff's, put back when it was removed on its own: it has the phone. */
  const mendContact = (staff: string): void => {
    const gone = data.db
      .prepare(
        `SELECT c.id, c.version FROM employee_staff e JOIN party_contact c ON c.id = e.contact_id
         WHERE e.id = ? AND c.deleted_at IS NOT NULL`
      )
      .get(staff) as { id: ContactId; version: number } | undefined;
    if (gone !== undefined) party.contacts.restore(gone.id, gone.version);
  };
  return {
    ...record,
    // The branches by their names, read once for the page.
    list: (query) => {
      const names = new Map(
        employee.skills
          .list({ all: true })
          .map(({ id, name }) => [id as string, name])
      );
      const page = record.list(query);
      return {
        ...page,
        rows: page.rows.map((row) => ({
          ...row,
          skill_names:
            (row["skills"] as readonly string[])
              .map((skill) => names.get(skill))
              .filter(Boolean)
              .join(", ") || null,
        })),
      };
    },
    save: (item, previous) => {
      if (previous !== null) mendContact(previous.id);
      return record.save(item, previous);
    },
    remove: (item) => {
      refuseUsed(hooks, STAFF_TYPE, item.id);
      record.remove(item);
    },
    undoInsert: (item) => {
      refuseUsed(hooks, STAFF_TYPE, item.id);
      record.undoInsert(item);
    },
  };
};

/** `staff`: who teaches, trains or works here, and the branches. */
const staffModule = (world: MembershipWorld): OperationTable => ({
  ...world.bridge(
    SKILL.id,
    skillRecord(world.services.employee, { all: true })
  ),
  ...world.bridge(EMPLOYEE.id, employeeRecord(world)),
});

export { staffModule };

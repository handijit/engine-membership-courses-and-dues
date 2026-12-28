import { WORK_ORDER_TYPE } from "@handijitcom/domain-work-order";
import type { WorkOrder, WorkOrderType } from "@handijitcom/domain-work-order";
import { WORK_ORDER_TABLES } from "@handijitcom/domain-work-order/sqlite";
import type {
  CompletionId,
  ObjectId,
  PlanRuleId,
  PlanView,
} from "@handijitcom/domain-asset";
import { ASSET_TABLES } from "@handijitcom/domain-asset/sqlite";
import { createStore } from "@handijitcom/data/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  fieldOf,
  flagClause,
  inClause,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";

import { dayText, nameOf } from "./rows";
import { MEMBERSHIP_TABLE } from "./schema";
import { CONTACT_TYPE, PROGRAM_ACTOR } from "./services";
import { UNIT_TYPE } from "./hooks";
import type { MembershipWorld } from "./world";

/** The one kind of work order the engine opens: a fault, seen to on the spot. */
const FAULT_TYPE = "fault";
const OBJECT_TYPE = "asset.object";

/** Who sees to a fault: one of the staff, or a firm called in. */
type Assignee = {
  readonly staff: string | null;
  readonly vendor: string | null;
};
type Repeat = {
  readonly id: string;
  readonly completedOn: string;
  readonly workDone: string;
};
type Completion = {
  readonly id: string;
  readonly on: string;
  readonly note: string;
  readonly isVoided: boolean;
};
type DuePlan = {
  readonly id: string;
  readonly name: string;
  readonly unit: string;
  readonly dueOn: string;
  readonly isLate: boolean;
};

type Facility = {
  readonly faults: RecordService;
  readonly plans: RecordService;
  readonly assign: (fault: string, to: Assignee) => void;
  readonly close: (fault: string, workDone: string) => void;
  readonly reopen: (fault: string, reason: string) => void;
  readonly cancel: (fault: string, reason: string) => void;
  /** The same kind of fault in the same place, closed in the last ninety days. */
  readonly repeats: (fault: string) => readonly Repeat[];
  readonly history: (plan: string) => readonly Completion[];
  readonly done: (given: {
    readonly plan: string;
    readonly on: string;
    readonly note: string;
  }) => void;
  readonly undone: (completion: string, reason: string) => void;
  /** The plans whose reminder day has come, the most late first. */
  readonly due: () => readonly DuePlan[];
};

const ASSIGNED = "COALESCE(f.staff_id, f.vendor) IS NOT NULL";
const STATUS = `CASE WHEN t.status = 'cancelled' THEN 'cancelled' WHEN t.status = 'completed' THEN 'closed'
  WHEN ${ASSIGNED} THEN 'assigned' ELSE 'open' END`;

/** `facility`: the faults reported and seen to, and what is looked after on time. */
const createFacility = ({
  clock,
  data,
  hooks,
  lists,
  program,
  services,
}: MembershipWorld): Facility => {
  const { assets, workflow, workOrders } = services;
  const store = createStore(data, MEMBERSHIP_TABLE.fault);

  /** The kind of order, made when the first fault is written. */
  const typeId = (): string =>
    (
      workOrders.listTypes()[0] ??
      (workOrders.saveType({
        code: FAULT_TYPE,
        name: "Arıza",
        workshop: true,
      }) as WorkOrderType)
    ).id;
  const need = (id: string): WorkOrder => {
    const order = workOrders.getWorkOrder({ id });
    if (order === null)
      throw membershipError(
        "NOT_FOUND",
        "Arıza kaydı bulunamadı; silinmiş olabilir."
      );
    return order;
  };
  const rowOf = (order: string) =>
    store.list({ where: "work_order_id = ?", params: [order] })[0] as {
      readonly id: string;
      readonly version: number;
    };
  const step = (id: string, transition: string, reason?: string): void => {
    workflow.transition(PROGRAM_ACTOR, {
      subjectType: WORK_ORDER_TYPE,
      subjectId: id,
      transition,
      ...(reason === undefined ? {} : { reason }),
    });
  };
  const open = (id: string): WorkOrder => {
    const order = need(id);
    if (order.status === "completed" || order.status === "cancelled")
      throw membershipError(
        "WRONG_STATUS",
        order.status === "cancelled"
          ? "Bu arıza kaydı iptal edilmiş."
          : "Bu arıza kapanmış; değiştirmek için yeniden açın."
      );
    return order;
  };

  const view = tableView(data, {
    table: WORK_ORDER_TABLES.workOrder,
    joins: `JOIN membership_fault f ON f.work_order_id = t.id AND f.deleted_at IS NULL
      JOIN asset_object o ON o.id = t.object_id
      LEFT JOIN membership_value v ON v.list_code = 'fault_kind' AND v.code = t.complaint_category AND v.deleted_at IS NULL`,
    select:
      () => `t.object_id AS unit, o.code AS unit_name, v.id AS fault_kind, v.label AS fault_kind_name,
      t.complaint AS detail, f.contact_id AS reporter, ${nameOf("party_contact", "f.contact_id")} AS reporter_name,
      t.opened_on AS opened_on, ${STATUS} AS status, f.staff_id AS staff, ${nameOf("employee_staff", "f.staff_id")} AS staff_name,
      COALESCE(${nameOf("employee_staff", "f.staff_id")}, f.vendor) AS assignee,
      NULLIF(t.work_done, '') AS work_done, t.completed_on AS completed_on,
      CAST(julianday(COALESCE(t.completed_on, '${clock.today()}')) - julianday(t.opened_on) AS INTEGER) AS days`,
    search: "t.search",
    name: "t.opened_on DESC, t.id",
    sorts: { opened_on: "t.opened_on" },
    filters: {
      status: (value) => inClause(STATUS, value),
      unit: (value) => inClause("t.object_id", value),
      kind: (value) => inClause("v.id", value),
    },
  });
  const assign: Facility["assign"] = (id, { staff, vendor }) => {
    const { status } = open(id);
    if ((staff === null) === (vendor === null))
      throw membershipError(
        "INVALID",
        `Bir ${program.lower("staff")} seçin ya da çağrılan firmayı yazın.`,
        "staff"
      );
    const row = rowOf(id);
    store.update(row.id, row.version, { staff_id: staff, vendor });
    if (status === "open") step(id, "plan");
  };
  const faults: RecordService = {
    list: view.list,
    get: view.get,
    save: ({ id, version, values }, previous) => {
      const value = fieldOf(values, previous);
      const kind = lists
        .items("fault_kind")
        .find((item) => item.id === value("fault_kind"));
      if (kind === undefined)
        throw membershipError(
          "INVALID",
          "Arızanın türünü seçin.",
          "fault_kind"
        );
      const fields = {
        objectType: OBJECT_TYPE,
        objectId: value("unit") as string,
        complaint: value("detail") as string,
        complaintCategory: kind.code,
      };
      const reporter = value("reporter") as string | null;
      const staff = (value("staff") ?? null) as string | null;
      if (id !== null && version !== null) {
        open(id);
        workOrders.updateWorkOrder({ id, version, ...fields });
        const row = rowOf(id);
        store.update(row.id, row.version, { contact_id: reporter });
        if (staff !== null && staff !== previous?.["staff"])
          assign(id, { staff, vendor: null });
        return id;
      }
      const order = workOrders.createWorkOrder({
        typeId: typeId(),
        openedOn: clock.today(),
        ...fields,
      });
      store.insert({ work_order_id: order.id, contact_id: reporter });
      if (staff !== null) assign(order.id, { staff, vendor: null });
      return order.id;
    },
    remove: ({ id, version }) => {
      const { status } = need(id);
      if (status !== "open" && status !== "cancelled")
        throw membershipError(
          "CONFLICT",
          "Yalnız açık ya da iptal edilmiş arıza silinir."
        );
      const row = rowOf(id);
      store.remove(row.id, row.version);
      workOrders.removeWorkOrder({ id, version });
    },
  };

  const plan = (id: string): PlanView => {
    const found = assets.plans.get(id as PlanRuleId, { today: clock.today() });
    if (found === null)
      throw membershipError(
        "NOT_FOUND",
        "Bakım planı bulunamadı; silinmiş olabilir."
      );
    return found;
  };
  /** Whether a plan's reminder day has come, as `due` asks the package. */
  const dueSql = (day: string): string =>
    `(t.active = 1 AND COALESCE(s.remind_on <= '${day}', 0))`;
  const planView = tableView(data, {
    table: ASSET_TABLES.planRule,
    joins: `JOIN asset_object o ON o.id = t.object_id AND o.deleted_at IS NULL
      LEFT JOIN asset_plan_state s ON s.rule_id = t.id`,
    select: () =>
      `t.name AS name, t.object_id AS unit, o.code AS unit_name, t.interval_every AS months, t.start_on AS starts_on,
      t.reminder_days AS remind_days, NULLIF(t.note, '') AS note, t.active AS active, s.last_done_on AS last_on,
      CASE t.active WHEN 1 THEN s.due_on END AS due_on, ${dueSql(clock.today())} AS is_due`,
    search: "t.name_sort",
    name: "t.name_sort",
    booleans: ["active", "is_due"],
    sorts: { due_on: "t.active = 0, s.due_on" },
    filters: {
      active: "t.active",
      unit: (value) => inClause("t.object_id", value),
      due: (value) => flagClause(dueSql(clock.today()), value),
    },
  });
  // A plan written or brought back since has no next day until the package works it out.
  const plans: RecordService = {
    list: (query) => {
      assets.plans.settle();
      return planView.list(query);
    },
    get: (id) => {
      assets.plans.settle();
      return planView.get(id);
    },
    save: ({ id, version, values }, previous) => {
      const value = fieldOf(values, previous);
      return assets.plans.save({
        id: id as PlanRuleId | null,
        ...(version === null ? {} : { version }),
        objectId: value("unit") as ObjectId,
        name: value("name") as string,
        interval: { unit: "month", every: value("months") as number },
        startOn: value("starts_on") as string,
        reminderDays: value("remind_days") as number,
        note: (value("note") as string | null) ?? "",
        active: value("active") as boolean,
      });
    },
    remove: ({ id, version }) => {
      assets.plans.remove(id as PlanRuleId, version);
    },
  };
  const due: Facility["due"] = () => {
    const today = clock.today();
    return assets.plans
      .due({ on: today })
      .map(({ id, name, objectId, state }) => ({
        id,
        name,
        unit: (assets.objects.get(objectId) as { code: string }).code,
        dueOn: state.dueOn as string,
        isLate: (state.dueOn as string) < today,
      }));
  };

  hooks.inUse.push((type, id) => {
    if (type === CONTACT_TYPE)
      return store.count({ where: "contact_id = ?", params: [id] }) > 0
        ? "Arıza bildirmiş kişi silinmez; durumunu “Ayrıldı” yapın."
        : null;
    if (type !== UNIT_TYPE) return null;
    return workOrders.listWorkOrders({
      objectType: OBJECT_TYPE,
      objectId: id,
      limit: 1,
    }).total > 0 || assets.plans.list(id as ObjectId).length > 0
      ? `Arıza kaydı ya da bakım planı olan ${program.lower("unit")} silinmez.`
      : null;
  });
  hooks.waiting.push(() =>
    due()
      .slice(0, 20)
      .map(({ id, name, unit, dueOn, isLate }) => ({
        id: `maintenance-${id}`,
        text: name,
        detail: `${unit} · bakım günü ${dayText(dueOn)}${isLate ? ", gecikti" : ""}`,
        contact: null,
        isMaintenance: true as const,
      }))
  );

  return {
    faults,
    plans,
    assign,
    close: (id, workDone) => {
      const { status, version } = open(id);
      workOrders.updateWorkOrder({ id, version, workDone });
      if (status !== "in_progress") step(id, "start");
      step(id, "complete");
    },
    reopen: (id, reason) => {
      if (need(id).status !== "completed")
        throw membershipError(
          "WRONG_STATUS",
          "Yalnız kapanmış arıza yeniden açılır."
        );
      step(id, "reopen", reason);
    },
    cancel: (id, reason) => {
      open(id);
      step(id, "cancel", reason);
    },
    repeats: (id) =>
      workOrders.findRepeats({ id }).map(({ workOrderId, completedOn }) => ({
        id: workOrderId,
        completedOn,
        workDone: need(workOrderId).workDone,
      })),
    history: (id) =>
      assets.plans.completions(plan(id).id).map((each) => ({
        id: each.id,
        on: each.doneOn,
        note: each.note,
        isVoided: each.voided,
      })),
    done: ({ plan: id, on, note }) => {
      if (on > clock.today())
        throw membershipError("INVALID", "Gelecek bir gün yazılmaz.", "on");
      assets.plans.complete({ ruleId: plan(id).id, doneOn: on, note });
    },
    undone: (completion, reason) => {
      assets.plans.voidCompletion(completion as CompletionId, reason);
    },
    due,
  };
};

export type { Facility };
export { createFacility };

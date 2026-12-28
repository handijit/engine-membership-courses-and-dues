import { OPPORTUNITY_TABLES } from "@handijitcom/domain-opportunity/sqlite";
import { addDays, daysBetween } from "@handijitcom/date";
import type { Contact, ContactId } from "@handijitcom/domain-party";
import type { OpportunityInput } from "@handijitcom/domain-opportunity";
import { fieldOf, inClause } from "@handijitcom/engine-kit/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  CONTACT,
  LEAD_STAGES,
  LOST_REASONS,
  membershipError,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { LeadStage } from "@handijitcom/engine-membership-courses-and-dues";

import type { Attendance } from "./attendance";
import type { People } from "./people";
import type { Rosters } from "./roster";
import { CONTACT_TYPE, SERVICE_TYPE } from "./services";
import { tableView } from "@handijitcom/engine-kit/sqlite";
import { nameOf } from "./rows";
import type { MembershipWorld } from "./world";

/** A lead's kind of file; its stages are `LEAD_STAGES`. */
const LEAD_FILE = "membership_lead";
/** The days a person's card is a lead's: it stands in no list of the members. */
const CANDIDATE = "candidate";

/** What the enrolment wizard is opened with for a lead. */
type LeadPerson = {
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
  readonly service: string | null;
};

type Leads = {
  readonly record: RecordService;
  /** Moves a lead on or back; `lost` closes it for a reason, any other stage opens it again. */
  readonly advance: (given: {
    readonly lead: string;
    readonly stage: LeadStage;
    readonly note: string | null;
    readonly lostReason: string | null;
    /** The stage of the step this takes back; the talk that step wrote goes with it. */
    readonly undoes?: LeadStage | null;
  }) => void;
  /** Keeps a place in a lesson and writes down that they are to be called after it. */
  readonly bookTrial: (
    lead: string,
    session: string
  ) => { readonly phone: string | null; readonly startsAt: string };
  readonly person: (lead: string) => LeadPerson;
};

/** What names the talks the stage "Görüşüldü" writes, so that taking it back finds its own. */
const TALK = "stage:contacted";

const createLeads = (
  world: MembershipWorld,
  {
    attendance,
    people,
    rosters,
  }: {
    readonly attendance: Attendance;
    readonly people: People;
    readonly rosters: Rosters;
  }
): Leads => {
  const { clock, data, hooks, program, settings } = world;
  const { caseFiles, opportunities, party, tasks } = world.services;
  const { opportunities: files } = opportunities;

  if (caseFiles.fileTypes.get(LEAD_FILE) === null)
    caseFiles.fileTypes.define(LEAD_FILE, {
      label: "Aday",
      stages: LEAD_STAGES.map(({ value, label }) => ({
        key: value,
        label,
        ...(value === "enrolled"
          ? { state: "done" as const }
          : value === "lost"
            ? { state: "cancelled" as const }
            : {}),
      })),
    });
  if (opportunities.lostReasons.list({ includeInactive: true }).length === 0)
    LOST_REASONS.forEach(({ value, label }, sortOrder) => {
      opportunities.lostReasons.define(value, { label, sortOrder });
    });

  const { list, get } = tableView(data, {
    table: OPPORTUNITY_TABLES.opportunity,
    joins: `JOIN casefile_file f ON f.id = t.file_id JOIN party_contact c ON c.id = f.party_id
      LEFT JOIN opportunity_lost_reason l ON l.id = t.lost_reason_id`,
    select:
      () => `c.name AS name, NULLIF(c.phone, '') AS phone, c.id AS contact, c.name AS contact_name,
      t.object_id AS service, ${nameOf("membership_service", "t.object_id")} AS service_name,
      t.source AS source, f.owner_user_id AS owner, ${nameOf("employee_staff", "f.owner_user_id")} AS owner_name,
      f.note AS note, f.stage AS stage, f.opened_on AS opened_on, t.decision_date AS trial_on,
      report_day(t.last_contact_at) AS last_contact,
      CASE WHEN f.state = 'cancelled' THEN l.code END AS lost_reason,
      CAST(julianday('${clock.today()}') - julianday(report_day(f.stage_entered_at)) AS INTEGER) AS days`,
    search: "c.search",
    sorts: { opened_on: "f.opened_on", name: "c.name_sort" },
    filters: {
      stage: "f.stage",
      source: "t.source",
      service: (value) => inClause("t.object_id", value),
    },
    name: "f.opened_on DESC, c.name_sort",
  });
  const need = (lead: string) => {
    const found = files.get(lead);
    if (found === null || found.party === null)
      throw membershipError(
        "NOT_FOUND",
        `${program.term("lead")} bulunamadı; silinmiş olabilir.`
      );
    return { ...found, contact: found.party.id };
  };
  const setLifecycle = (
    contact: string,
    lifecycle: "candidate" | "active"
  ): void => {
    const { id, kind, version } = party.contacts.get(
      contact as ContactId
    ) as Contact;
    party.contacts.save({ id, kind, version, lifecycle });
  };

  const record: RecordService = {
    list,
    get,
    save: ({ id, version, values }, previous) => {
      const value = fieldOf(values, previous);
      const contact = previous?.["contact"] as string | undefined;
      const card = {
        name: value("name") as string,
        phone: value("phone") as string,
      };
      const cards = world.record(CONTACT.id);
      const person =
        contact === undefined
          ? cards.save(
              {
                id: null,
                version: null,
                values: {
                  ...card,
                  [`role_${world.definition.roles[0] as string}`]: true,
                },
              },
              null
            )
          : cards.save(
              {
                id: contact,
                version: cards.get(contact)?.version as number,
                values: card,
              },
              cards.get(contact)
            );
      if (contact === undefined) setLifecycle(person, CANDIDATE);
      const service = value("service") as string | null;
      const input: OpportunityInput = {
        title: card.name,
        party: { type: CONTACT_TYPE, id: person, name: card.name },
        source: value("source") as string,
        ownerUserId: value("owner") as string | null,
        note: (value("note") ?? "") as string,
        object: service === null ? null : { type: SERVICE_TYPE, id: service },
      };
      return files.save(
        id === null
          ? { ...input, type: LEAD_FILE, stage: "new" }
          : { ...input, id, version: version as number }
      ).id;
    },
    remove: ({ id, version }, previous) => {
      files.remove(id, version);
      const contact = people.need(previous["contact"] as string);
      if (party.contacts.get(contact.id)?.lifecycle === CANDIDATE)
        party.contacts.remove(contact.id, contact.version);
    },
  };

  const lateLeads = () => {
    const days = settings.read("leads.stage_alert_days") as number;
    return data.db
      .prepare(
        `SELECT t.id, (SELECT c.name FROM party_contact c WHERE c.id = f.party_id) AS name, f.stage, report_day(f.stage_entered_at) AS since
         FROM opportunity_opportunity t JOIN casefile_file f ON f.id = t.file_id
         WHERE t.deleted_at IS NULL AND f.state = 'open' AND report_day(f.stage_entered_at) <= ?
         ORDER BY f.stage_entered_at LIMIT 20`
      )
      .all(addDays(clock.today(), -days)) as {
      id: string;
      name: string;
      stage: string;
      since: string;
    }[];
  };
  hooks.waiting.push(() =>
    lateLeads().map(({ id, name, stage, since }) => ({
      id: `lead:${id}`,
      text: `${name} yanıt bekliyor`,
      detail: `${LEAD_STAGES.find(({ value }) => value === stage)?.label as string}, ${daysBetween(since, clock.today())} gündür`,
      contact: null,
      lead: id,
    }))
  );

  const openOf = (contact: string) =>
    data.db
      .prepare(
        `SELECT t.id FROM opportunity_opportunity t JOIN casefile_file f ON f.id = t.file_id
         WHERE t.deleted_at IS NULL AND f.party_type = '${CONTACT_TYPE}' AND f.party_id = ? AND f.state IN ('open', 'on_hold')`
      )
      .all(contact) as { id: string }[];
  // Whoever enrols a lead, from their row or from the wizard, closes it.
  hooks.events.on("membership.enrolled", ({ contactId, enrollment }) => {
    if (
      party.contacts.get(contactId as ContactId)?.lifecycle !== CANDIDATE &&
      openOf(contactId).length === 0
    )
      return;
    for (const { id } of openOf(contactId))
      files.win(id, {
        target: { type: "membership.enrollment", id: enrollment },
      });
    setLifecycle(contactId, "active");
  });

  return {
    record,
    advance: ({ lead, stage, note, lostReason, undoes = null }) => {
      const { contact, state, version, fileId } = need(lead);
      if (stage === "enrolled")
        throw membershipError(
          "WRONG_STATUS",
          "Kaydı yapılınca bu aşamaya geçer; Kayda çevir'i kullanın."
        );
      if (stage === "lost") {
        if (lostReason === null)
          throw membershipError(
            "INVALID",
            "Kayıp nedenini seçin.",
            "lostReason"
          );
        files.markLost(lead, {
          reason: lostReason,
          version,
          ...(note === null ? {} : { note }),
        });
        if (undoes === "contacted") files.takeBackContact(lead, TALK);
        return;
      }
      if (state === "open") files.move(lead, stage, { version });
      else
        caseFiles.files.reopen(fileId, {
          reason: note ?? "Yeniden görüşülüyor",
          stage,
        });
      if (state === "done") setLifecycle(contact, CANDIDATE);
      if (undoes === "contacted") files.takeBackContact(lead, TALK);
      if (undoes === null && stage === "contacted")
        files.recordContact(lead, undefined, TALK);
    },
    bookTrial: (lead, session) => {
      const { contact, stage } = need(lead);
      const lesson = rosters.lesson(session);
      const { status } = attendance.book(session, contact, "line");
      if (status === "waiting")
        throw membershipError("BLOCKED", "Seçtiğiniz günde boş yer yok.");
      const { startsAt } = lesson as NonNullable<typeof lesson>;
      const day = startsAt.slice(0, 10);
      if (stage !== "trial") files.move(lead, "trial");
      files.save({
        id: lead,
        version: need(lead).version,
        decisionDate: day,
      });
      const { name, phone } = people.recipient(contact);
      tasks.addTask({
        title: `Deneme dersi nasıl geçti: ${name}`,
        dueDate: day,
        target: { type: CONTACT_TYPE, id: contact },
      });
      return { phone, startsAt };
    },
    person: (lead) => {
      const { contact, object } = need(lead);
      const { name, phoneE164 } = people.need(contact);
      return {
        contact,
        name,
        phone: phoneE164 || null,
        service: object?.id ?? null,
      };
    },
  };
};

export type { LeadPerson, Leads };
export { CANDIDATE, createLeads };

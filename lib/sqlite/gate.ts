import type {
  GateCheck,
  GateWarning,
  HolderFacts,
  PassId,
  PointId,
  RecordRef,
} from "@handijitcom/domain-entry-control";
import {
  createEntryControlService,
  ENTRY_CONTROL_TABLES,
} from "@handijitcom/domain-entry-control/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  flagClause,
  inClause,
  rangeClause,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import {
  gateSteps,
  membershipError,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  EntryWindow,
  MembershipState,
} from "@handijitcom/engine-membership-courses-and-dues";
import { foldTurkish } from "@handijitcom/tr";

import type { Accounts } from "./account";
import type { Attendance } from "./attendance";
import { ENROLLMENT_TYPE } from "./dues";
import { ownerOf, remainingSql, stateSql } from "./enrollment";
import type { People } from "./people";
import { SESSION_TYPE } from "./roster";
import type { Rosters } from "./roster";
import { CONTACT_TYPE } from "./services";
import type { MembershipWorld } from "./world";

/** What an entry's right is drawn for: a membership's day, so that coming back takes no second. */
const ENTRY_TYPE = "membership.entry";
const MOVEMENT_TYPE = "entitlement.movement";
const UNIT_TYPE = "asset.object";
const DESK = { code: "GIRIS", name: "Giriş", kind: "screen" } as const;
/** How long before its hour a lesson's people may come in for it. */
const EARLY_MINUTES = 30;

/** The company's day and hour of an instant, as SQL (Türkiye keeps UTC+3 all year). */
const localDay = (column: string): string => `date(${column}, '+3 hours')`;

/** One of a person's enrolments as the gate reads it. */
type Stay = {
  readonly id: string;
  readonly account: string;
  readonly service: string;
  readonly serviceName: string;
  readonly endsOn: string | null;
  readonly state: MembershipState | "waiting" | "cancelled";
  /** The unit of its rights; null when it has none. */
  readonly unit: string | null;
  readonly remaining: number;
};

/** What the gate says of one reading. */
type GateAnswer = {
  readonly pass: string;
  readonly isAllowed: boolean;
  readonly direction: "in" | "out";
  readonly message: string;
  readonly warnings: readonly GateWarning[];
  readonly person: {
    readonly id: string;
    readonly name: string;
    readonly service: string | null;
    readonly endsOn: string | null;
    /** The entries left; null when the membership counts none. */
    readonly remaining: number | null;
  } | null;
};

type PassRow = {
  readonly id: string;
  readonly at: string;
  readonly direction: "in" | "out";
  readonly isAllowed: boolean;
  readonly message: string;
  readonly warning: string | null;
  readonly contact: string | null;
  readonly name: string | null;
  readonly isTakenBack: boolean;
  /** Why it was let through although it was refused. */
  readonly override: string | null;
};

type Gate = {
  readonly visitors: RecordService;
  readonly leave: (visitor: string) => void;
  readonly enter: (code: string) => GateAnswer;
  readonly override: (pass: string, reason: string) => GateAnswer;
  readonly takeBack: (pass: string, reason: string) => void;
  readonly inside: () => readonly {
    readonly contact: string;
    readonly name: string;
    readonly since: string;
  }[];
  readonly passes: (query: {
    readonly from?: string | undefined;
    readonly to?: string | undefined;
    readonly contact?: string | undefined;
    readonly isRefused?: boolean | undefined;
    /** A part of the name. */
    readonly search?: string | undefined;
    readonly limit: number;
    readonly offset: number;
  }) => { readonly rows: readonly PassRow[]; readonly total: number };
};

const createGate = (
  world: MembershipWorld,
  {
    accounts,
    attendance,
    people,
    rosters,
  }: {
    readonly accounts: Accounts;
    readonly attendance: Attendance;
    readonly people: People;
    readonly rosters: Rosters;
  }
): Gate => {
  const {
    clock,
    data,
    hooks,
    settings,
    services: { entitlements, party },
  } = world;

  const staysOf = (contact: string, day: string): readonly Stay[] =>
    (
      data.db
        .prepare(
          `SELECT t.id, t.account_id AS account, s.id AS service, s.name AS serviceName, t.ends_on AS endsOn,
             ${stateSql(day)} AS state, COALESCE(${remainingSql(day)}, 0) AS remaining,
             (SELECT p.unit FROM entitlement_package p WHERE p.owner_type = '${ENROLLMENT_TYPE}'
                AND p.owner_id = t.id AND p.deleted_at IS NULL LIMIT 1) AS unit
           FROM membership_enrollment t JOIN membership_service s ON s.id = t.service_id
           WHERE t.contact_id = ? AND t.deleted_at IS NULL ORDER BY COALESCE(t.ends_on, '9999'), t.starts_on, t.id`
        )
        .all(contact) as Stay[]
    ).filter(({ state }) => state !== "waiting");
  const windowsOf = (service: string): readonly EntryWindow[] =>
    data.db
      .prepare(
        `SELECT weekday, starts_at AS "from", ends_at AS "to" FROM membership_service_window
         WHERE service_id = ? AND deleted_at IS NULL`
      )
      .all(service) as EntryWindow[];
  const isOpen = (
    windows: readonly EntryWindow[],
    { local }: HolderFacts
  ): boolean =>
    windows.length === 0 ||
    windows.some(
      ({ weekday, from, to }) =>
        weekday === local.weekday && from <= local.time && local.time < to
    );
  const activeOf = ({ subject, local }: HolderFacts): readonly Stay[] =>
    staysOf(subject.id, local.date).filter(({ state }) => state === "active");
  const entryOf = (stay: Stay, day: string) => ({
    owner: ownerOf(stay.id),
    sourceType: ENTRY_TYPE,
    sourceId: `${stay.id}|${day}`,
  });
  /**
   * The membership a person comes in with: one that counts no entries first, else one whose right
   * of the day is taken already, else the one that ends first among those with a right left.
   */
  const usedBy = (facts: HolderFacts): Stay | undefined => {
    const open = activeOf(facts).filter(({ service }) =>
      isOpen(windowsOf(service), facts)
    );
    const day = facts.local.date;
    return (
      open.find(({ unit }) => unit !== "entry") ??
      open.find(
        (stay) => entitlements.ledger.forSource(entryOf(stay, day)) !== null
      ) ??
      open.find(({ remaining }) => remaining > 0)
    );
  };
  /** The lesson a person comes in for: one of theirs that starts soon or goes on, not marked yet. */
  const lessonOf = ({ subject, local }: HolderFacts): RecordRef | null => {
    const minutes = (time: string): number =>
      Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    const now = minutes(local.time);
    const lessons = data.db
      .prepare(
        `SELECT id FROM scheduling_session WHERE substr(starts_at, 1, 10) = ? AND status <> 'cancelled'
           AND deleted_at IS NULL ORDER BY starts_at, id`
      )
      .all(local.date) as { id: string }[];
    for (const { id } of lessons) {
      const lesson = rosters.lesson(id);
      if (lesson === null || lesson.closedAt !== null) continue;
      const start = minutes(lesson.startsAt.slice(11));
      if (now < start - EARLY_MINUTES || now >= start + lesson.duration)
        continue;
      const [row] = rosters.of(lesson, subject.id);
      if (row !== undefined && (row.status ?? "enrolled") === "enrolled")
        return { type: SESSION_TYPE, id };
    }
    return null;
  };

  const control = createEntryControlService(data, {
    steps: gateSteps({
      membershipOf: ({ subject, local }) => {
        const states = staysOf(subject.id, local.date).map(
          ({ state }) => state
        );
        if (states.length === 0) return "none";
        return (
          (["active", "frozen"] as const).find((state) =>
            states.includes(state)
          ) ?? "ended"
        );
      },
      windowsOf: (facts) => {
        const windows = activeOf(facts).map(({ service }) =>
          windowsOf(service)
        );
        return windows.some(({ length }) => length === 0) ? [] : windows.flat();
      },
    }),
    entitlement: {
      check: (facts) =>
        usedBy(facts) === undefined
          ? { reason: "no_units", message: "Giriş hakkı kalmadı." }
          : null,
      consume: (facts) => {
        const stay = usedBy(facts);
        if (stay?.unit !== "entry") return null;
        const { id } = entitlements.ledger.consume({
          ...entryOf(stay, facts.local.date),
          amount: 1,
          on: facts.local.date,
        });
        return { type: MOVEMENT_TYPE, id };
      },
      giveBack: ({ id }) => {
        entitlements.ledger.reverse(id as never, {
          reason: "Giriş geri alındı",
        });
      },
    },
    debt: {
      // What is late counts, not an instalment whose day has not come.
      of: ({ subject, local }) => ({
        amount: [
          ...new Set(
            staysOf(subject.id, local.date).map(({ account }) => account)
          ),
        ].reduce((sum, account) => sum + accounts.state(account).overdue, 0),
      }),
      blocks: () => settings.read("gate.debt_block") === true,
    },
    // Coming in is being there: the lesson's list is marked by the same reading.
    matchSession: (facts) => {
      const lesson = lessonOf(facts);
      if (lesson !== null)
        attendance.mark(
          lesson.id,
          [{ contact: facts.subject.id, status: "present" }],
          "card"
        );
      return lesson;
    },
    repeatSec: () => settings.read("gate.repeat_sec") as number,
  });

  /** A code belongs to whoever has it on their card now; one taken off a card opens nothing. */
  const handOver = (code: string): void => {
    const holder = people.byCard(code);
    const known = control.credentials.byCode(code);
    if (known?.active === true) {
      if (known.contact?.id === holder) return;
      control.credentials.save({
        id: known.id,
        version: known.version,
        kind: known.kind,
        active: false,
      });
    }
    if (holder !== null)
      control.credentials.save({
        id: null,
        kind: "card",
        code,
        contact: { type: CONTACT_TYPE, id: holder },
      });
  };

  /** The one reader's place; a program has it from its first opening. */
  const desk: PointId = (
    control.points.byCode(DESK.code) ??
    control.points.save({ id: null, ...DESK })
  ).id;

  hooks.inUse.push((type, id) => {
    if (type === CONTACT_TYPE)
      return control.passes.list({ subject: { type, id }, limit: 1 }).length > 0
        ? "Girişi olan kişi silinmez; durumunu Pasif yapın."
        : null;
    return type === "units.unit" &&
      data.db
        .prepare(
          "SELECT 1 FROM entrycontrol_visit WHERE visited_object_id = ? AND deleted_at IS NULL LIMIT 1"
        )
        .get(id) !== undefined
      ? "Ziyaretçi kaydı olan yer silinmez."
      : null;
  });

  const answer = (
    {
      decision,
      direction,
      message,
      subject,
      warnings,
    }: Pick<
      GateCheck,
      "decision" | "direction" | "message" | "subject" | "warnings"
    >,
    pass: string
  ): GateAnswer => {
    const contact =
      subject === null ? null : party.contacts.get(subject.id as never);
    const stays =
      subject === null ? [] : staysOf(subject.id, clock.today()).toReversed();
    const stay = stays.find(({ state }) => state === "active") ?? stays[0];
    return {
      pass,
      isAllowed: decision === "allow",
      direction,
      message,
      warnings,
      person:
        contact === null
          ? null
          : {
              id: contact.id,
              name: contact.name,
              service: stay?.serviceName ?? null,
              endsOn: stay?.endsOn ?? null,
              remaining: stay?.unit === "entry" ? stay.remaining : null,
            },
    };
  };
  const view = tableView(data, {
    table: ENTRY_CONTROL_TABLES.visit,
    select: `t.visitor_name AS name, t.relation AS relation, t.plate AS plate, t.visited_object_id AS unit,
      o.code AS unit_name, t.visited_contact_id AS contact, c.name AS contact_name,
      ${localDay("t.entered_at")} AS day, t.entered_at AS entered_at, t.left_at AS left_at, t.left_at IS NULL AS inside`,
    joins:
      "LEFT JOIN asset_object o ON o.id = t.visited_object_id LEFT JOIN party_contact c ON c.id = t.visited_contact_id",
    booleans: ["inside"],
    sorts: { name: "t.visitor_name", entered_at: "t.entered_at" },
    filters: {
      unit: (value) => inClause("t.visited_object_id", value),
      day: (value) => rangeClause(localDay("t.entered_at"), value),
      inside: (value) => flagClause("t.left_at IS NULL", value),
    },
    name: "t.entered_at DESC",
  });
  const visitors: RecordService = {
    list: view.list,
    get: view.get,
    save: ({ id, values, version }, previous) => {
      const value = (field: string): unknown =>
        Object.hasOwn(values, field)
          ? values[field]
          : (previous?.[field] ?? null);
      const reference = (field: string, type: string): RecordRef | null => {
        const given = value(field) as string | null;
        return given === null ? null : { type, id: given };
      };
      return control.visits.save({
        id: id as never,
        ...(version === null ? {} : { version }),
        visitorName: value("name") as string,
        relation: (value("relation") ?? "") as string,
        plate: value("plate") as string | null,
        visitedObject: reference("unit", UNIT_TYPE),
        visitedContact: reference("contact", CONTACT_TYPE),
      }).id;
    },
    remove: ({ id, version }) => {
      control.visits.remove(id as never, version);
    },
  };

  return {
    visitors,
    leave: (visitor) => {
      const visit = control.visits.get(visitor as never);
      if (visit === null)
        throw membershipError("NOT_FOUND", "Ziyaretçi bulunamadı.");
      control.visits.leave(visit.id, visit.version);
    },
    enter: (code) => {
      handOver(code);
      const given = control.gate.scan({ pointId: desk, code });
      return answer(given, given.pass.id);
    },
    override: (pass, reason) => {
      const { pass: granted } = control.gate.override({
        passId: pass as PassId,
        reason,
      });
      return answer(granted, granted.id);
    },
    takeBack: (pass, reason) => {
      control.passes.reverse(pass as PassId, { reason });
    },
    inside: () =>
      control.gate.inside().flatMap(({ enteredAt, subject }) => {
        const contact = party.contacts.get(subject.id as never);
        return contact === null
          ? []
          : [{ contact: contact.id, name: contact.name, since: enteredAt }];
      }),
    passes: ({ contact, from, isRefused, limit, offset, search = "", to }) => {
      const where = `t.reverses_id IS NULL AND (?1 IS NULL OR t.passed_at >= strftime('%Y-%m-%dT%H:%M:%S', ?1, '-3 hours'))
        AND (?2 IS NULL OR t.passed_at < strftime('%Y-%m-%dT%H:%M:%S', ?2, '+1 day', '-3 hours'))
        AND (?3 IS NULL OR (t.subject_type = '${CONTACT_TYPE}' AND t.subject_id = ?3))
        AND (?4 = 0 OR t.decision = 'deny')
        AND (?5 = '' OR c.search LIKE '%' || ?5 || '%')`;
      const asked = [
        from ?? null,
        to ?? null,
        contact ?? null,
        Number(isRefused ?? false),
        foldTurkish(search),
      ];
      const { total } = data.db
        .prepare(
          `SELECT COUNT(*) AS total FROM entrycontrol_pass t LEFT JOIN party_contact c ON c.id = t.subject_id WHERE ${where}`
        )
        .get(...asked) as { total: number };
      const rows = data.db
        .prepare(
          `SELECT t.id, t.passed_at AS at, t.direction, t.decision, t.message, json_extract(t.warnings, '$[0].message') AS warning,
             c.id AS contact, c.name, t.reversed_by AS reversedBy,
             (SELECT o.reason FROM entrycontrol_override o WHERE o.granted_pass_id = t.id) AS override
           FROM entrycontrol_pass t LEFT JOIN party_contact c ON c.id = t.subject_id
           WHERE ${where} ORDER BY t.passed_at DESC, t.id DESC LIMIT ?6 OFFSET ?7`
        )
        .all(...asked, limit, offset) as (Omit<
        PassRow,
        "isAllowed" | "isTakenBack"
      > & { decision: string; reversedBy: string | null })[];
      return {
        total,
        rows: rows.map(({ decision, reversedBy, ...row }) => ({
          ...row,
          isAllowed: decision === "allow",
          isTakenBack: reversedBy !== null,
        })),
      };
    },
  };
};

export type { Gate, GateAnswer, PassRow };
export { createGate, localDay };

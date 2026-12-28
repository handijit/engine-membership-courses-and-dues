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

/** The kind of paper a person's photo is kept as (`document_kind`). */
const PHOTO_KIND = "photo";

/** What an entry's right is drawn for: a membership's day, so that coming back takes no second. */
const ENTRY_TYPE = "membership.entry";
const MOVEMENT_TYPE = "entitlement.movement";
const UNIT_TYPE = "asset.object";
/** The code of one who came without a card: their own, so that it is never another's. */
const personCode = (contact: string): string => `person:${contact}`;
/** The fewest digits that are a phone's and no card's, and the most names one asks among. */
const PHONE_DIGITS = 7;
const CHOICES = 8;
const DESK = { code: "GIRIS", name: "Giriş", kind: "screen" } as const;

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
    /** The content hash of their photo, the last one kept under "Vesikalık fotoğraf". */
    readonly photo: string | null;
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

type GateChoice = {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
};

type Gate = {
  readonly visitors: RecordService;
  readonly leave: (visitor: string) => void;
  readonly enter: (code: string) => GateAnswer;
  /** The people a name or a phone means when it is no card's code: whoever has no card with them. */
  readonly find: (text: string) => readonly GateChoice[];
  /** Lets in one picked by name, by the same rules as their card. */
  readonly enterPerson: (contact: string) => GateAnswer;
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
    /** Only the refused, or only those who passed; left out: both. */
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
    program,
    settings,
    services: { attachments, entitlements, party },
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
      const lesson = rosters.comingTo(facts.subject.id, facts.local);
      if (lesson === null) return null;
      attendance.mark(
        lesson.id,
        [{ contact: facts.subject.id, status: "present" }],
        "card"
      );
      return { type: SESSION_TYPE, id: lesson.id };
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
        ? "Girişi olan kişi silinmez; durumunu “Ayrıldı” yapın."
        : null;
    return type === "units.unit" &&
      data.db
        .prepare(
          "SELECT 1 FROM entrycontrol_visit WHERE visited_object_type = 'asset.object' AND visited_object_id = ? AND deleted_at IS NULL LIMIT 1"
        )
        .get(id) !== undefined
      ? `Ziyaretçi kaydı olan ${program.lower("unit")} silinmez.`
      : null;
  });

  const photoOf = (contact: string): string | null =>
    attachments
      .listDocuments({ entity: { type: CONTACT_TYPE, id: contact } })
      .filter(
        ({ category, current }) =>
          category === PHOTO_KIND && current?.kind === "image"
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .at(-1)?.current?.hash ?? null;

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
              photo: photoOf(contact.id),
            },
    };
  };
  const scan = (code: string): GateAnswer => {
    const given = control.gate.scan({
      pointId: desk,
      code,
      // The company's clock, as every other day the engine writes: a sample's past stays past.
      at: clock.now(),
    });
    return answer(given, given.pass.id);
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
        ...(version === null
          ? { enteredAt: clock.now() }
          : { version, enteredAt: previous?.["entered_at"] as string }),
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
      control.visits.leave(visit.id, visit.version, clock.now());
    },
    enter: (code) => {
      handOver(code);
      return scan(code);
    },
    find: (text) => {
      if (
        people.byCard(text) !== null ||
        control.credentials.byCode(text)?.active === true
      )
        return [];
      const digits = text.replace(/\D/g, "").replace(/^(?:90|0)/, "");
      const isPhone =
        /^[\d\s()+-]+$/.test(text) && digits.length >= PHONE_DIGITS;
      // A card's code has digits in it, a name has none.
      if (!isPhone && !/^[^\d]{2,}$/.test(text)) return [];
      return data.db
        .prepare(
          `SELECT id, name, NULLIF(phone_e164, '') AS phone FROM party_contact
           WHERE deleted_at IS NULL AND status = 'active'
             AND (CASE ?1 WHEN 1 THEN phone_e164 LIKE '%' || ?2 ELSE search LIKE '%' || ?2 || '%' END)
           ORDER BY name_sort, id LIMIT ${CHOICES}`
        )
        .all(
          Number(isPhone),
          isPhone ? digits : foldTurkish(text)
        ) as GateChoice[];
    },
    enterPerson: (contact) => {
      people.need(contact);
      const code = personCode(contact);
      if (control.credentials.byCode(code) === null)
        control.credentials.save({
          id: null,
          kind: "card",
          code,
          contact: { type: CONTACT_TYPE, id: contact },
        });
      return scan(code);
    },
    override: (pass, reason) => {
      const { pass: granted } = control.gate.override({
        passId: pass as PassId,
        reason,
        at: clock.now(),
      });
      return answer(granted, granted.id);
    },
    takeBack: (pass, reason) => {
      control.passes.reverse(pass as PassId, { reason });
    },
    inside: () =>
      control.gate.inside().map(({ enteredAt, subject: { id } }) => ({
        contact: id,
        name: people.need(id).name,
        since: enteredAt,
      })),
    passes: ({ contact, from, isRefused, limit, offset, search = "", to }) => {
      const where = `t.reverses_id IS NULL AND (?1 IS NULL OR t.passed_at >= strftime('%Y-%m-%dT%H:%M:%S', ?1, '-3 hours'))
        AND (?2 IS NULL OR t.passed_at < strftime('%Y-%m-%dT%H:%M:%S', ?2, '+1 day', '-3 hours'))
        AND (?3 IS NULL OR (t.subject_type = '${CONTACT_TYPE}' AND t.subject_id = ?3))
        AND (?4 IS NULL OR (t.decision = 'deny') = ?4)
        AND (?5 = '' OR c.search LIKE '%' || ?5 || '%')`;
      const asked = [
        from ?? null,
        to ?? null,
        contact ?? null,
        isRefused === undefined ? null : Number(isRefused),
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
             (SELECT o.reason FROM entrycontrol_override o WHERE o.granted_pass_id = t.id AND o.deleted_at IS NULL) AS override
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

export type { Gate, GateAnswer, GateChoice, PassRow };
export { createGate, localDay };

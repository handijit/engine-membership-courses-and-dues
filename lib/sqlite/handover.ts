import { createStore } from "@handijitcom/data/sqlite";
import { instantToZonedTime } from "@handijitcom/date";
import {
  lasting,
  membershipError,
} from "@handijitcom/engine-membership-courses-and-dues";
import { foldTurkish } from "@handijitcom/tr";
import { holidaysOn } from "@handijitcom/tr-codes";

import type { ArrivalMark, Attendance } from "./attendance";
import { frozenSql } from "./enrollment";
import type { People } from "./people";
import { GROUP_TYPE, minutesOf } from "./roster";
import type { Rosters } from "./roster";
import { MEMBERSHIP_TABLE } from "./schema";
import { CONTACT_TYPE } from "./services";
import type { MembershipWorld } from "./world";

/** How many of those who are late stand on Bugün by name; the box counts them all. */
const NAMED_LATE = 4;

/** From an hour on the way Günün akışı says it. */
const lateText = (minutes: number): string =>
  minutes < 60 ? `${String(minutes)} dakika` : lasting(minutes);

/** Where a person stands in the day. */
type FlowState = "expected" | "late" | "arrived" | "picked_up" | "absent";
type FlowView = "expected" | "late" | "arrived" | "picked_up" | "absent";

type FlowRow = {
  /** The person. */
  readonly id: string;
  readonly name: string;
  readonly groups: string;
  readonly expectedAt: string | null;
  readonly arrivedAt: string | null;
  readonly pickedUpAt: string | null;
  /** Who took them home. */
  readonly takenBy: string | null;
  readonly state: FlowState;
  /** Minutes past the hour they were expected at, once it is more than the rule allows. */
  readonly lateBy: number | null;
};

/** One of those a person may be handed to. */
type Taker = {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly kind: "guardian" | "pickup";
};

/** A day of a person's: when they came and who took them home. */
type PastDay = Pick<
  FlowRow,
  "id" | "arrivedAt" | "pickedUpAt" | "takenBy" | "state"
> & { readonly date: string };

/** What one arrival changed. */
type Arrival = {
  /** The day's row before it; null: nothing was written of them. */
  readonly was: {
    readonly status: string;
    readonly arrived_at: string | null;
  } | null;
  /** The mark it wrote in the lesson they came in for. */
  readonly mark: ArrivalMark | null;
};

type Handover = {
  readonly day: (query: {
    readonly view?: FlowView | undefined;
    readonly search?: string | undefined;
    readonly limit: number;
    readonly offset: number;
  }) => {
    readonly rows: readonly (FlowRow & {
      /** The only one they may be handed to, while they are here: no question is left to ask. */
      readonly taker: Pick<Taker, "id" | "name"> | null;
    })[];
    readonly total: number;
  };
  /** The days written of a person, the newest first. */
  readonly history: (query: {
    readonly contact: string;
    readonly limit: number;
    readonly offset: number;
  }) => { readonly rows: readonly PastDay[]; readonly total: number };
  readonly takers: (contact: string) => readonly Taker[];
  /** `at`: `HH:MM` of today; default now. */
  readonly arrive: (contact: string, at?: string) => void;
  readonly absent: (contact: string) => void;
  readonly handTo: (given: {
    readonly contact: string;
    readonly at?: string | undefined;
    /** One of `takers`; or else who came and what the guardian said. */
    readonly by?: string | null | undefined;
    readonly name?: string | null | undefined;
    readonly approval?: string | null | undefined;
  }) => void;
  /**
   * Takes the last step of a person's day back. An arrival goes with all it wrote: the day as it was
   * before, the lesson's mark and the right it took. False: the mark was changed since, and stays.
   */
  readonly takeBack: (contact: string) => boolean;
};

/** Whether classes without a timetable are open on a day: a weekday that is no public holiday. */
const isSchoolDay = (day: string): boolean => {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return (
    weekday !== 0 &&
    weekday !== 6 &&
    holidaysOn(day as never).every(({ halfDay }) => halfDay)
  );
};

/** `handover`: who is expected today, who came and when, and whom each was handed to. */
const createHandover = (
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
): Handover => {
  const { clock, data, hooks, program, settings } = world;
  const store = createStore(data, MEMBERSHIP_TABLE.pickup);

  const nowTime = (): string =>
    instantToZonedTime(Date.parse(clock.now())).time.slice(0, 5);
  const tolerance = (): number => settings.read("handover.late_min") as number;

  /**
   * Everyone of the day: the people of the groups that meet today (at their first lesson's hour, or
   * at the group's own when it has no timetable), and whoever else was written down.
   */
  const rowsOf = (contact: string | null = null): readonly FlowRow[] => {
    const today = clock.today();
    const now = minutesOf(nowTime());
    const allowed = tolerance();
    return (
      data.db
        .prepare(
          `WITH meeting AS (
             SELECT g.id, g.name, g.arrives_at,
               (SELECT MIN(substr(s.starts_at, 12, 5)) FROM scheduling_session s
                WHERE s.group_type = '${GROUP_TYPE}' AND s.group_id = g.id AND s.deleted_at IS NULL AND s.status <> 'cancelled'
                  AND s.starts_at BETWEEN ?1 || 'T00:00' AND ?1 || 'T23:59') AS lesson,
               EXISTS (SELECT 1 FROM scheduling_session s WHERE s.group_type = '${GROUP_TYPE}' AND s.group_id = g.id
                 AND s.deleted_at IS NULL) AS timetable
             FROM membership_group g WHERE g.status = 'open' AND g.deleted_at IS NULL
           ), due AS (
             SELECT m.contact_id AS contact, MIN(COALESCE(g.lesson, g.arrives_at)) AS at, GROUP_CONCAT(g.name, ', ') AS groups
             FROM meeting g JOIN membership_group_member m ON m.group_id = g.id
             WHERE (g.lesson IS NOT NULL OR (g.timetable = 0 AND ?2 = 1)) AND m.deleted_at IS NULL AND m.makeup = 0
               AND m.starts_on <= ?1 AND (m.ends_on IS NULL OR m.ends_on >= ?1)
               AND NOT EXISTS (SELECT 1 FROM membership_enrollment t WHERE t.id = m.enrollment_id AND ${frozenSql(today)})
             GROUP BY m.contact_id)
           SELECT c.id, c.name, COALESCE(d.groups, '') AS groups, COALESCE(p.expected_at, d.at) AS expectedAt,
             p.arrived_at AS arrivedAt, p.picked_up_at AS pickedUpAt, COALESCE(b.name, NULLIF(p.unlisted_name, '')) AS takenBy, p.status
           FROM party_contact c LEFT JOIN due d ON d.contact = c.id
             LEFT JOIN membership_pickup p ON p.contact_id = c.id AND p.on_date = ?1 AND p.deleted_at IS NULL
             LEFT JOIN party_contact b ON b.id = p.picked_by_contact_id
           WHERE (p.id IS NOT NULL OR (d.contact IS NOT NULL AND c.status = 'active')) AND c.deleted_at IS NULL
             AND (?3 IS NULL OR c.id = ?3)
           ORDER BY COALESCE(p.expected_at, d.at, '99:99'), c.name_sort, c.id`
        )
        .all(today, Number(isSchoolDay(today)), contact) as (Omit<
        FlowRow,
        "state" | "lateBy"
      > & { status: "arrived" | "picked_up" | "absent" | null })[]
    ).map(({ status, ...row }) => {
      const { arrivedAt, expectedAt } = row;
      const past =
        expectedAt === null || status === "absent"
          ? 0
          : (arrivedAt === null ? now : minutesOf(arrivedAt)) -
            minutesOf(expectedAt);
      const lateBy = past > allowed ? past : null;
      return {
        ...row,
        state: status ?? (lateBy === null ? "expected" : "late"),
        lateBy,
      };
    });
  };
  const rowOf = (contact: string) => {
    const { name } = people.need(contact);
    const [stored] = store.list({
      where: "contact_id = ? AND on_date = ?",
      params: [contact, clock.today()],
    });
    return { name, stored: stored ?? null };
  };
  const hourOf = (at: string | undefined, from = "00:00"): string => {
    const now = nowTime();
    const hour = at ?? now;
    if (hour > now)
      throw membershipError("INVALID", "Saat şimdiden sonra olamaz.", "at");
    if (hour < from)
      throw membershipError(
        "INVALID",
        `Teslim saati varıştan (${from}) önce olamaz.`,
        "at"
      );
    return hour;
  };
  const write = (
    contact: string,
    stored: Readonly<Record<string, unknown>> | null,
    values: Readonly<Record<string, unknown>>
  ): void => {
    if (stored === null)
      store.insert({
        contact_id: contact,
        on_date: clock.today(),
        expected_at: rowsOf(contact)[0]?.expectedAt ?? null,
        ...values,
      });
    else
      store.update(stored["id"] as string, stored["version"] as number, values);
  };
  const arrivalsOf = (
    stored: Readonly<Record<string, unknown>> | null
  ): readonly Arrival[] =>
    JSON.parse((stored?.["arrivals_json"] ?? "[]") as string) as Arrival[];
  const takers: Handover["takers"] = (contact) =>
    people
      .bonds(contact)
      .filter(
        ({ isTheirs, kind }) =>
          isTheirs && (kind === "guardian" || kind === "pickup")
      )
      .map(({ contact: id, kind, name, phone }) => ({
        id,
        name,
        phone,
        kind: kind as Taker["kind"],
      }))
      // One may be both a guardian and on the list.
      .filter(
        ({ id }, index, all) => all.findIndex((e) => e.id === id) === index
      );

  hooks.inUse.push((type, id) =>
    type === CONTACT_TYPE &&
    // Who picked a child up was linked to the child, then or still.
    data.db
      .prepare(
        `SELECT 1 FROM membership_pickup WHERE contact_id = ?1 AND deleted_at IS NULL
         UNION ALL SELECT 1 FROM party_contact_link l JOIN membership_pickup p ON p.contact_id = l.contact_id
           WHERE l.related_id = ?1 AND p.picked_by_contact_id = ?1 AND p.deleted_at IS NULL LIMIT 1`
      )
      .get(id) !== undefined
      ? "Varış ya da teslim kaydı olan kişi silinmez; durumunu “Ayrıldı” yapın."
      : null
  );
  hooks.waiting.push(() =>
    program.isModuleOn("handover")
      ? rowsOf()
          .filter(({ state }) => state === "late")
          .slice(0, NAMED_LATE)
          .map(({ expectedAt, groups, id, lateBy, name }) => ({
            id: `late ${id}`,
            text: name,
            detail: `${groups} · ${expectedAt as string} bekleniyordu, ${lateText(lateBy as number)} geçti`,
            contact: id,
            isLate: true,
          }))
      : []
  );

  return {
    day: ({ limit, offset, search = "", view }) => {
      const asked = foldTurkish(search);
      const rows = rowsOf().filter(
        ({ groups, name, state }) =>
          (view === undefined ||
            state === view ||
            // One who is late is still waited for.
            (view === "expected" && state === "late")) &&
          foldTurkish(`${name} ${groups}`).includes(asked)
      );
      return {
        rows: rows.slice(offset, offset + limit).map((row) => {
          const [first, ...others] =
            row.state === "arrived" ? takers(row.id) : [];
          return {
            ...row,
            taker:
              first === undefined || others.length > 0
                ? null
                : { id: first.id, name: first.name },
          };
        }),
        total: rows.length,
      };
    },
    history: ({ contact, limit, offset }) => ({
      rows: data.db
        .prepare(
          `SELECT p.id, p.on_date AS date, p.arrived_at AS arrivedAt, p.picked_up_at AS pickedUpAt,
             COALESCE(b.name, NULLIF(p.unlisted_name, '')) AS takenBy, p.status AS state
           FROM membership_pickup p LEFT JOIN party_contact b ON b.id = p.picked_by_contact_id
           WHERE p.contact_id = ? AND p.deleted_at IS NULL ORDER BY p.on_date DESC LIMIT ? OFFSET ?`
        )
        .all(contact, limit, offset) as PastDay[],
      total: store.count({ where: "contact_id = ?", params: [contact] }),
    }),
    takers,
    arrive: (contact, at) => {
      const { name, stored } = rowOf(contact);
      if (stored?.["status"] === "picked_up")
        throw membershipError(
          "WRONG_STATUS",
          `${name} bugün teslim edildi; önce teslimi geri alın.`
        );
      const hour = hourOf(at);
      // Coming in is being there: the lesson that starts or goes on is marked by it.
      const date = clock.today();
      const lesson = rosters.comingTo(contact, { date, time: hour });
      const mark =
        lesson === null
          ? null
          : attendance.arrive(lesson, {
              contact,
              status:
                minutesOf(hour) >
                minutesOf(lesson.startsAt.slice(11)) + tolerance()
                  ? "late"
                  : "present",
            });
      const was =
        stored === null
          ? null
          : { status: stored["status"], arrived_at: stored["arrived_at"] };
      write(contact, stored, {
        status: "arrived",
        arrived_at: hour,
        arrivals_json: JSON.stringify([...arrivalsOf(stored), { was, mark }]),
      });
    },
    absent: (contact) => {
      const { name, stored } = rowOf(contact);
      if (stored !== null && stored["status"] !== "absent")
        throw membershipError(
          "WRONG_STATUS",
          `${name} bugün geldi; önce varışını geri alın.`
        );
      if (stored === null) write(contact, stored, { status: "absent" });
    },
    handTo: ({ approval, at, by, contact, name: taker }) => {
      const { name, stored } = rowOf(contact);
      if (stored?.["status"] !== "arrived")
        throw membershipError(
          "WRONG_STATUS",
          stored?.["status"] === "picked_up"
            ? `${name} bugün teslim edildi.`
            : `Önce ${name} için Geldi'ye basın.`
        );
      if (by != null && !takers(contact).some(({ id }) => id === by))
        throw membershipError(
          "INVALID",
          "Bu kişi teslim alabilecekler arasında değil; velinin onayını yazın.",
          "by"
        );
      if (by == null && !taker)
        throw membershipError("INVALID", "Teslim alanı seçin.", "by");
      if (by == null && !approval)
        throw membershipError(
          "INVALID",
          "Velinin onayını yazın: kim, nasıl onayladı.",
          "approval"
        );
      write(contact, stored, {
        status: "picked_up",
        picked_up_at: hourOf(at, stored["arrived_at"] as string),
        picked_by_contact_id: by ?? null,
        unlisted_name: by == null ? taker : null,
        parent_approval: by == null ? approval : null,
      });
    },
    takeBack: (contact) => {
      const { name, stored } = rowOf(contact);
      if (stored === null)
        throw membershipError(
          "WRONG_STATUS",
          `${name} için bugün yazılmış bir şey yok.`
        );
      if (stored["status"] === "picked_up") {
        write(contact, stored, {
          status: "arrived",
          picked_up_at: null,
          picked_by_contact_id: null,
          unlisted_name: null,
          parent_approval: null,
        });
        return true;
      }
      const arrivals = arrivalsOf(stored);
      const last = arrivals.at(-1);
      const isWhole =
        last === undefined ||
        last.mark === null ||
        attendance.takeBack(contact, last.mark);
      if (last === undefined || last.was === null)
        store.remove(stored["id"] as string, stored["version"] as number);
      else
        write(contact, stored, {
          ...last.was,
          arrivals_json: JSON.stringify(arrivals.slice(0, -1)),
        });
      return isWhole;
    },
  };
};

export type { FlowRow, Handover, Taker };
export { createHandover };

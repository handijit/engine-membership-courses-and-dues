import { addDays } from "@handijitcom/date";
import { createStore } from "@handijitcom/data/sqlite";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import {
  membershipError,
  PERIOD,
  periodIn,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { DuesPeriod } from "@handijitcom/engine-membership-courses-and-dues";

import { duesKey } from "./dues";
import type { Dues } from "./dues";
import type { Enrollments } from "./enrollment";
import type { Groups } from "./groups";
import type { Levels } from "./levels";
import { isPeriodic } from "./pricing";
import type { Pricing } from "./pricing";
import { MEMBERSHIP_TABLE } from "./schema";
import type { MembershipWorld } from "./world";
import { dayText } from "./rows";

/** The period people go on to: one that is there, or one opened with the closing. */
type NextPeriod =
  | { readonly id: string }
  | {
      readonly name: string;
      readonly startsOn: string;
      readonly endsOn: string;
    };

/** What the user decided of one person of a group. */
type Choice = {
  readonly stay: string;
  /** Goes up a level. */
  readonly isUp: boolean;
  /** The group of the new period (`Target.key`); null: they do not go on. */
  readonly target: string | null;
};

type TermAsk = {
  readonly period: string;
  /** Null: nobody goes on. */
  readonly next: NextPeriod | null;
  /** Left out: what the engine proposes. */
  readonly rows?: readonly Choice[] | undefined;
};

/**
 * A group people may go on in: one of the new period by its id, or one the closing opens after an
 * old one, at its level (`same:<id>`) or at the next (`up:<id>`).
 */
type Target = {
  readonly key: string;
  readonly name: string;
  readonly capacity: number | null;
  /** Who is in it already. */
  readonly members: number;
  readonly isNew: boolean;
};

/**
 * `renew`: a new enrolment with its fee; `stay`: the enrolment goes on past the period, only its
 * group changes; `join`: in the group without an enrolment.
 */
type CarryKind = "renew" | "stay" | "join";

type TermPerson = Choice & {
  readonly contact: string;
  readonly name: string;
  readonly score: number | null;
  readonly attendancePct2: number | null;
  /** Why they are not ready for the next level; null when they are, or no level is asked. */
  readonly why: string | null;
  /** Moved up in this period already. */
  readonly isMoved: boolean;
  /** Has a group in the new period already. */
  readonly isPlaced: boolean;
  readonly kind: CarryKind;
  readonly service: string | null;
  /** The new enrolment's fee; 0 when none is asked. */
  readonly amount: number;
  /** The fee is of every month (or quarter, or year), not of the whole. */
  readonly isPeriodic: boolean;
};

type TermGroup = {
  readonly id: string;
  readonly name: string;
  readonly level: string | null;
  /** Null: no level follows, or levels are not asked. */
  readonly next: string | null;
  /** The target of those who stay at the level, and of those who go up. */
  readonly same: string;
  readonly up: string | null;
  readonly people: readonly TermPerson[];
};

type TermPlan = {
  /** Its lessons whose roll nobody called: they keep the period open. */
  readonly unrolled: number;
  readonly groups: readonly TermGroup[];
  readonly targets: readonly Target[];
};

type TermDone = {
  readonly next: string | null;
  readonly up: number;
  readonly carried: number;
  readonly left: number;
};

type Term = {
  readonly preview: (ask: TermAsk) => TermPlan;
  readonly close: (
    ask: TermAsk & { readonly rows: readonly Choice[] }
  ) => TermDone;
};

type PeriodRow = {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly starts_on: string;
  readonly ends_on: string;
  readonly closed_at: string | null;
};
type OldGroup = {
  readonly id: string;
  readonly code_key: string;
  readonly name: string;
  readonly capacity: number | null;
  readonly service: string | null;
  readonly level: string | null;
};
type NewGroup = OldGroup & { readonly members: number };
type StayRow = {
  readonly id: string;
  readonly group: string;
  readonly contact: string;
  readonly name: string;
  readonly enrollment: string | null;
  readonly isPlaced: number;
};

/** What the closing needs of a stay beside what the user sees. */
type Link = {
  readonly enrollment: string | null;
  readonly newService: string | null;
};

/** `term`: a period's end. Who goes up a level, who goes on to the new period, and the lock. */
const createTerm = (
  world: MembershipWorld,
  {
    dues,
    enrollments,
    groups,
    levels,
    pricing,
  }: {
    readonly dues: Dues;
    readonly enrollments: Enrollments;
    readonly groups: Groups;
    readonly levels: Levels;
    readonly pricing: Pricing;
  }
): Term => {
  const { clock, data, hooks, program } = world;
  const periods = createStore(data, MEMBERSHIP_TABLE.period);
  const stays = createStore(data, MEMBERSHIP_TABLE.group_member);
  const groupRows = createStore(data, MEMBERSHIP_TABLE.group);
  const all = <Row>(sql: string, ...params: (string | null)[]): Row[] =>
    data.db.prepare(sql).all(...params) as Row[];

  const periodOf = (id: string): PeriodRow => {
    const row = periods.get(id) as PeriodRow | undefined | null;
    if (!row)
      throw membershipError(
        "NOT_FOUND",
        `${program.term("period")} bulunamadı.`
      );
    if (row.closed_at !== null)
      throw membershipError(
        "PERIOD_LOCKED",
        `Bu ${program.lower("period")} zaten kapatılmış.`
      );
    return row;
  };
  const oldGroups = (period: string): readonly OldGroup[] =>
    all<OldGroup>(
      `SELECT id, code_key, name, capacity, service_id AS service, level_id AS level
       FROM membership_group WHERE period_id = ? AND deleted_at IS NULL ORDER BY name_sort, id`,
      period
    );
  /** The next step of a level's track; undefined when it is the last. */
  const levelAfter = (level: string) =>
    all<{ id: string; name: string; old: string }>(
      `SELECT n.id, n.name, l.name AS old FROM membership_level l
         JOIN membership_level n ON n.track_key = l.track_key AND n.order_no > l.order_no AND n.deleted_at IS NULL
       WHERE l.id = ? ORDER BY n.order_no LIMIT 1`,
      level
    )[0];
  /** The service taught at a level when there is one alone. */
  const serviceOf = (level: string): string | null => {
    const found = all<{ id: string }>(
      "SELECT id FROM membership_service WHERE level_id = ? AND active = 1 AND deleted_at IS NULL LIMIT 2",
      level
    );
    return found.length === 1 ? (found[0] as { id: string }).id : null;
  };

  /** The groups people may go on to, and what each opens as. */
  const targetsOf = (old: readonly OldGroup[], next: string | null) => {
    const there =
      next === null
        ? []
        : all<NewGroup>(
            `SELECT g.id, g.code_key, g.name, g.capacity, g.service_id AS service, g.level_id AS level,
               (SELECT COUNT(*) FROM membership_group_member m WHERE m.group_id = g.id AND m.deleted_at IS NULL
                  AND m.makeup = 0) AS members
             FROM membership_group g WHERE g.period_id = ? AND g.status <> 'closed' AND g.deleted_at IS NULL
             ORDER BY g.name_sort, g.id`,
            next
          );
    const targets = new Map<string, NewGroup & { readonly isNew: boolean }>(
      there.map((group) => [group.id, { ...group, isNew: false }])
    );
    const same = (group: OldGroup): string => {
      const twin = there.find(({ code_key: code }) => code === group.code_key);
      const key = twin?.id ?? `same:${group.id}`;
      if (twin === undefined)
        targets.set(key, { ...group, members: 0, isNew: true });
      return key;
    };
    const sames = new Map(old.map((group) => [group.id, same(group)]));
    const ups = new Map<string, string>();
    for (const group of old) {
      const step = group.level === null ? undefined : levelAfter(group.level);
      if (step === undefined) continue;
      const ready = [...targets].find(([, { level }]) => level === step.id);
      const key = ready?.[0] ?? `up:${group.id}`;
      if (ready === undefined)
        targets.set(key, {
          ...group,
          name: group.name.includes(step.old)
            ? group.name.replace(step.old, step.name)
            : `${group.name} · ${step.name}`,
          level: step.id,
          service: serviceOf(step.id) ?? group.service,
          members: 0,
          isNew: true,
        });
      ups.set(group.id, key);
    }
    return { sames, targets, ups };
  };

  /** The people in a period's groups at its end, each with the enrolment that brought them. */
  const staysOf = (period: PeriodRow, next: string | null) =>
    all<StayRow>(
      `SELECT m.id, m.group_id AS "group", m.contact_id AS contact, c.name,
         COALESCE((SELECT e.id FROM membership_enrollment e WHERE e.id = m.enrollment_id AND e.status = 'active'
             AND e.deleted_at IS NULL),
           (SELECT e.id FROM membership_enrollment e WHERE e.contact_id = m.contact_id AND e.period_id = ?1
             AND e.status = 'active' AND e.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM membership_group_member x
               WHERE x.enrollment_id = e.id AND x.deleted_at IS NULL AND (x.ends_on IS NULL OR x.ends_on >= ?2))
             ORDER BY e.starts_on DESC, e.id DESC LIMIT 1)) AS enrollment,
         EXISTS (SELECT 1 FROM membership_group_member n JOIN membership_group h ON h.id = n.group_id
           WHERE n.contact_id = m.contact_id AND n.deleted_at IS NULL AND n.makeup = 0 AND h.period_id = ?3) AS isPlaced
       FROM membership_group_member m JOIN membership_group g ON g.id = m.group_id
         JOIN party_contact c ON c.id = m.contact_id
       WHERE g.period_id = ?1 AND g.deleted_at IS NULL AND m.deleted_at IS NULL AND m.makeup = 0
         AND (m.ends_on IS NULL OR m.ends_on >= ?2)
       ORDER BY c.name_sort, c.id, m.id`,
      period.id,
      period.ends_on,
      next
    );

  const startOf = (period: PeriodRow, next: NextPeriod): string => {
    const startsOn = "id" in next ? periodOf(next.id).starts_on : next.startsOn;
    if (startsOn <= period.ends_on)
      throw membershipError(
        "INVALID",
        `Yeni ${program.lower("period")}, ${period.name} bittikten sonra başlar.`,
        "next"
      );
    return startsOn;
  };

  /** What becomes of each person: the user's choice, or else what the marks and the groups say. */
  const plan = ({ next, period: id, rows }: TermAsk) => {
    const period = periodOf(id);
    const startsOn = next === null ? null : startOf(period, next);
    const nextId = next !== null && "id" in next ? next.id : null;
    const old = oldGroups(period.id);
    const { sames, targets, ups } = targetsOf(old, nextId);
    const chosen =
      rows && new Map(rows.map((choice) => [choice.stay, choice] as const));
    const people = staysOf(period, nextId);
    const links = new Map<string, Link>();
    const asksLevels = program.isModuleOn("assessment");
    const isChanged = (): boolean =>
      chosen !== undefined &&
      (chosen.size !== people.length ||
        people.some(({ id: stay }) => !chosen.has(stay)));
    if (isChanged())
      throw membershipError(
        "CONFLICT",
        `${program.term("group.plural")} ve kişileri değişti; listeyi yeniden açın.`
      );
    const planned = old.map((group) => {
      const proposal =
        asksLevels && group.level !== null
          ? levels.propose(group.id, period.id)
          : null;
      const known = new Map(
        (proposal?.people ?? []).map((mover) => [mover.contact, mover])
      );
      const own = people
        .filter((stay) => stay.group === group.id)
        .map((stay): TermPerson => {
          const mover = known.get(stay.contact);
          const isMoved = (mover?.moved ?? null) !== null;
          const isReady =
            mover !== undefined && (isMoved || mover.why === null);
          const proposed: Choice = {
            stay: stay.id,
            isUp: isReady && proposal?.next !== null,
            // Whoever finished the last level is done, unless the user says otherwise.
            target:
              startsOn === null ||
              stay.isPlaced === 1 ||
              (isReady && proposal?.next === null)
                ? null
                : ((isReady ? ups.get(group.id) : undefined) ??
                  (sames.get(group.id) as string)),
          };
          const choice = chosen?.get(stay.id) ?? proposed;
          const target =
            choice.target === null || startsOn === null
              ? null
              : targets.get(choice.target);
          if (target === undefined)
            throw membershipError(
              "CONFLICT",
              `Yeni ${program.lower("period")} için ${program.lower("group.plural")} değişti; listeyi yeniden açın.`
            );
          const enrollment =
            stay.enrollment === null ? null : enrollments.need(stay.enrollment);
          const taken = enrollment?.["service"] as string | undefined;
          // Who took what the group teaches takes what the new one teaches; another choice stays theirs.
          const newService =
            taken === undefined
              ? null
              : taken === group.service
                ? (target?.service ?? taken)
                : taken;
          const service = newService === null ? null : pricing.need(newService);
          const goesOn = (): boolean =>
            !isPeriodic(pricing.need(taken as string)) &&
            (enrollment?.["ends_on"] === null ||
              (enrollment?.["ends_on"] as string) >= (startsOn as string));
          const kind: CarryKind =
            service === null
              ? "join"
              : startsOn !== null && goesOn()
                ? "stay"
                : "renew";
          links.set(stay.id, { enrollment: stay.enrollment, newService });
          return {
            ...choice,
            target: target === null ? null : choice.target,
            contact: stay.contact,
            name: stay.name,
            score: mover?.score ?? null,
            attendancePct2: mover?.attendancePct2 ?? null,
            why: mover?.why ?? null,
            isMoved,
            isPlaced: stay.isPlaced === 1,
            kind,
            service: (service?.["name"] as string | undefined) ?? null,
            amount: 0,
            isPeriodic: service !== null && isPeriodic(service),
          };
        });
      return {
        group,
        level: proposal?.level ?? null,
        next: proposal?.next ?? null,
        same: sames.get(group.id) as string,
        up: ups.get(group.id) ?? null,
        people: own,
      };
    });
    const together = new Set(
      planned
        .flatMap((each) => each.people)
        .filter(({ target }) => target !== null)
        .map(({ contact }) => contact)
    );
    const priced = planned.map((each) => ({
      ...each,
      people: each.people.map((person) =>
        person.target === null || person.kind !== "renew"
          ? person
          : {
              ...person,
              amount: enrollments.nextPrice(
                enrollments.need(
                  (links.get(person.stay) as Link).enrollment as string
                ),
                {
                  service: (links.get(person.stay) as Link)
                    .newService as string,
                  startsOn: startsOn as string,
                  together,
                }
              ).net,
            }
      ),
    }));
    return { period, startsOn, planned: priced, targets, together, links };
  };

  /** The lessons of a period's groups nobody called the roll of, those still to come among them. */
  const unrolledOf = (period: string): number =>
    (
      all<{ count: number }>(
        `SELECT COUNT(*) AS count FROM scheduling_session s JOIN membership_group g ON g.id = s.group_id
         WHERE g.period_id = ? AND s.status = 'planned' AND s.deleted_at IS NULL`,
        period
      )[0] as { count: number }
    ).count;

  /** The last day an enrolment is charged for, when its dues went past a day. */
  const chargedTo = (enrollment: string, day: string): string => {
    const { billing, startsOn } = dues.payer(enrollment);
    return dues
      .accruals(enrollment)
      .filter(({ key }) => key?.startsWith(duesKey(enrollment, "")) === true)
      .map(
        ({ period: month }) =>
          (
            periodIn({
              period: billing as DuesPeriod,
              startsOn,
              month: month as string,
            }) as { to: string }
          ).to
      )
      .reduce((last, to) => (to > last ? to : last), day);
  };

  /** Dues end with the period; what was bought for longer leaves it and goes on. */
  const settle = (period: PeriodRow): void => {
    const past = all<{ id: string; billing: string }>(
      `SELECT e.id, s.billing_period AS billing FROM membership_enrollment e
         JOIN membership_service s ON s.id = e.service_id LEFT JOIN membership_group g ON g.id = e.group_id
       WHERE ?1 IN (e.period_id, g.period_id) AND e.status = 'active' AND e.deleted_at IS NULL
         AND (e.ends_on IS NULL OR e.ends_on > ?2)`,
      period.id,
      period.ends_on
    );
    for (const { billing, id } of past)
      enrollments.put(
        id,
        isPeriodic({ billing_period: billing })
          ? { ends_on: chargedTo(id, period.ends_on) }
          : { period_id: null }
      );
  };

  /** Opens the groups people go on to, those not there yet; answers every key's group. */
  const openGroups = (
    going: readonly TermPerson[],
    targets: ReadonlyMap<string, NewGroup & { readonly isNew: boolean }>,
    period: string
  ): ReadonlyMap<string, string> => {
    const opened = new Map<string, string>();
    for (const { target: key } of going) {
      if (key === null || opened.has(key)) continue;
      const target = targets.get(key) as NewGroup & { readonly isNew: boolean };
      if (!target.isNew) {
        opened.set(key, target.id);
        continue;
      }
      const old = groups.record.get(target.id) as RecordServiceRow;
      opened.set(
        key,
        groups.record.save(
          {
            id: null,
            version: null,
            values: {
              ...old,
              // The same group keeps its code from period to period.
              ...(key.startsWith("up:") ? { code: null } : {}),
              name: target.name,
              level: target.level,
              service: target.service,
              period,
              status: "open",
            },
          },
          null
        )
      );
    }
    return opened;
  };

  const carry = (
    { contact, kind }: TermPerson,
    { enrollment, newService }: Link,
    {
      group,
      period,
      startsOn,
      together,
    }: Record<"group" | "period" | "startsOn", string> & {
      readonly together: ReadonlySet<string>;
    }
  ): void => {
    if (kind !== "renew") {
      if (enrollment !== null)
        enrollments.put(enrollment, { group_id: group, period_id: period });
      groups.move({
        contact,
        from: null,
        to: group,
        on: startsOn,
        reason: "",
        isSure: true,
        enrollment,
      });
      return;
    }
    const last = enrollments.need(enrollment as string)["ends_on"] as string;
    const { enrollment: renewed } = enrollments.carry({
      enrollment: enrollment as string,
      group,
      service: newService as string,
      // Days already charged are not charged again.
      startsOn: last >= startsOn ? addDays(last, 1) : startsOn,
      together,
    });
    for (const stay of stays.list({
      where: "enrollment_id = ?",
      params: [renewed],
    }))
      stays.update(stay["id"] as string, stay["version"] as number, {
        starts_on: startsOn,
      });
  };

  // One line at most, and the first: Bugün draws only the first few that wait.
  hooks.waiting.unshift(() =>
    program.isModuleOn("term")
      ? all<{ id: string; name: string; day: string }>(
          `SELECT id, name, ends_on AS day FROM membership_period
           WHERE closed_at IS NULL AND deleted_at IS NULL AND ends_on < ? ORDER BY ends_on, id LIMIT 1`,
          clock.today()
        ).map(({ day, id, name }) => ({
          id: `term-${id}`,
          text: `${name} bitti, kapatılmadı`,
          detail: `Son günü ${dayText(day)}`,
          contact: null,
          period: id,
        }))
      : []
  );

  return {
    preview: (ask) => {
      const { period, planned, targets } = plan(ask);
      return {
        unrolled: unrolledOf(period.id),
        groups: planned.map(({ group, level, next, people, same, up }) => ({
          id: group.id,
          name: group.name,
          level,
          next,
          same,
          up,
          people,
        })),
        targets: [...targets].map(
          ([key, { capacity, isNew, members, name }]) => ({
            key,
            name,
            capacity,
            members,
            isNew,
          })
        ),
      };
    },
    close: (ask) => {
      const { period, planned, startsOn, targets, together, links } = plan(ask);
      if (clock.today() < period.ends_on)
        throw membershipError(
          "BLOCKED",
          `${program.term("period")} henüz bitmedi; bittiği gün ya da sonrasında kapatılır.`
        );
      const unrolled = unrolledOf(period.id);
      if (unrolled > 0)
        throw membershipError(
          "BLOCKED",
          `${String(unrolled)} ${program.lower("lesson.gen")} yoklaması alınmadı. Yoklamalarını alın ya da iptal edin.`
        );
      const people = planned.flatMap((each) => each.people);
      let up = 0;
      for (const { group, people: own } of planned) {
        const contacts = own
          .filter(({ isMoved, isUp }) => isUp && !isMoved)
          .map(({ contact }) => contact);
        if (contacts.length > 0)
          up += levels.move({
            contacts,
            group: group.id,
            period: period.id,
          }).length;
      }
      settle(period);
      const { next } = ask;
      const nextId =
        next === null
          ? null
          : "id" in next
            ? next.id
            : world.record(PERIOD.id).save(
                {
                  id: null,
                  version: null,
                  values: {
                    name: next.name,
                    kind: period.kind,
                    starts_on: next.startsOn,
                    ends_on: next.endsOn,
                  },
                },
                null
              );
      const going = people.filter(({ target }) => target !== null);
      if (nextId !== null) {
        const opened = openGroups(going, targets, nextId);
        for (const person of going)
          carry(person, links.get(person.stay) as Link, {
            group: opened.get(person.target as string) as string,
            period: nextId,
            startsOn: startsOn as string,
            together,
          });
      }
      for (const { id: group } of planned.map((each) => each.group)) {
        for (const stay of stays.list({
          where: "group_id = ? AND (ends_on IS NULL OR ends_on > ?)",
          params: [group, period.ends_on],
        })) {
          const from = stay["starts_on"] as string;
          stays.update(stay["id"] as string, stay["version"] as number, {
            ends_on: from > period.ends_on ? from : period.ends_on,
          });
        }
        const row = groupRows.get(group) as { version: number };
        groupRows.update(group, row.version, { status: "closed" });
      }
      // The lock is the last write: from here on nothing of the period changes.
      periods.update(
        period.id,
        (periods.get(period.id) as { version: number }).version,
        { closed_at: clock.now() }
      );
      return {
        next: nextId,
        up,
        carried: going.length,
        left: people.length - going.length,
      };
    },
  };
};

export type { Term };
export { createTerm };

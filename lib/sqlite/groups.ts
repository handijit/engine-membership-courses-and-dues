import { uniqueKey } from "@handijitcom/data";
import { addDays } from "@handijitcom/date";
import { createSequences, createStore } from "@handijitcom/data/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  groupMisfits,
  membershipError,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { GroupMisfit } from "@handijitcom/engine-membership-courses-and-dues";
import { sortKeyTr } from "@handijitcom/tr";

import type { People } from "./people";
import { MEMBERSHIP_TABLE } from "./schema";
import { tableRecord } from "@handijitcom/engine-kit/sqlite";
import { GROUP_TYPE } from "./roster";
import { nameOf } from "./rows";
import { codeOf, holderOf } from "./taken";
import { refuseUsed } from "./hooks";
import type { MembershipWorld } from "./world";

const LAST_DAY = "9999-12-31";

/** The people of a group (`t`) on a day, make-up visitors aside, as SQL. */
const membersOn = (on: string): string =>
  `(SELECT COUNT(*) FROM membership_group_member m WHERE m.group_id = t.id AND m.deleted_at IS NULL
     AND m.makeup = 0 AND m.starts_on <= '${on}' AND (m.ends_on IS NULL OR m.ends_on >= '${on}'))`;

type GroupRow = {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly level_id: string | null;
  readonly level: string | null;
  readonly instructor: string | null;
  readonly service_id: string | null;
  readonly service: string | null;
  readonly period_id: string | null;
  readonly closed_at: string | null;
  readonly capacity: number | null;
  readonly staff_ratio: number | null;
  readonly birth_year_from: number | null;
  readonly birth_year_to: number | null;
  readonly members: number;
};

/** A stay of a person in a group. */
type Stay = {
  readonly id: string;
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
  readonly birthDate: string | null;
  readonly group: string;
  readonly groupName: string;
  readonly from: string;
  readonly to: string | null;
  readonly reason: string | null;
  readonly isNow: boolean;
  /** Whether anything is asked of them: an enrolment that runs. */
  readonly isEnrolled: boolean;
};

/** An open group as it suits a person. */
type Suggestion = {
  readonly id: string;
  readonly name: string;
  readonly level: string | null;
  readonly instructor: string | null;
  /** What its people take: the wizard needs no second choice. */
  readonly service: string | null;
  readonly serviceName: string | null;
  readonly members: number;
  readonly capacity: number | null;
  readonly misfits: readonly GroupMisfit[];
};

type Move = {
  readonly contact: string;
  /** Null: the person was in none. */
  readonly from: string | null;
  /** Null: the person leaves. */
  readonly to: string | null;
  readonly on: string;
  readonly reason: string;
  /** The user saw that the group is full or does not suit the person, and goes on. */
  readonly isSure: boolean;
  /** The enrolment that brings the person in. */
  readonly enrollment?: string | null;
};

type Groups = {
  readonly record: RecordService;
  /** Null: one who has no card yet, known by the day they were born. */
  readonly suggest: (
    contact: string | null,
    birthDate?: string | null
  ) => readonly Suggestion[];
  /** The stays of a group's people, or of a person: those of today first. */
  readonly stays: (of: {
    readonly group?: string;
    readonly contact?: string;
  }) => readonly Stay[];
  readonly move: (move: Move) => void;
};

const misfitText = (misfit: GroupMisfit, level: string): string =>
  ({
    birth_year: "doğum yılı uymuyor",
    level: `${level} farklı`,
    full: "yer yok",
  })[misfit];

const createGroups = (
  { clock, data, hooks, program }: MembershipWorld,
  people: People
): Groups => {
  const members = createStore(data, MEMBERSHIP_TABLE.group_member);
  const numbers = createSequences(data);

  const COPIED = [
    "name",
    "kind",
    "capacity",
    "staff_ratio",
    "birth_year_from",
    "birth_year_to",
    "arrives_at",
    "status",
  ];
  const record = tableRecord(data, {
    table: MEMBERSHIP_TABLE.group,
    select: () => {
      const count = membersOn(clock.today());
      return `t.code AS code, ${COPIED.map((column) => `t.${column} AS ${column}`).join(", ")},
        t.period_id AS period, t.service_id AS service, t.level_id AS level,
        t.instructor_id AS instructor, t.room_object_id AS room, t.scope_value AS skill,
        ${nameOf("membership_period", "t.period_id")} AS period_name,
        ${nameOf("membership_service", "t.service_id")} AS service_name,
        ${nameOf("membership_level", "t.level_id")} AS level_name,
        ${nameOf("employee_staff", "t.instructor_id")} AS instructor_name,
        ${nameOf("asset_object", "t.room_object_id")} AS room_name,
        ${nameOf("employee_skill", "t.scope_value")} AS skill_name,
        ${count} AS members,
        CASE WHEN t.capacity IS NULL THEN CAST(${count} AS TEXT) ELSE ${count} || ' / ' || t.capacity END AS fill`;
    },
    filters: {
      status: "t.status",
      period: "t.period_id",
      level: "t.level_id",
      instructor: "t.instructor_id",
    },
    sorts: { code: "t.code_key" },
    write: ({ value, previous }) => {
      const code = codeOf(
        value("code") as string | null,
        () => numbers.next("membership.group", { prefix: "G", width: 3 }).text,
        // A code is one of its period's.
        (given) =>
          holderOf(
            data,
            "membership_group",
            {
              period_id: value("period") as string | null,
              code_key: uniqueKey(given),
            },
            previous?.id
          )
      );
      const capacity = value("capacity") as number | null;
      if (previous !== null && previous["capacity"] !== capacity)
        hooks.events.emit({
          type: "membership.group.resized",
          group: previous.id,
          capacity,
        });
      return {
        ...Object.fromEntries(COPIED.map((column) => [column, value(column)])),
        code,
        code_key: uniqueKey(code),
        name_sort: sortKeyTr(value("name") as string),
        period_id: value("period"),
        service_id: value("service"),
        level_id: value("level"),
        instructor_id: value("instructor"),
        room_object_id: value("room"),
        scope_value: value("skill"),
      };
    },
    canRemove: ({ id }) => {
      refuseUsed(hooks, GROUP_TYPE, id);
    },
  });

  const rows = (where: string, on: string, ...params: string[]): GroupRow[] =>
    data.db
      .prepare(
        `SELECT t.id, t.name, t.status, t.level_id, l.name AS level, e.name AS instructor,
           t.service_id, ${nameOf("membership_service", "t.service_id")} AS service, t.period_id, p.closed_at, t.capacity, t.staff_ratio, t.birth_year_from, t.birth_year_to,
           ${membersOn(on)} AS members
         FROM membership_group t LEFT JOIN membership_period p ON p.id = t.period_id
           LEFT JOIN membership_level l ON l.id = t.level_id
           LEFT JOIN employee_staff e ON e.id = t.instructor_id
         WHERE t.deleted_at IS NULL AND ${where} ORDER BY t.name_sort, t.id`
      )
      .all(...params) as GroupRow[];
  const need = (groupId: string, on: string): GroupRow => {
    const [row] = rows("t.id = ?", on, groupId);
    if (row === undefined)
      throw membershipError(
        "NOT_FOUND",
        `${program.term("group")} bulunamadı; silinmiş olabilir.`
      );
    return row;
  };
  const misfitsOf = (
    group: GroupRow,
    contact: string | null,
    bornOn: string | null = null
  ): readonly GroupMisfit[] => {
    const birthDate =
      contact === null ? bornOn : people.need(contact).birthDate;
    const level = data.db
      .prepare(
        `SELECT to_level_id AS level FROM membership_level_move WHERE contact_id = ?
           AND deleted_at IS NULL AND reversed_by IS NULL ORDER BY decided_on DESC, id DESC LIMIT 1`
      )
      .get(contact) as { level: string } | undefined;
    return groupMisfits(
      {
        birthYearFrom: group.birth_year_from,
        birthYearTo: group.birth_year_to,
        level: group.level_id,
        capacity: group.capacity,
        members: group.members,
      },
      {
        birthYear: birthDate === null ? null : Number(birthDate.slice(0, 4)),
        level: level?.level ?? null,
      }
    );
  };
  /** The person's stays in a group that touch the days from `on`. */
  const staysFrom = (contact: string, group: string, on: string) =>
    members
      .list({
        where: "contact_id = ? AND group_id = ? AND makeup = 0",
        params: [contact, group],
        orderBy: "starts_on",
      })
      .filter((row) => ((row["ends_on"] as string | null) ?? LAST_DAY) >= on);

  /** The one enrolment in force that has put the person in no group yet; null when that is not one. */
  const unplaced = (contact: string, on: string): string | null => {
    const found = data.db
      .prepare(
        `SELECT e.id FROM membership_enrollment e WHERE e.contact_id = ?1 AND e.status = 'active' AND e.deleted_at IS NULL
           AND (e.ends_on IS NULL OR e.ends_on >= ?2) LIMIT 2`
      )
      .all(contact, on) as { id: string }[];
    const [only] = found;
    if (only === undefined || found.length > 1) return null;
    const isPlaced = members
      .list({ where: "enrollment_id = ?", params: [only.id] })
      .some((row) => ((row["ends_on"] as string | null) ?? LAST_DAY) >= on);
    return isPlaced ? null : only.id;
  };

  return {
    record,
    suggest: (contact, birthDate) =>
      rows("t.status <> 'closed' AND p.closed_at IS NULL", clock.today())
        .map((group) => ({
          id: group.id,
          name: group.name,
          level: group.level,
          instructor: group.instructor,
          service: group.service_id,
          serviceName: group.service,
          members: group.members,
          capacity: group.capacity,
          misfits: misfitsOf(group, contact, birthDate),
        }))
        // Those that suit come first, each part in the names' order.
        .sort((a, b) => a.misfits.length - b.misfits.length),
    stays: ({ group, contact }) => {
      const today = clock.today();
      return (
        data.db
          .prepare(
            `SELECT m.id, m.contact_id AS contact, c.name, NULLIF(c.phone_e164, '') AS phone,
               c.birth_date AS birthDate, m.group_id AS "group", g.name AS groupName,
               m.starts_on AS "from", m.ends_on AS "to", m.reason,
               (m.starts_on <= ?1 AND (m.ends_on IS NULL OR m.ends_on >= ?1)) AS isNow,
               EXISTS (SELECT 1 FROM membership_enrollment e WHERE e.contact_id = m.contact_id AND e.status = 'active'
                 AND e.deleted_at IS NULL AND (e.ends_on IS NULL OR e.ends_on >= ?1)) AS isEnrolled
             FROM membership_group_member m JOIN party_contact c ON c.id = m.contact_id
               JOIN membership_group g ON g.id = m.group_id
             WHERE m.deleted_at IS NULL AND m.makeup = 0
               AND (?2 IS NULL OR m.group_id = ?2) AND (?3 IS NULL OR m.contact_id = ?3)
             ORDER BY isNow DESC, CASE WHEN ?2 IS NULL THEN '' ELSE c.name_sort END, m.starts_on DESC, m.id`
          )
          .all(today, group ?? null, contact ?? null) as (Omit<
          Stay,
          "isNow" | "isEnrolled"
        > & { isNow: number; isEnrolled: number })[]
      ).map((stay) => ({
        ...stay,
        isNow: stay.isNow === 1,
        isEnrolled: stay.isEnrolled === 1,
      }));
    },
    move: ({ contact, from, to, on, reason, isSure, enrollment = null }) => {
      people.need(contact);
      let link = enrollment ?? (from === null ? unplaced(contact, on) : null);
      if (from !== null) {
        need(from, on);
        const [stay] = staysFrom(contact, from, on);
        if (stay === undefined || (stay["starts_on"] as string) > on)
          throw membershipError(
            "WRONG_STATUS",
            `Bu kişi o gün bu ${program.lower("group.gen")} listesinde değil.`,
            "on"
          );
        // The enrolment that brought the person here goes on with them.
        link ??= stay["enrollment_id"] as string | null;
        const ends = addDays(on, -1);
        if (ends < (stay["starts_on"] as string))
          members.remove(stay["id"] as string, stay["version"] as number);
        else
          members.update(stay["id"] as string, stay["version"] as number, {
            ends_on: ends,
            reason,
          });
      }
      if (to !== null) {
        const group = need(to, on);
        if (group.status === "closed")
          throw membershipError(
            "WRONG_STATUS",
            `Kapanmış ${program.lower("group.dat")} eklenmez.`,
            "to"
          );
        if (staysFrom(contact, to, on).length > 0)
          throw membershipError(
            "MEMBER_OVERLAP",
            `Bu kişi o günlerde zaten bu ${program.lower("group.gen")} listesinde.`,
            "to"
          );
        const misfits = misfitsOf(group, contact);
        if (misfits.length > 0 && !isSure)
          throw membershipError(
            "BLOCKED",
            `${group.name}: ${misfits.map((each) => misfitText(each, program.term("level").toLocaleLowerCase("tr"))).join(", ")}.`,
            "to"
          );
        people.enter(contact);
        members.insert({
          contact_id: contact,
          group_id: to,
          enrollment_id: link,
          starts_on: on,
          reason: from === null ? reason : null,
        });
      }
      hooks.events.emit({
        type: "membership.group.moved",
        contactId: contact,
        from,
        to,
        on,
      });
    },
  };
};

export type { Groups, Stay, Suggestion };
export { createGroups, membersOn };

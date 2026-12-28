import { uniqueKey } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  GROUP,
  LEVEL,
  membershipError,
  PERIOD,
} from "@handijitcom/engine-membership-courses-and-dues";
import { sortKeyTr } from "@handijitcom/tr";
import { z } from "zod";

import { CONTACT_TYPE } from "../services";
import type { Groups } from "../groups";
import { day, id } from "../input";
import type { People } from "../people";
import { MEMBERSHIP_TABLE } from "../schema";
import { tableRecord } from "@handijitcom/engine-kit/sqlite";
import { holderOf } from "../taken";
import type { MembershipWorld } from "../world";

const periodRecord = ({
  clock,
  data,
  program,
}: MembershipWorld): RecordService => {
  const groups = createStore(data, MEMBERSHIP_TABLE.group);
  const state = (): string => {
    const today = clock.today();
    return `CASE WHEN t.closed_at IS NOT NULL THEN 'closed' WHEN t.starts_on > '${today}' THEN 'coming'
      WHEN t.ends_on < '${today}' THEN 'over' ELSE 'running' END`;
  };
  return tableRecord(data, {
    table: MEMBERSHIP_TABLE.period,
    select: () =>
      `t.name AS name, t.kind AS kind, t.starts_on AS starts_on, t.ends_on AS ends_on, ${state()} AS state`,
    sorts: { starts_on: "t.starts_on" },
    filters: {
      state: (value) => {
        const wanted = value as readonly string[];
        return {
          sql:
            wanted.length === 0
              ? ""
              : `${state()} IN (${wanted.map((each) => `'${each}'`).join(", ")})`,
          params: [],
        };
      },
    },
    write: ({ value, previous }) => {
      if (previous?.["state"] === "closed")
        throw membershipError(
          "PERIOD_LOCKED",
          `Kapatılmış ${program.lower("period")} değişmez.`
        );
      const name = value("name") as string;
      const held = { name_key: uniqueKey(name) };
      if (holderOf(data, "membership_period", held, previous?.id) !== null)
        throw membershipError(
          "CONFLICT",
          `Bu adda bir ${program.lower("period")} var.`,
          "name"
        );
      return {
        name,
        name_key: uniqueKey(name),
        name_sort: sortKeyTr(name),
        kind: value("kind"),
        starts_on: value("starts_on"),
        ends_on: value("ends_on"),
      };
    },
    canRemove: ({ id: periodId }) => {
      if (groups.count({ where: "period_id = ?", params: [periodId] }) > 0)
        throw membershipError(
          "CONFLICT",
          `İçinde ${program.lower("group")} olan ${program.lower("period")} silinmez.`
        );
      const evaluated = data.db
        .prepare(
          "SELECT 1 FROM assessment_evaluation WHERE period_id = ? AND deleted_at IS NULL LIMIT 1"
        )
        .get(periodId);
      if (evaluated !== undefined)
        throw membershipError(
          "CONFLICT",
          `Notu girilmiş ${program.lower("period")} silinmez.`
        );
    },
  });
};

const levelRecord = ({ data, program }: MembershipWorld): RecordService =>
  tableRecord(data, {
    table: MEMBERSHIP_TABLE.level,
    select: `t.track AS track, t.order_no AS order_no, t.name AS name,
      t.pass_score AS pass_score, t.min_attendance_pct2 AS min_attendance_pct2`,
    name: "t.track_key, t.order_no",
    write: ({ value, previous }) => {
      const track = value("track") as string;
      const name = value("name") as string;
      const holder = holderOf(
        data,
        "membership_level",
        {
          track_key: uniqueKey(track),
          order_no: value("order_no") as number,
        },
        previous?.id
      );
      if (holder !== null)
        throw membershipError(
          "CONFLICT",
          `Bu sırada “${holder}” var. Başka bir sıra yazın.`,
          "order_no"
        );
      return {
        track,
        track_key: uniqueKey(track),
        order_no: value("order_no"),
        name,
        name_sort: sortKeyTr(name),
        pass_score: value("pass_score"),
        min_attendance_pct2: value("min_attendance_pct2"),
      };
    },
    canRemove: ({ id: levelId }) => {
      const isUsed = data.db
        .prepare(
          `SELECT 1 FROM membership_group WHERE level_id = ?1 AND deleted_at IS NULL
           UNION SELECT 1 FROM membership_service WHERE level_id = ?1 AND deleted_at IS NULL
           UNION SELECT 1 FROM membership_level_move WHERE ?1 IN (from_level_id, to_level_id)`
        )
        .get(levelId);
      if (isUsed !== undefined)
        throw membershipError(
          "CONFLICT",
          `Bu ${program.term("level").toLocaleLowerCase("tr")} kullanılıyor; silinmez.`
        );
    },
  });

/** `program`: the periods, the levels and the groups with their people. */
const programModule = (
  world: MembershipWorld,
  { groups, people }: { readonly groups: Groups; readonly people: People }
): OperationTable => {
  const { bridge, data, hooks, operations, program } = world;
  hooks.inUse.push((type, target) =>
    type === CONTACT_TYPE &&
    data.db
      .prepare(
        "SELECT 1 FROM membership_group_member WHERE contact_id = ? AND deleted_at IS NULL"
      )
      .get(target) !== undefined
      ? `${program.term("group")} geçmişi olan kayıt silinmez; durumunu “Ayrıldı” yapın.`
      : type === "units.unit" &&
          data.db
            .prepare(
              "SELECT 1 FROM membership_group WHERE room_object_id = ? AND deleted_at IS NULL"
            )
            .get(target) !== undefined
        ? `Bu ${program.lower("unit.acc")} kullanan ${program.lower("group")} var.`
        : null
  );
  return {
    ...bridge(PERIOD.id, periodRecord(world)),
    ...bridge(LEVEL.id, levelRecord(world)),
    ...bridge(GROUP.id, groups.record),
    ...operationTable(operations, "program", {
      "program.group.suggest": operation({
        input: z.object({
          contact: id.nullable().default(null),
          birthDate: day.nullable().default(null),
        }),
        run: ({ contact, birthDate }) => {
          if (contact !== null) people.need(contact);
          return groups.suggest(contact, birthDate);
        },
      }),
      "program.group.members": operation({
        input: z.object({ group: id }),
        run: ({ group }) => groups.stays({ group }),
      }),
      "program.member.groups": operation({
        input: z.object({ contact: id }),
        run: ({ contact }) => groups.stays({ contact }),
      }),
      "program.member.move": operation({
        input: z
          .object({
            contact: id,
            from: id.nullable().default(null),
            to: id.nullable().default(null),
            on: day,
            reason: z.string().trim().max(300).default(""),
            isSure: z.boolean().default(false),
          })
          .refine(({ from, to }) => from !== to, {
            path: ["to"],
            message: "Şimdikinden başka birini seçin.",
          }),
        undo: "Kişinin yer değişikliği",
        run: (move) => {
          groups.move(move);
          return groups.stays({ contact: move.contact });
        },
      }),
    }),
  };
};

export { programModule };

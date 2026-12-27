import { createStore } from "@handijitcom/data/sqlite";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";

import type { Assessments } from "./assessment";
import { presenceOf } from "./presence";
import { MEMBERSHIP_TABLE } from "./schema";
import { takeBackRow } from "./take-back";
import type { MembershipWorld } from "./world";

/** One of a group at the end of a period, and whether they are ready for the next level. */
type Mover = {
  readonly contact: string;
  readonly name: string;
  readonly score: number | null;
  readonly attendancePct2: number | null;
  /** Why they are not ready; null when they are. */
  readonly why: string | null;
  /** The move already made of them in this period. */
  readonly moved: string | null;
};
type Proposal = {
  readonly level: string;
  /** Null: the program has no level after this one. */
  readonly next: string | null;
  readonly people: readonly Mover[];
};

type Levels = {
  readonly propose: (group: string, period: string) => Proposal;
  /** Answers the moves made; one moved already is left as they are. */
  readonly move: (given: {
    readonly group: string;
    readonly period: string;
    readonly contacts: readonly string[];
  }) => readonly string[];
  readonly takeBack: (moves: readonly string[]) => void;
  /** The level a person was last moved to. */
  readonly of: (contact: string) => string | null;
};

type LevelRow = {
  readonly id: string;
  readonly name: string;
  readonly track_key: string;
  readonly order_no: number;
  readonly pass_score: number | null;
  readonly min_attendance_pct2: number | null;
};

const percent = (pct2: number): string => `%${String(Math.round(pct2 / 100))}`;

/** `assessment`: who goes on to the next level, by the marks and the attendance it asks. */
const createLevels = (
  { clock, data, program }: MembershipWorld,
  assessments: Assessments
): Levels => {
  const moves = createStore(data, MEMBERSHIP_TABLE.level_move);
  const one = <Row>(sql: string, ...params: (string | number)[]) =>
    data.db.prepare(sql).get(...params) as Row | undefined;

  const stepOf = (group: string) => {
    const level = one<LevelRow>(
      `SELECT l.* FROM membership_group g JOIN membership_level l ON l.id = g.level_id
       WHERE g.id = ? AND g.deleted_at IS NULL`,
      group
    );
    if (level === undefined)
      throw membershipError(
        "BLOCKED",
        `Bu ${program.lower("group")} için ${program.lower("level")} seçilmemiş; bilgilerinden seçin.`
      );
    const next =
      one<LevelRow>(
        `SELECT * FROM membership_level WHERE track_key = ? AND order_no > ? AND deleted_at IS NULL
         ORDER BY order_no LIMIT 1`,
        level.track_key,
        level.order_no
      ) ?? null;
    return { level, next };
  };
  const reasonOf = (
    level: LevelRow,
    evaluation: ReturnType<Assessments["standing"]>[number]["evaluation"],
    attendancePct2: number | null
  ): string | null => {
    const score = evaluation?.wholeScore ?? null;
    if (evaluation?.result === "absent") return "Değerlendirmeye girmedi";
    if (score === null && level.pass_score !== null) return "Notu girilmemiş";
    if (level.pass_score !== null && (score as number) < level.pass_score)
      return `Geçme notu ${String(level.pass_score)}`;
    if (evaluation?.result === "failed") return "Kaldı";
    const least = level.min_attendance_pct2;
    return least !== null && (attendancePct2 ?? 0) < least
      ? `En az devam ${percent(least)}`
      : null;
  };

  const propose = (group: string, periodId: string) => {
    const { level, next } = stepOf(group);
    const period = one<{ starts_on: string; ends_on: string }>(
      "SELECT starts_on, ends_on FROM membership_period WHERE id = ?",
      periodId
    );
    const people = assessments
      .standing(group, periodId)
      .map(({ contact, evaluation, name }): Mover => {
        const { pct2 } = presenceOf(data, contact, {
          from: period?.starts_on as string,
          to: period?.ends_on as string,
          group,
        });
        return {
          contact,
          name,
          score: evaluation?.wholeScore ?? null,
          attendancePct2: pct2,
          why: reasonOf(level, evaluation, pct2),
          moved:
            one<{ id: string }>(
              `SELECT id FROM membership_level_move WHERE contact_id = ? AND from_level_id = ? AND period_id = ?
                 AND reversed_by IS NULL AND deleted_at IS NULL`,
              contact,
              level.id,
              periodId
            )?.id ?? null,
        };
      });
    return { level, next, people };
  };

  return {
    propose: (group, period) => {
      const { level, next, people } = propose(group, period);
      return { level: level.name, next: next?.name ?? null, people };
    },
    move: ({ contacts, group, period }) => {
      const { level, next, people } = propose(group, period);
      if (next === null)
        throw membershipError(
          "BLOCKED",
          `${level.name} son ${program.lower("level")}; önce sonrakini ekleyin.`
        );
      return people
        .filter(
          ({ contact, moved }) => moved === null && contacts.includes(contact)
        )
        .map(
          ({ attendancePct2, contact, score }) =>
            moves.insert({
              contact_id: contact,
              from_level_id: level.id,
              to_level_id: next.id,
              period_id: period,
              decided_on: clock.today(),
              basis:
                [
                  score === null ? "" : `Not ${String(score)}`,
                  attendancePct2 === null
                    ? ""
                    : `Devam ${percent(attendancePct2)}`,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Elle",
              score,
            })["id"] as string
        );
    },
    takeBack: (ids) => {
      for (const id of ids) takeBackRow(data, "level_move", id);
    },
    of: (contact) =>
      one<{ name: string }>(
        `SELECT l.name FROM membership_level_move m JOIN membership_level l ON l.id = m.to_level_id
         WHERE m.contact_id = ? AND m.reversed_by IS NULL AND m.deleted_at IS NULL
         ORDER BY m.decided_on DESC, m.id DESC LIMIT 1`,
        contact
      )?.name ?? null,
  };
};

export type { Levels };
export { createLevels };

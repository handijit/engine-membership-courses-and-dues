import type { DataContext } from "@handijitcom/data/sqlite";

/** How a person came to their lessons between two days. */
type Presence = {
  /** The lessons they were marked in, whatever the mark. */
  readonly lessons: number;
  readonly came: number;
  /** The length of the lessons they came to. */
  readonly minutes: number;
  /** `came` of `lessons` (`Pct2`); null without a lesson. */
  readonly pct2: number | null;
};

const CAME = "'present', 'late'";

/** A person's lessons of these days, of one group when it is given. */
const presenceOf = (
  { db }: Pick<DataContext, "db">,
  contact: string,
  {
    from,
    to,
    group = null,
  }: {
    readonly from: string;
    readonly to: string;
    readonly group?: string | null;
  }
): Presence => {
  const { came, lessons, minutes } = db
    .prepare(
      `SELECT COUNT(*) AS lessons, COALESCE(SUM(a.status IN (${CAME})), 0) AS came,
         COALESCE(SUM(CASE WHEN a.status IN (${CAME}) THEN s.duration_min END), 0) AS minutes
       FROM scheduling_attendance a JOIN scheduling_session s ON s.id = a.session_id
       WHERE a.contact_id = ?1 AND a.deleted_at IS NULL AND s.deleted_at IS NULL AND s.status <> 'cancelled'
         AND a.status IN (${CAME}, 'absent', 'excused', 'sick', 'cancelled_late')
         AND substr(s.starts_at, 1, 10) BETWEEN ?2 AND ?3 AND (?4 IS NULL OR s.group_id = ?4)`
    )
    .get(contact, from, to, group) as Omit<Presence, "pct2">;
  return {
    lessons,
    came,
    minutes,
    pct2: lessons === 0 ? null : Math.round((came * 10_000) / lessons),
  };
};

export type { Presence };
export { presenceOf };

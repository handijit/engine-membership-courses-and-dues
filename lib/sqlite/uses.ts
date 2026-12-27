import type { EngineModule } from "@handijitcom/engine-kit/sqlite";

import { STAFF_TYPE, UNIT_TYPE } from "./hooks";
import { referencesTo } from "./merge";
import { GROUP_TYPE, SESSION_TYPE } from "./roster";
import { RESOURCE_KINDS } from "./schedule";
import { CONTACT_TYPE } from "./services";
import type { MembershipWorld } from "./world";

/** A term of the program inside a sentence, read when it is said. */
type Lower = (key: string) => string;
/** Rows that name the record (`?1`), after FROM, and what is said of it then. */
type Use = readonly [rows: string, why: (lower: Lower) => string];

/**
 * A row that outlives the record above it says nothing: a lesson stands with its group (one held
 * is paid for whatever became of the group), a mark with its lesson, a dispute with its line.
 */
const LESSON = `s.deleted_at IS NULL AND (s.attendance_closed_at IS NOT NULL OR s.group_type IS NOT '${GROUP_TYPE}'
  OR EXISTS (SELECT 1 FROM membership_group g WHERE g.id = s.group_id AND g.deleted_at IS NULL))`;
/**
 * A lesson holding a teacher or a place, found by the board's holdings: a cancelled one holds
 * nobody. A weekly plan is its lessons: it stays when they go.
 * The plus keeps SQLite from looking them up by their type, which every lesson has.
 */
const held = (kind: "instructor" | "place"): string =>
  `scheduling_resource r CROSS JOIN scheduling_allocation h ON h.resource_id = r.id AND +h.owner_type = '${SESSION_TYPE}'
     CROSS JOIN scheduling_session s ON s.id = h.owner_id
     WHERE r.subject_type = '${RESOURCE_KINDS[kind]}' AND r.subject_id = ?1 AND r.deleted_at IS NULL AND ${LESSON}`;
const named = (table: string, column: string): string =>
  `${table} WHERE ${column} = ?1 AND deleted_at IS NULL`;
const inPeriod = (table: string): string =>
  `${named(table, "staff_id")} AND period_id IN (SELECT id FROM commission_period WHERE deleted_at IS NULL)`;

const STAFF_USES: readonly Use[] = [
  [
    named("membership_group", "instructor_id"),
    (lower) => `bir ${lower("group.gen")} başında`,
  ],
  [held("instructor"), (lower) => `adına yazılmış ${lower("lesson")} var`],
  [
    `scheduling_availability a JOIN scheduling_resource r ON r.id = a.resource_id AND r.deleted_at IS NULL
       WHERE r.subject_type = '${STAFF_TYPE}' AND r.subject_id = ?1 AND a.deleted_at IS NULL`,
    () => "yazılmış izni var",
  ],
  ...[
    named("commission_rule", "staff_id"),
    named("commission_share", "staff_id"),
    inPeriod("commission_line"),
    `${inPeriod("commission_dispute")}
      AND EXISTS (SELECT 1 FROM commission_line l WHERE l.id = line_id AND l.deleted_at IS NULL)`,
    inPeriod("commission_extra_payment"),
  ].map((rows): Use => [rows, () => "hakedişi var"]),
  ...["employee_salary", "employee_ledger_entry"].map((table): Use => [
    named(table, "staff_id"),
    () => "hesabında maaş ya da hareket var",
  ]),
  [
    `${named("route_route", "driver_id")} AND driver_type = '${STAFF_TYPE}'`,
    () => "bir servisin şoförü",
  ],
  [named("membership_fault", "staff_id"), () => "adına yazılmış arıza var"],
  [
    named("casefile_file", "owner_user_id"),
    (lower) => `ilgilendiği ${lower("lead")} var`,
  ],
];

const PASSIVE = "silinmez; durumunu Pasif yapın.";
const CONTACT_USES: readonly Use[] = [
  [
    `${named("casefile_file", "party_id")} AND party_type = '${CONTACT_TYPE}'`,
    (lower) => `Adına ${lower("lead")} kaydı olan kişi ${PASSIVE}`,
  ],
  [
    `scheduling_attendance a JOIN scheduling_session s ON s.id = a.session_id
       WHERE a.contact_id = ?1 AND a.deleted_at IS NULL AND ${LESSON}`,
    (lower) => `Adına ${lower("lesson")} yazılmış kişi ${PASSIVE}`,
  ],
  [
    `${named("membership_queue_entry", "contact_id")} AND status IN ('waiting', 'offered')`,
    () => "Sırada bekleyen kişi silinmez; önce sıradan çıkarın.",
  ],
  [
    `${named("membership_log_entry", "contact_id")} AND reversed_by IS NULL`,
    () => `Günlüğü yazılmış kişi ${PASSIVE}`,
  ],
  ...["party_id", "second_id"].map((holder): Use => [
    `party_account a JOIN asset_ownership o ON o.${holder} = a.id
       WHERE a.contact_id = ?1 AND a.deleted_at IS NULL AND o.deleted_at IS NULL`,
    () => `Malik ya da kiracı olan kişi ${PASSIVE}`,
  ]),
];

const UNIT_USES: readonly Use[] = [
  [
    held("place"),
    (lower) => `Takviminde ${lower("lesson")} olan ${lower("unit")} silinmez.`,
  ],
  [
    `${named("asset_meter_reading", "object_id")} AND kind = 'reading'`,
    (lower) => `Sayacı okunmuş ${lower("unit")} silinmez.`,
  ],
  [
    named("membership_meeting_attendee", "unit_object_id"),
    (lower) => `Toplantı hazirununda olan ${lower("unit")} silinmez.`,
  ],
];

const CLOSE = "silinmez; durumunu “Kapandı” yapın.";
const GROUP_USES: readonly Use[] = [
  [
    named("membership_group_member", "group_id"),
    (lower) => `Birinin eklendiği ${lower("group")} ${CLOSE}`,
  ],
  [
    `${named("scheduling_session", "group_id")} AND group_type = '${GROUP_TYPE}'`,
    (lower) => `Takviminde ${lower("lesson")} olan ${lower("group")} ${CLOSE}`,
  ],
  [
    named("membership_enrollment", "group_id"),
    (lower) => `Kaydı olan ${lower("group")} ${CLOSE}`,
  ],
  [
    `${named("membership_queue_entry", "group_id")} AND status IN ('waiting', 'offered')`,
    (lower) => `Sırada bekleyeni olan ${lower("group")} ${CLOSE}`,
  ],
  [
    // Found by the people who were ever in the group: the log has no index of its groups.
    `membership_group_member m JOIN membership_log_entry e ON e.contact_id = m.contact_id AND e.group_id = m.group_id
       WHERE m.group_id = ?1 AND e.deleted_at IS NULL AND e.reversed_by IS NULL`,
    (lower) => `Günlüğü olan ${lower("group")} ${CLOSE}`,
  ],
  [
    named("membership_match", "group_id"),
    (lower) => `Maçı olan ${lower("group")} ${CLOSE}`,
  ],
  [
    `${named("assessment_evaluation", "context_id")} AND context_type = '${GROUP_TYPE}'`,
    (lower) => `Notu girilmiş ${lower("group")} ${CLOSE}`,
  ],
  [
    `${named("examanalysis_result", "group_id")} AND group_type = '${GROUP_TYPE}'`,
    (lower) => `Deneme sonucu olan ${lower("group")} ${CLOSE}`,
  ],
];

/**
 * What names a person, one of the staff, a place or a group in the packages' tables and in the
 * sector's: asked before "Sil" and before an import takes its row back.
 */
const registerUses = (
  { data, hooks, program }: MembershipWorld,
  sector: readonly EngineModule[]
): void => {
  const tables = sector.flatMap((module) => module.tables);
  const ofSector = (target: string, why: Use[1]): readonly Use[] =>
    referencesTo(tables, target).map(({ table, column }) => [
      named(table, column),
      why,
    ]);
  const LEFT = "ayrıldıysa kartında “Çalışıyor” işaretini kaldırın.";
  const uses = new Map<string, readonly Use[]>([
    [
      STAFF_TYPE,
      [
        ...STAFF_USES,
        ...ofSector("employee_staff", () => "adına yazılmış kayıt var"),
      ].map(([rows, why]): Use => [
        rows,
        (lower) =>
          `Bu ${lower("staff")} silinmez: ${why(lower)}. İşten ${LEFT}`,
      ]),
    ],
    [
      CONTACT_TYPE,
      [
        [
          named("employee_staff", "contact_id"),
          (lower) =>
            `Bu kişi bir ${lower("staff")}; kartı buradan silinmez. İşten ${LEFT}`,
        ],
        ...CONTACT_USES,
      ],
    ],
    [UNIT_TYPE, UNIT_USES],
    [GROUP_TYPE, GROUP_USES],
  ]);
  hooks.inUse.push(
    (type, id) =>
      uses
        .get(type)
        ?.find(
          ([rows]) =>
            data.db.prepare(`SELECT 1 FROM ${rows} LIMIT 1`).get(id) !==
            undefined
        )?.[1](program.lower) ?? null
  );
};

export { registerUses };

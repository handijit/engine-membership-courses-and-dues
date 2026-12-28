import { PARTY_DERIVED_EVENTS } from "@handijitcom/domain-party";
import { addDays } from "@handijitcom/date";
import type { ReportDefinition } from "@handijitcom/report";

import type { ReportWords } from "./common";
import { OPEN } from "./past";

/**
 * The tables a business knows by a word, each with how a row of it says its name. The others (a
 * balance, an index, a line of the ledger) follow from one of these and are not told apart.
 */
const KNOWN = ({
  face: { hasRights, isModuleOn },
  term,
}: Pick<ReportWords, "face" | "term">): readonly (readonly [
  table: string,
  label: string,
  name: string,
])[] => [
  ["party_contact", term("person"), "x.name"],
  [
    "party_account",
    term("account"),
    "(SELECT c.name FROM party_contact c WHERE c.id = x.contact_id)",
  ],
  ["membership_service", term("service"), "x.name"],
  ...(isModuleOn("program")
    ? ([
        ["membership_group", term("group"), "x.name"],
        ["membership_period", term("period"), "x.name"],
        [
          "membership_group_member",
          `${term("group")} değişikliği`,
          `(SELECT c.name || ' · ' || g.name FROM party_contact c, membership_group g WHERE c.id = x.contact_id AND g.id = x.group_id)`,
        ],
      ] as const)
    : []),
  [
    "membership_enrollment",
    term("enrollment"),
    `(SELECT c.name || ' · ' || x.enrollment_no FROM party_contact c WHERE c.id = x.contact_id)`,
  ],
  [
    "membership_refund",
    "İptal ve iade",
    `(SELECT c.name || ' · ' || e.enrollment_no FROM membership_enrollment e JOIN party_contact c ON c.id = e.contact_id WHERE e.id = x.enrollment_id)`,
  ],
  ...(hasRights
    ? ([
        [
          "entitlement_freeze",
          "Dondurma",
          `(SELECT c.name || ' · ' || e.enrollment_no FROM membership_enrollment e JOIN party_contact c ON c.id = e.contact_id WHERE e.id = x.owner_id)`,
        ],
      ] as const)
    : []),
  ...(isModuleOn("leads")
    ? ([
        [
          "membership_queue_entry",
          "Bekleme listesi",
          "(SELECT c.name FROM party_contact c WHERE c.id = x.contact_id)",
        ],
      ] as const)
    : []),
  ...(isModuleOn("schedule")
    ? ([
        [
          "scheduling_session",
          term("lesson"),
          "COALESCE(x.title, x.group_name, '') || ' · ' || substr(x.starts_at, 9, 2) || '.' || substr(x.starts_at, 6, 2) || '.' || substr(x.starts_at, 1, 4)",
        ],
        [
          "scheduling_attendance",
          term("attendance"),
          `(SELECT c.name || ' · ' || substr(l.starts_at, 9, 2) || '.' || substr(l.starts_at, 6, 2) || '.' || substr(l.starts_at, 1, 4) FROM party_contact c, scheduling_session l WHERE c.id = x.contact_id AND l.id = x.session_id)`,
        ],
      ] as const)
    : []),
  [
    "billingschedule_accrual",
    "Borç satırı",
    `(SELECT c.name FROM party_account a JOIN party_contact c ON c.id = a.contact_id WHERE a.id = x.account_id) || ' · ' || COALESCE(x.description, '')`,
  ],
  [
    "treasury_movement",
    "Kasa hareketi",
    "COALESCE(x.number || ' · ', '') || COALESCE(x.party_name, x.description, '')",
  ],
  ["treasury_account", term("moneyAccount"), "x.name"],
  [
    "treasury_session",
    "Gün sonu",
    "(SELECT a.name FROM treasury_account a WHERE a.id = x.account_id)",
  ],
  [
    "commercialdocument_document",
    term("invoice"),
    "COALESCE(x.number || ' · ', '') || COALESCE(x.party_name, '')",
  ],
  [
    "casefile_file",
    "Dosya",
    "COALESCE((SELECT c.name FROM party_contact c WHERE c.id = x.party_id), (SELECT a.name FROM party_account a WHERE a.id = x.party_id), x.title)",
  ],
  ["asset_object", term("unit"), "x.code"],
  ["employee_staff", term("staff"), "x.name"],
  ["attachment_document", term("document"), "x.title"],
];

/** What the program wrote by itself beside what was done: kept in the journal, not told here. */
const DERIVED = PARTY_DERIVED_EVENTS.map((type) => `'${type}'`).join(", ");
const BEGINNING = "0001-01-01";

type Period = {
  readonly from?: string | null;
  readonly to?: string | null;
} | null;

/** A column of the row itself (`j`), read by its number. */
const own = (column: string): string =>
  `(SELECT d.${column} FROM data_journal d WHERE d.seq = j.seq)`;

/** Who writes nothing down: a program has no users; the journal says what was done and when. */
const journal = ({
  face,
  term,
  journalEvent,
  journalPacked,
}: ReportWords): ReportDefinition => {
  const known = KNOWN({ face, term });
  const labels = known
    .map(
      ([table, label]) =>
        `WHEN '${table}' THEN '${label.replaceAll("'", "''")}'`
    )
    .join(" ");
  const tables = known.map(([table]) => `'${table}'`).join(", ");
  return {
    id: "journal",
    group: "core",
    title: "İşlem günlüğü",
    description: "Ne zaman ne eklendi, değişti, silindi ya da geri alındı.",
    keywords: "geçmiş kayıt değişiklik log",
    // The index alone says which rows, each table's newest first; what a row says is read only when
    // it is among those shown. The days are one wider on both sides than the company's own, which
    // the filter then keeps.
    // Those packed away come beside them, told by the data process.
    source: ({ period }) => {
      const { from = null, to = null } = (period as Period) ?? {};
      return {
        sql: `SELECT j.seq AS id, j.at AS at, CASE j.table_name ${labels} END AS record,
        CASE COALESCE(j.op, ${own("op")}) WHEN 'insert' THEN 'Eklendi' WHEN 'delete' THEN 'Silindi' WHEN 'restore' THEN 'Geri getirildi'
          ELSE 'Değişti' END AS action,
        COALESCE(CASE j.table_name ${known
          .map(
            ([table, , name]) =>
              `WHEN '${table}' THEN (SELECT ${name} FROM ${table} x WHERE x.id = COALESCE(j.row_id, ${own("row_id")}))`
          )
          .join(" ")} END, '') AS name,
        COALESCE(j.reason, ${own("reason")}, '') AS reason
      FROM (SELECT * FROM (SELECT seq, at, table_name, NULL AS op, NULL AS row_id, NULL AS reason FROM data_journal WHERE table_name IN (${tables})
          AND COALESCE(${journalEvent}, '') NOT IN (${DERIVED})
          AND at >= COALESCE(date(?1, '-1 day'), '') AND at < COALESCE(date(?2, '+2 days'), '${OPEN}')
        ORDER BY table_name DESC, at DESC LIMIT -1)
        UNION ALL
        SELECT p.value ->> 0, p.value ->> 1, p.value ->> 2, p.value ->> 3, p.value ->> 4, p.value ->> 5 FROM json_each(?3) p) j`,
        params: [
          from,
          to,
          journalPacked({
            tables: known.map(([table]) => table),
            from: from === null ? BEGINNING : addDays(from, -1),
            until: to === null ? OPEN : addDays(to, 2),
            without: PARTY_DERIVED_EVENTS,
          }),
        ],
      };
    },
    rowKey: "id",
    columns: [
      { key: "at", label: "Zaman", kind: "instant", sort: "id" },
      { key: "record", label: "Kayıt", kind: "text" },
      { key: "action", label: "İşlem", kind: "text" },
      { key: "name", label: "Ad", kind: "text" },
      { key: "reason", label: "Neden", kind: "text" },
    ],
    filters: [
      {
        key: "period",
        label: "Tarih",
        type: "dateRange",
        on: "instant",
        column: "at",
        default: "last7",
      },
      {
        key: "record",
        label: "Kayıt",
        type: "choice",
        column: "record",
        options: [...new Set(known.map(([, label]) => label))].map((label) => ({
          value: label,
          label,
        })),
      },
    ],
    sort: { key: "at", direction: "desc" },
  };
};

export { journal };

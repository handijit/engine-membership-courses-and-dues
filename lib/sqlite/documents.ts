import type { DataContext } from "@handijitcom/data/sqlite";
import { DEFAULT_WARN_DAYS } from "@handijitcom/engine-membership-courses-and-dues";

import type { ValueItem } from "./lists";
import { CONTACT_TYPE } from "./services";

/** Who the business keeps documents of: a guardian and a flat's owner bring none. */
const PARTICIPANT_ROLES = Object.freeze([
  "student",
  "child",
  "athlete",
  "member",
]);

const quote = (text: string): string => `'${text.replaceAll("'", "''")}'`;

/** Whether a document has its file. */
const hasFile = (alias = "d"): string =>
  `EXISTS (SELECT 1 FROM attachment_version f WHERE f.document_id = ${alias}.id AND f.deleted_at IS NULL)`;

/** Whether a document's number and last day are both written: what stands for a file. */
const isWritten = (alias = "d"): string =>
  `(trim(${alias}.number) <> '' AND ${alias}.expires_on IS NOT NULL)`;

/** Whether a document (`d`) stands for its kind: by its file, or by its number and last day where the kind says they are enough. */
const holdsFor = ({ withoutFile }: Pick<ValueItem, "withoutFile">): string =>
  withoutFile ? `(${hasFile()} OR ${isWritten()})` : hasFile();

/** Whether a person (`c`) has a valid document of a kind on the day. */
const hasDocument = (kind: ValueItem, today: string): string =>
  `EXISTS (SELECT 1 FROM attachment_document d WHERE d.entity_type = '${CONTACT_TYPE}'
     AND d.entity_id = c.id AND d.category = ${quote(kind.code)} AND d.deleted_at IS NULL AND ${holdsFor(kind)}
     AND (d.expires_on IS NULL OR d.expires_on >= '${today}'))`;

/** Whether a person takes part, and so owes the documents. */
const PARTICIPATES = `c.status = 'active' AND EXISTS (SELECT 1 FROM json_each(c.roles) r
  WHERE r.value IN (${PARTICIPANT_ROLES.map(quote).join(", ")}))`;

const requiredOf = (kinds: readonly ValueItem[]): readonly ValueItem[] =>
  kinds.filter(({ active, required }) => active && required);

/** "Belgesi eksik": a person without one of the documents everybody must have. */
const missingClause = (kinds: readonly ValueItem[], today: string): string => {
  const required = requiredOf(kinds);
  return required.length === 0
    ? "0"
    : `(${PARTICIPATES} AND NOT (${required
        .map((kind) => hasDocument(kind, today))
        .join(" AND ")}))`;
};

/**
 * What is missing of a kind a person does not have, as "… yok" reads it: the kind, or by their
 * names the fields left empty on the paper written down without its file.
 */
const lackingOf = (
  { db }: DataContext,
  contact: string,
  { code, label, withoutFile }: ValueItem,
  day: string
): string => {
  const paper = withoutFile
    ? (db
        .prepare(
          `SELECT trim(d.number) = '' AS noNumber, d.expires_on IS NULL AS noDay FROM attachment_document d
             WHERE d.entity_type = ? AND d.entity_id = ? AND d.category = ? AND d.deleted_at IS NULL
               AND NOT ${hasFile()} AND NOT ${isWritten()} AND (d.expires_on IS NULL OR d.expires_on >= ?)
             ORDER BY noNumber + noDay, d.id DESC LIMIT 1`
        )
        .get(CONTACT_TYPE, contact, code, day) as
        { noNumber: number; noDay: number } | undefined)
    : undefined;
  if (paper === undefined) return label;
  return `${label}: ${[
    ...(paper.noNumber === 1 ? ["belge no"] : []),
    ...(paper.noDay === 1 ? ["son geçerlilik tarihi"] : []),
  ].join(" ve ")}`;
};

/**
 * Whether a document (`d`, its kind `v`) is over or ends within its kind's days, and no later one
 * of the kind took its place.
 */
const isEnding = (today: string): string =>
  `d.expires_on <= date('${today}', '+' ||
     COALESCE(json_extract(v.attributes_json, '$.warnDays'), ${String(DEFAULT_WARN_DAYS)}) || ' days')
   AND NOT EXISTS (SELECT 1 FROM attachment_document n WHERE n.entity_type = d.entity_type
     AND n.entity_id = d.entity_id AND n.category = d.category AND n.category <> ''
     AND n.deleted_at IS NULL AND (${hasFile("n")} OR ${isWritten("n")})
     AND (n.expires_on IS NULL OR n.expires_on > d.expires_on))`;

export {
  hasDocument,
  holdsFor,
  isEnding,
  lackingOf,
  missingClause,
  PARTICIPANT_ROLES,
  requiredOf,
};

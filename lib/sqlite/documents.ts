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

/** Whether a document (`d`) stands for its kind: by its file, or where the kind says so without one. */
const holdsFor = ({ withoutFile }: Pick<ValueItem, "withoutFile">): string =>
  withoutFile
    ? "1"
    : `EXISTS (SELECT 1 FROM attachment_version f WHERE f.document_id = d.id AND f.deleted_at IS NULL)`;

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
 * Whether a document (`d`, its kind `v`) is over or ends within its kind's days, and no later one
 * of the kind took its place.
 */
const isEnding = (today: string): string =>
  `d.expires_on <= date('${today}', '+' ||
     COALESCE(json_extract(v.attributes_json, '$.warnDays'), ${String(DEFAULT_WARN_DAYS)}) || ' days')
   AND NOT EXISTS (SELECT 1 FROM attachment_document n WHERE n.entity_type = d.entity_type
     AND n.entity_id = d.entity_id AND n.category = d.category AND n.category <> ''
     AND n.deleted_at IS NULL AND (n.expires_on IS NULL OR n.expires_on > d.expires_on))`;

export {
  hasDocument,
  holdsFor,
  isEnding,
  missingClause,
  PARTICIPANT_ROLES,
  requiredOf,
};

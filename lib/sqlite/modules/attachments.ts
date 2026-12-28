import { ATTACHMENT_TABLES } from "@handijitcom/domain-attachment/sqlite";
import { attachmentOps } from "@handijitcom/domain-attachment";
import type { RecordService } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  DOCUMENT,
  LETTER_KINDS,
  membershipError,
} from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import {
  hasDocument,
  isEnding,
  lackingOf,
  missingClause,
  requiredOf,
} from "../documents";
import { day, id } from "../input";
import type { Letters } from "../letters";
import type { People } from "../people";
import { CONTACT_TYPE } from "../services";
import { tableView, rangeClause } from "@handijitcom/engine-kit/sqlite";
import type { MembershipWorld } from "../world";

/** The people's documents in one list; the file itself is added on the person's card. */
const documentRecord = ({
  clock,
  data,
  services: { attachments },
}: MembershipWorld): RecordService => {
  const { list, get } = tableView(data, {
    table: ATTACHMENT_TABLES.document,
    joins: `LEFT JOIN membership_value v ON v.list_code = 'document_kind' AND v.code = t.category
      AND v.deleted_at IS NULL`,
    where: `t.entity_type = '${CONTACT_TYPE}'`,
    select:
      () => `t.entity_id AS contact, t.title AS title, v.id AS document_kind,
      NULLIF(t.number, '') AS number, t.issued_on AS issued_on, t.expires_on AS expires_on,
      CAST(julianday(t.expires_on) - julianday('${clock.today()}') AS INTEGER) AS days_left`,
    // Those without an end come last, whichever way the list is read.
    sorts: { expires_on: "t.expires_on IS NULL, t.expires_on" },
    filters: {
      contact: "t.entity_id",
      kind: "v.id",
      expires: (value) => rangeClause("t.expires_on", value),
    },
    name: "t.title",
  });
  return {
    list,
    get,
    save: ({ id: documentId, version, values }) => {
      if (documentId === null)
        throw membershipError(
          "INVALID",
          "Belge, kişinin kartındaki Belgeler sekmesinden dosyasıyla eklenir."
        );
      const kind = values["document_kind"] as string | null | undefined;
      const code =
        typeof kind === "string"
          ? (
              data.db
                .prepare("SELECT code FROM membership_value WHERE id = ?")
                .get(kind) as { code: string }
            ).code
          : "";
      attachments.updateDocument({
        documentId,
        version: version as number,
        patch: {
          ...(Object.hasOwn(values, "title")
            ? { title: values["title"] as string }
            : {}),
          ...(kind === undefined ? {} : { category: code }),
          ...(Object.hasOwn(values, "number")
            ? { number: (values["number"] as string | null) ?? "" }
            : {}),
          ...(Object.hasOwn(values, "issued_on")
            ? { issuedOn: values["issued_on"] as string | null }
            : {}),
          ...(Object.hasOwn(values, "expires_on")
            ? { expiresOn: values["expires_on"] as string | null }
            : {}),
        },
      });
      return documentId;
    },
    remove: ({ id: documentId, version }) => {
      attachments.removeDocument({ documentId, version });
    },
    restore: ({ id: documentId, version }) => {
      attachments.restoreDocument({ documentId, version });
      return get(documentId) as NonNullable<ReturnType<typeof get>>;
    },
  };
};

/** `attachments`: the people's documents, who lacks one or has one ending, the letters. */
const attachmentsModule = (
  world: MembershipWorld,
  { letters, people }: { readonly letters: Letters; readonly people: People }
): OperationTable => {
  const { bridge, clock, data, lists, operations, services } = world;
  /** The people of a page with what each lacks and has ending: the list is worked out when read. */
  const missing = (offset: number, limit: number, contact?: string) => {
    const today = clock.today();
    const kinds = lists.items("document_kind");
    const required = requiredOf(kinds);
    const ending = `SELECT d.entity_id FROM attachment_document d
      LEFT JOIN membership_value v ON v.list_code = 'document_kind' AND v.code = d.category AND v.deleted_at IS NULL
      WHERE d.entity_type = '${CONTACT_TYPE}' AND d.deleted_at IS NULL AND d.expires_on IS NOT NULL
        AND ${isEnding(today)}`;
    const params = contact === undefined ? [] : [contact];
    const where = `${contact === undefined ? "" : "c.id = ? AND "}c.deleted_at IS NULL AND c.status = 'active' AND c.entity = 'person'
      AND (${missingClause(kinds, today)} OR c.id IN (${ending}))`;
    const total = (
      data.db
        .prepare(`SELECT COUNT(*) AS count FROM party_contact c WHERE ${where}`)
        .get(...params) as { count: number }
    ).count;
    const rows = data.db
      .prepare(
        `SELECT c.id, c.name, ${missingClause(kinds, today)} AS isMissing
           ${required.map((kind, index) => `, ${hasDocument(kind, today)} AS has${String(index)}`).join("")}
         FROM party_contact c WHERE ${where} ORDER BY c.name_sort, c.id LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as ({
      id: string;
      name: string;
      isMissing: number;
    } & Record<string, number>)[];
    const documents = data.db.prepare(
      `SELECT d.id, COALESCE(v.label, d.title) AS label, d.expires_on AS expiresOn
       FROM attachment_document d
       LEFT JOIN membership_value v ON v.list_code = 'document_kind' AND v.code = d.category AND v.deleted_at IS NULL
       WHERE d.entity_type = '${CONTACT_TYPE}' AND d.entity_id = ? AND d.deleted_at IS NULL
         AND d.expires_on IS NOT NULL AND ${isEnding(today)} ORDER BY d.expires_on, d.id`
    );
    return {
      total,
      rows: rows.map((row) => ({
        contact: row.id,
        name: row.name,
        phone: people.recipient(row.id).phone,
        missing:
          row.isMissing === 1
            ? required
                .filter((_kind, index) => row[`has${String(index)}`] === 0)
                .map((kind) => lackingOf(data, row.id, kind, today))
            : [],
        ending: (
          documents.all(row.id) as {
            id: string;
            label: string;
            expiresOn: string;
          }[]
        ).map((document) => ({
          ...document,
          isOver: document.expiresOn < today,
        })),
      })),
    };
  };
  return {
    ...bridge(DOCUMENT.id, documentRecord(world)),
    ...attachmentOps(services.attachments),
    ...operationTable(operations, "attachments", {
      "attachments.missing": operation({
        input: z.object({
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(200).default(50),
          /** One person's alone. */
          contact: id.optional(),
        }),
        run: ({ contact, offset, limit }) => missing(offset, limit, contact),
      }),
      "attachments.letter": operation({
        input: z.object({
          kind: z.enum(LETTER_KINDS.map(({ value }) => value)),
          /** The person of a membership letter, the account of the others; "no debt" may be a flat's. */
          record: id,
          dueBy: day.optional(),
          signer: z.string().trim().min(1).max(200).optional(),
        }),
        // Written once here, so that a letter the records do not allow is refused on the page.
        run: ({ record, ...params }) => {
          letters.write({ record, ...params });
          return { output: "letter", record, params };
        },
      }),
    }),
  };
};

export { attachmentsModule };

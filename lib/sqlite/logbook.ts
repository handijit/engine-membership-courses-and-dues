import type { TemplateDefinition } from "@handijitcom/doc-template";
import { createStore } from "@handijitcom/data/sqlite";
import {
  membershipError,
  OUTPUT_NAMES,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { LogKind } from "@handijitcom/engine-membership-courses-and-dues";

import { groupedBy } from "./every";
import type { LogLine } from "./hooks";
import type { People, Recipient } from "./people";
import { MEMBERSHIP_TABLE } from "./schema";
import { takeBackRow } from "./take-back";
import { fileName } from "./file-name";
import type { MembershipWorld } from "./world";
import { dayText } from "./rows";

/** A person's day in the log: the text under each kind that was written. */
type LogRow = {
  readonly contact: string;
  readonly name: string;
  readonly isAbsent: boolean;
  readonly entries: Readonly<Record<string, string>>;
  /** When the guardian's summary was last made; null when something was written since. */
  readonly summaryAt: string | null;
};
type LogSheet = {
  readonly group: string;
  readonly name: string;
  readonly day: string;
  readonly kinds: readonly LogKind[];
  readonly people: readonly LogRow[];
};
type LogSummary = {
  readonly contact: string;
  readonly name: string;
  readonly text: string;
  readonly recipient: Recipient;
};
/** An entry that counts, as its row is stored. */
type Stored = {
  readonly id: string;
  readonly contact: string;
  readonly day: string;
  readonly kind: string;
  readonly text: string;
  readonly summaryAt: string | null;
};
type LogEntry = {
  readonly contact: string;
  readonly kind: string;
  /** Empty: what was written is taken back. */
  readonly text: string;
};

type Logbook = {
  /** The open groups with people, and how many of each have something written that day. */
  readonly groups: (day: string) => readonly {
    readonly id: string;
    readonly name: string;
    readonly people: number;
    readonly written: number;
  }[];
  readonly sheet: (group: string, day: string) => LogSheet;
  readonly enter: (
    group: string,
    day: string,
    entries: readonly LogEntry[]
  ) => void;
  /** What is told to each one's guardian; those with nothing written are left out. */
  readonly summary: (group: string, day: string) => readonly LogSummary[];
  /** The summaries of these were printed or written to their guardians. */
  readonly told: (day: string, contacts: readonly string[]) => void;
  readonly history: (query: {
    readonly contact: string;
    readonly limit: number;
    readonly offset: number;
  }) => {
    readonly rows: readonly {
      readonly id: string;
      readonly day: string;
      readonly text: string;
    }[];
    readonly total: number;
  };
};

const SUMMARY: TemplateDefinition = {
  key: "membership.day-summary",
  name: OUTPUT_NAMES["day-summary"] as string,
  kind: "letter",
  paper: "A5",
  source: `{{> letterhead}}
<table class="hd-table">
<tbody>
{{#each entries as entry}}
<tr><th>{{entry.label}}</th><td>{{entry.text}}</td></tr>
{{/each}}
</tbody>
</table>
{{> footer}}`,
};

/** `logbook`: what each did in the day, written for the whole class and told to the guardians. */
const createLogbook = (
  { clock, data, hooks, outputs, program }: MembershipWorld,
  people: People
): Logbook => {
  const store = createStore(data, MEMBERSHIP_TABLE.log_entry);
  const kinds = (): readonly LogKind[] => program.face().logKinds;

  const stored = (where: string, ...params: string[]): readonly Stored[] =>
    data.db
      .prepare(
        `SELECT id, contact_id AS contact, on_date AS day, kind, json_extract(value_json, '$.text') AS text, summary_at AS summaryAt
         FROM membership_log_entry WHERE reversed_by IS NULL AND deleted_at IS NULL AND ${where} ORDER BY id`
      )
      .all(...params) as Stored[];
  /** "Öğün: hepsini yedi · Uyku: 1 saat", in the kinds' order. */
  const said = (entries: Readonly<Record<string, string>>): string =>
    kinds()
      .flatMap(({ label, value }) =>
        entries[value] === undefined ? [] : [`${label}: ${entries[value]}`]
      )
      .join(" · ");
  const sourced = (
    asked: { readonly contact: string } | { readonly day: string }
  ): readonly LogLine[] => hooks.logSources.flatMap((source) => source(asked));
  const entriesOf = (
    rows: readonly Pick<LogLine, "kind" | "text">[]
  ): Record<string, string> =>
    Object.fromEntries(rows.map(({ kind, text }) => [kind, text]));

  const sheet: Logbook["sheet"] = (group, day) => {
    const found = data.db
      .prepare(
        "SELECT name FROM membership_group WHERE id = ? AND deleted_at IS NULL"
      )
      .get(group) as { name: string } | undefined;
    if (found === undefined)
      throw membershipError(
        "NOT_FOUND",
        `${program.term("group")} bulunamadı; silinmiş olabilir.`
      );
    const written = groupedBy(
      stored("on_date = ?", day),
      ({ contact }) => contact
    );
    const read = groupedBy(sourced({ day }), ({ contact }) => contact);
    const members = data.db
      .prepare(
        `SELECT DISTINCT c.id AS contact, c.name, c.name_sort, COALESCE(p.status = 'absent', 0) AS isAbsent
         FROM membership_group_member m JOIN party_contact c ON c.id = m.contact_id
           LEFT JOIN membership_pickup p ON p.contact_id = c.id AND p.on_date = ?2 AND p.deleted_at IS NULL
         WHERE m.group_id = ?1 AND m.deleted_at IS NULL AND m.makeup = 0 AND m.starts_on <= ?2
           AND (m.ends_on IS NULL OR m.ends_on >= ?2)
         ORDER BY c.name_sort, c.id`
      )
      .all(group, day) as {
      contact: string;
      name: string;
      isAbsent: number;
    }[];
    return {
      group,
      name: found.name,
      day,
      kinds: kinds(),
      people: members.map(({ contact, isAbsent, name }) => {
        const rows = written.get(contact) ?? [];
        const lines = read.get(contact) ?? [];
        const toldAt = rows.at(-1)?.summaryAt ?? null;
        const isTold =
          rows.every(({ summaryAt }) => summaryAt !== null) &&
          lines.every(({ at }) => toldAt !== null && at <= toldAt);
        return {
          contact,
          name,
          isAbsent: isAbsent === 1,
          entries: entriesOf([...rows, ...lines]),
          summaryAt: isTold ? toldAt : null,
        };
      }),
    };
  };

  outputs.register({
    // The record is the person; the day is asked with it.
    code: "day-summary",
    fileName: (contact, { day }) =>
      fileName("day-summary", people.need(contact).name, day),
    layouts: { A5: SUMMARY },
    data: (contact, company, params) => {
      const day = params["day"] as string;
      const entries = entriesOf([
        ...stored("contact_id = ? AND on_date = ?", contact, day),
        ...sourced({ contact }).filter((line) => line.day === day),
      ]);
      return {
        company,
        document: {
          title: (OUTPUT_NAMES["day-summary"] as string).toLocaleUpperCase(
            "tr"
          ),
          subtitle: `${people.need(contact).name} · ${dayText(day)}`,
        },
        entries: kinds()
          .filter(({ value }) => entries[value] !== undefined)
          .map(({ label, value }) => ({ label, text: entries[value] })),
      };
    },
  });

  return {
    groups: (day) =>
      data.db
        .prepare(
          `SELECT g.id, g.name, COUNT(DISTINCT m.contact_id) AS people,
             COUNT(DISTINCT (SELECT e.contact_id FROM membership_log_entry e WHERE e.contact_id = m.contact_id
               AND e.on_date = ?1 AND e.reversed_by IS NULL AND e.deleted_at IS NULL LIMIT 1)) AS written
           FROM membership_group g JOIN membership_group_member m ON m.group_id = g.id
           WHERE g.status = 'open' AND g.deleted_at IS NULL AND m.deleted_at IS NULL AND m.makeup = 0
             AND m.starts_on <= ?1 AND (m.ends_on IS NULL OR m.ends_on >= ?1)
           GROUP BY g.id ORDER BY g.name_sort, g.id`
        )
        .all(day) as {
        id: string;
        name: string;
        people: number;
        written: number;
      }[],
    sheet,
    enter: (group, day, entries) => {
      if (day > clock.today())
        throw membershipError(
          "INVALID",
          "Günü gelmeden günlük yazılmaz.",
          "day"
        );
      const { people: members } = sheet(group, day);
      const known = new Set(
        kinds().flatMap(({ isReadOnly, value }) => (isReadOnly ? [] : [value]))
      );
      for (const { contact, kind, text } of entries) {
        const member = members.find((each) => each.contact === contact);
        if (member === undefined || !known.has(kind))
          throw membershipError(
            "INVALID",
            `Bu kişi o gün bu ${program.lower("group.gen")} listesinde değil; sayfayı yenileyin.`
          );
        for (const rule of hooks.logRules) {
          const refusal = rule({ contact, day, kind, text });
          if (refusal !== null)
            throw membershipError("INVALID", `${member.name}: ${refusal}`);
        }
        const [before] = stored(
          "contact_id = ? AND on_date = ? AND kind = ?",
          contact,
          day,
          kind
        );
        if (before?.text === text) continue;
        if (before !== undefined) takeBackRow(data, "log_entry", before.id);
        if (text !== "")
          store.insert({
            contact_id: contact,
            group_id: group,
            on_date: day,
            kind,
            value_json: { text },
          });
      }
    },
    summary: (group, day) =>
      sheet(group, day).people.flatMap(({ contact, entries, name }) => {
        const text = said(entries);
        return text === ""
          ? []
          : [{ contact, name, text, recipient: people.recipient(contact) }];
      }),
    told: (day, contacts) => {
      for (const contact of contacts)
        for (const { id, summaryAt } of stored(
          "contact_id = ? AND on_date = ?",
          contact,
          day
        ))
          if (summaryAt === null) store.link(id, "summary_at", clock.now());
    },
    history: ({ contact, limit, offset }) => {
      const days = [
        ...groupedBy<LogLine | Stored>(
          [...stored("contact_id = ?", contact), ...sourced({ contact })],
          (line) => line.day
        ),
      ].sort(([a], [b]) => b.localeCompare(a));
      return {
        total: days.length,
        rows: days.slice(offset, offset + limit).map(([day, rows]) => ({
          id: day,
          day,
          text: said(entriesOf(rows)),
        })),
      };
    },
  };
};

export type { Logbook, LogRow, LogSheet, LogSummary };
export { createLogbook };

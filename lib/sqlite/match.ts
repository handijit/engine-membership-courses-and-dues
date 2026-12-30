import { createStore } from "@handijitcom/data/sqlite";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import type { RecordService } from "@handijitcom/engine-kit";
import { fieldOf, inClause, tableView } from "@handijitcom/engine-kit/sqlite";
import {
  MATCH_COSTS,
  membershipError,
  OUTPUT_NAMES,
  SQUAD_ROLES,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  Answer,
  SquadRole,
} from "@handijitcom/engine-membership-courses-and-dues";
import { formatPhone } from "@handijitcom/tr";

import {
  holdsFor,
  lackingOf,
  PARTICIPANT_ROLES,
  requiredOf,
} from "./documents";
import type { Accepted } from "./input";
import type { People, Recipient } from "./people";
import { dayText, nameOf } from "./rows";
import { MEMBERSHIP_TABLE } from "./schema";
import { CONTACT_TYPE } from "./services";
import type { Till } from "./till";
import { fileName } from "./file-name";
import type { MembershipWorld } from "./world";

const MATCH_TYPE = "membership.match";

/** One who may play: what they still owe the match's day. */
type Candidate = {
  readonly contact: string;
  readonly name: string;
  /** "Lisans yok", "Vize 01.10.2026 günü bitti"; empty when all is in place. */
  readonly missing: readonly string[];
};
type SquadPlayer = Candidate & {
  readonly role: SquadRole;
  readonly travels: boolean;
  readonly invitedAt: string | null;
  readonly answer: Answer | null;
  /** Whom to write to: the guardian of a child. */
  readonly recipient: Recipient;
};
type MatchCost = {
  readonly id: string;
  readonly item: string;
  readonly amount: number;
  readonly movement: string;
  readonly date: string;
  readonly account: string;
};

type Matches = {
  readonly record: RecordService;
  readonly squad: (match: string) => readonly SquadPlayer[];
  /** The team's people who are not in the squad yet. */
  readonly candidates: (match: string) => readonly Candidate[];
  readonly put: (
    match: string,
    players: readonly {
      readonly contact: string;
      readonly role?: SquadRole | undefined;
      readonly travels?: boolean | undefined;
    }[]
  ) => void;
  readonly drop: (match: string, contact: string) => void;
  /** Marks those a message was opened for. */
  readonly invited: (match: string, contacts: readonly string[]) => void;
  readonly answer: (
    match: string,
    contact: string,
    answer: Answer | null
  ) => void;
  readonly costs: (match: string) => readonly MatchCost[];
  readonly spend: (given: {
    readonly match: string;
    readonly category: string;
    readonly amount: number;
    readonly account: string;
    readonly date: string;
    readonly accept: readonly Accepted[];
  }) => void;
};

const LIST: TemplateDefinition = {
  key: "membership.squad",
  name: OUTPUT_NAMES["squad"] as string,
  kind: "list",
  paper: "A4",
  source: `{{> letterhead}}
<p>{{where}}</p>
<table class="hd-table">
<thead><tr><th class="num">Sıra</th><th>Ad</th><th>Görevi</th><th>Doğum tarihi</th><th>Telefon</th></tr></thead>
<tbody>
{{#each rows as row}}
<tr><td class="num">{{row.no}}</td><td>{{row.name}}</td><td>{{row.role}}</td><td>{{row.birth}}</td><td>{{row.phone}}</td></tr>
{{/each}}
</tbody>
</table>
<p>Toplam {{total}} kişi.</p>
{{> footer}}`,
};

/** `match`: the matches, who plays and travels, what they still owe and what it all cost. */
const createMatches = (
  { clock, data, hooks, lists, outputs }: MembershipWorld,
  { people, till }: { readonly people: People; readonly till: Till }
): Matches => {
  const store = createStore(data, MEMBERSHIP_TABLE.match);
  const players = createStore(data, MEMBERSHIP_TABLE.match_player);
  const invitations = createStore(data, MEMBERSHIP_TABLE.invitation);
  const expenses = createStore(data, MEMBERSHIP_TABLE.match_expense);

  const need = (id: string) => {
    const match = store.get(id);
    if (match === undefined)
      throw membershipError("NOT_FOUND", "Maç bulunamadı; silinmiş olabilir.");
    return match as unknown as {
      readonly id: string;
      readonly opponent: string;
      readonly group_id: string | null;
      readonly starts_at_local: string;
      readonly venue: string | null;
    };
  };
  const costs = (match: string): readonly MatchCost[] =>
    data.db
      .prepare(
        `SELECT id, item, amount, movement, date, account FROM (${MATCH_COSTS}) WHERE match_id = ? ORDER BY date, id`
      )
      .all(match) as MatchCost[];

  const view = tableView(data, {
    table: MEMBERSHIP_TABLE.match,
    select: `t.opponent AS opponent, t.group_id AS "group", ${nameOf("membership_group", "t.group_id")} AS group_name,
      substr(t.starts_at_local, 1, 10) AS date, substr(t.starts_at_local, 12) AS time, t.venue AS venue, t.away AS away,
      t.budget AS budget, t.status AS status, t.result AS result,
      (SELECT COUNT(*) FROM membership_match_player p WHERE p.match_id = t.id AND p.deleted_at IS NULL) AS squad_count,
      (SELECT COALESCE(SUM(x.amount), 0) FROM (${MATCH_COSTS}) x WHERE x.match_id = t.id) AS spent`,
    name: "t.starts_at_local",
    booleans: ["away"],
    sorts: { date: "t.starts_at_local" },
    filters: {
      status: (value) => inClause("t.status", value),
      group: (value) => inClause("t.group_id", value),
    },
  });
  const record: RecordService = {
    list: view.list,
    get: view.get,
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const row = {
        opponent: value("opponent"),
        group_id: value("group"),
        starts_at_local: `${value("date") as string}T${value("time") as string}`,
        venue: value("venue"),
        away: value("away") === true,
        budget: value("budget"),
        currency: "TRY",
        status: value("status"),
        result: value("result"),
      };
      return (
        id === null || version === null
          ? store.insert(row)
          : store.update(id, version, row)
      ).id as string;
    },
    remove: ({ id, version }) => {
      if (costs(id).length > 0)
        throw membershipError(
          "CONFLICT",
          "Masrafı yazılmış maç silinmez; önce masraflarını geri alın ya da durumunu İptal yapın."
        );
      for (const player of rowsOf(id))
        players.remove(player.id, player.version);
      store.remove(id, version);
    },
  };

  type PlayerRow = {
    readonly id: string;
    readonly version: number;
    readonly contact_id: string;
    readonly role: SquadRole;
    readonly travels: number;
  };
  const rowsOf = (match: string): readonly PlayerRow[] =>
    players.list({
      where: "match_id = ?",
      params: [match],
      orderBy: "id",
    }) as unknown as readonly PlayerRow[];
  const invitationOf = (match: string, contact: string) =>
    invitations.list({
      where: "subject_type = ? AND subject_id = ? AND contact_id = ?",
      params: [MATCH_TYPE, match, contact],
    })[0] as
      | {
          readonly id: string;
          readonly version: number;
          readonly invited_at: string | null;
          readonly answer: Answer | null;
        }
      | undefined;

  /** What one still owes on the day: a kind of document never brought, or over by then. */
  const missingOf = (contact: string, day: string): readonly string[] => {
    if (
      !people
        .need(contact)
        .roles.some((role) => PARTICIPANT_ROLES.includes(role))
    )
      return [];
    return requiredOf(lists.items("document_kind")).flatMap((kind) => {
      const { code, label } = kind;
      const latest = data.db
        .prepare(
          `SELECT d.expires_on AS until FROM attachment_document d WHERE d.entity_type = ? AND d.entity_id = ? AND d.category = ?
               AND d.deleted_at IS NULL AND ${holdsFor(kind)} ORDER BY d.expires_on IS NULL DESC, d.expires_on DESC LIMIT 1`
        )
        .get(CONTACT_TYPE, contact, code) as
        { until: string | null } | undefined;
      if (latest === undefined)
        return [`${lackingOf(data, contact, kind, day)} yok`];
      return latest.until === null || latest.until >= day
        ? []
        : [
            `${label} ${dayText(latest.until)} günü ${latest.until < clock.today() ? "bitti" : "bitiyor"}`,
          ];
    });
  };
  const dayOf = (match: string): string =>
    need(match).starts_at_local.slice(0, 10);

  const squad: Matches["squad"] = (match) => {
    const day = dayOf(match);
    return rowsOf(match)
      .map(({ contact_id: contact, role, travels }) => {
        const invitation = invitationOf(match, contact);
        return {
          contact,
          name: people.need(contact).name,
          missing: missingOf(contact, day),
          role,
          travels: travels === 1,
          invitedAt: invitation?.invited_at ?? null,
          answer: invitation?.answer ?? null,
          recipient: people.recipient(contact),
        };
      })
      .sort(
        (a, b) =>
          SQUAD_ROLES.findIndex(({ value }) => value === a.role) -
            SQUAD_ROLES.findIndex(({ value }) => value === b.role) ||
          a.name.localeCompare(b.name, "tr")
      );
  };
  const rowOf = (match: string, contact: string): PlayerRow => {
    const row = rowsOf(match).find((each) => each.contact_id === contact);
    if (row === undefined)
      throw membershipError(
        "NOT_FOUND",
        "Bu kişi kadroda değil; sayfayı yenileyin."
      );
    return row;
  };
  /** Writes on the invitation of one in the squad, made when there is none. */
  const say = (
    match: string,
    contact: string,
    values: Readonly<Record<string, unknown>>
  ): void => {
    const player = rowOf(match, contact);
    const known = invitationOf(match, contact);
    if (known !== undefined) {
      invitations.update(known.id, known.version, values);
      return;
    }
    const { id } = invitations.insert({
      subject_type: MATCH_TYPE,
      subject_id: match,
      contact_id: contact,
      ...values,
    });
    players.update(player.id, player.version, { invitation_id: id });
  };

  hooks.inUse.push((type, id) =>
    type === CONTACT_TYPE &&
    players.count({ where: "contact_id = ?", params: [id] }) > 0
      ? "Maç kadrosunda olan kişi silinmez; durumunu “Ayrıldı” yapın."
      : null
  );
  outputs.register({
    // The record is the match.
    code: "squad",
    fileName: (match) => {
      const { opponent, starts_at_local: at } = need(match);
      return fileName("squad", opponent, at.slice(0, 10));
    },
    layouts: { A4: LIST },
    data: (match, company) => {
      const { opponent, starts_at_local: at, venue } = need(match);
      const going = squad(match).filter(({ travels }) => travels);
      return {
        company,
        document: {
          title: (OUTPUT_NAMES["squad"] as string).toLocaleUpperCase("tr"),
          subtitle: `${opponent} · ${dayText(at.slice(0, 10))} ${at.slice(11)}`,
        },
        where: venue ?? "",
        total: going.length,
        rows: going.map(({ contact, name, recipient, role }, index) => {
          const { birthDate } = people.need(contact);
          return {
            no: index + 1,
            name,
            role: SQUAD_ROLES.find(({ value }) => value === role)?.label,
            birth: birthDate === null ? "" : dayText(birthDate),
            phone: recipient.phone === null ? "" : formatPhone(recipient.phone),
          };
        }),
      };
    },
  });

  return {
    record,
    squad,
    candidates: (match) => {
      const { group_id: group } = need(match);
      const day = dayOf(match);
      return (
        data.db
          .prepare(
            `SELECT DISTINCT c.id AS contact, c.name FROM membership_group_member m JOIN party_contact c ON c.id = m.contact_id
             WHERE m.group_id = ?1 AND m.deleted_at IS NULL AND m.starts_on <= ?2 AND (m.ends_on IS NULL OR m.ends_on >= ?2)
               AND NOT EXISTS (SELECT 1 FROM membership_match_player p WHERE p.match_id = ?3 AND p.contact_id = c.id AND p.deleted_at IS NULL)
             ORDER BY c.name_sort`
          )
          .all(group, day, match) as { contact: string; name: string }[]
      ).map((each) => ({ ...each, missing: missingOf(each.contact, day) }));
    },
    put: (match, given) => {
      need(match);
      const before = new Map(
        rowsOf(match).map((row) => [row.contact_id, row] as const)
      );
      for (const { contact, role, travels } of given) {
        people.need(contact);
        const known = before.get(contact);
        const values = {
          ...(role === undefined ? {} : { role }),
          ...(travels === undefined ? {} : { travels }),
        };
        if (known === undefined)
          players.insert({
            match_id: match,
            contact_id: contact,
            role: "squad",
            travels: true,
            ...values,
          });
        else players.update(known.id, known.version, values);
      }
    },
    drop: (match, contact) => {
      const { id, version } = rowOf(match, contact);
      players.remove(id, version);
    },
    invited: (match, contacts) => {
      for (const contact of contacts)
        say(match, contact, { invited_at: data.now() });
    },
    answer: (match, contact, answer) => {
      say(match, contact, {
        answer,
        answered_at: answer === null ? null : data.now(),
      });
    },
    costs,
    spend: ({ match, ...spent }) => {
      const { opponent } = need(match);
      const category = data.db
        .prepare("SELECT name, kind FROM treasury_category WHERE id = ?")
        .get(spent.category) as { name: string; kind: string } | undefined;
      if (category?.kind !== "expense")
        throw membershipError("INVALID", "Bir gider kalemi seçin.", "category");
      const movement = till.spend({
        ...spent,
        description: `${opponent} maçı`,
      });
      expenses.insert({
        match_id: match,
        item: category.name,
        amount: spent.amount,
        currency: "TRY",
        treasury_movement_id: movement.id,
      });
    },
  };
};

export type { Matches };
export { createMatches };

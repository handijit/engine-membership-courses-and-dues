import { createStore } from "@handijitcom/data/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import { membershipError } from "@handijitcom/engine-membership-courses-and-dues";

import { membersOn } from "./groups";
import type { People } from "./people";
import { MEMBERSHIP_TABLE } from "./schema";
import { tableRecord } from "@handijitcom/engine-kit/sqlite";
import { nameOf } from "./rows";
import type { MembershipWorld } from "./world";

/** A place kept for one in line until a moment. */
type Offer = {
  readonly name: string;
  readonly phone: string | null;
  /** What the place is in. */
  readonly place: string;
  readonly until: string;
};

type Queue = {
  readonly record: RecordService;
  readonly offer: (entry: string) => Offer;
  readonly answer: (entry: string, isAccepted: boolean) => void;
};

/** An offer whose time is up is over at that moment, whether or not the program was open. */
const statusSql = (now: string): string =>
  `CASE WHEN t.status = 'offered' AND t.offer_expires_at < '${now}' THEN 'expired' ELSE t.status END`;

const createQueue = (
  { clock, data, hooks, settings }: MembershipWorld,
  people: People
): Queue => {
  const store = createStore(data, MEMBERSHIP_TABLE.queue_entry);
  const status = (): string => statusSql(clock.now());
  /** One in line for the same thing before this one. */
  const place = `(SELECT COUNT(*) FROM membership_queue_entry q WHERE q.deleted_at IS NULL AND q.status = 'waiting'
    AND q.group_id IS t.group_id AND q.service_id IS t.service_id
    AND (q.priority > t.priority OR (q.priority = t.priority
      AND (q.requested_on, q.created_at, q.id) <= (t.requested_on, t.created_at, t.id))))`;
  const record = tableRecord(data, {
    table: MEMBERSHIP_TABLE.queue_entry,
    joins: "JOIN party_contact c ON c.id = t.contact_id",
    select:
      () => `t.contact_id AS contact, c.name AS contact_name, t.group_id AS "group",
      ${nameOf("membership_group", "t.group_id")} AS group_name, t.service_id AS service,
      ${nameOf("membership_service", "t.service_id")} AS service_name, t.requested_on AS requested_on,
      t.priority AS priority, ${status()} AS status, t.offer_expires_at AS offer_until,
      CASE WHEN t.status = 'waiting' THEN ${place} END AS place`,
    search: "c.search",
    name: "t.requested_on, t.created_at",
    sorts: { requested_on: "t.requested_on" },
    filters: {
      status: (value) => ({
        sql: `${status()} IN (SELECT value FROM json_each(?))`,
        params: [JSON.stringify([value].flat())],
      }),
      group: "t.group_id",
      service: "t.service_id",
    },
    write: ({ value, previous }) => ({
      contact_id: value("contact"),
      group_id: value("group"),
      service_id: value("service"),
      requested_on: value("requested_on"),
      priority: value("priority"),
      ...(previous === null ? { status: "waiting" } : {}),
    }),
    canRemove: () => undefined,
  });
  const need = (entry: string) => {
    const row = record.get(entry);
    if (row === null)
      throw membershipError("NOT_FOUND", "Sıradaki kişi bulunamadı.");
    return row;
  };

  hooks.waiting.push(() =>
    (
      data.db
        .prepare(
          `SELECT * FROM (SELECT t.id, t.name, t.capacity - ${membersOn(clock.today())} AS free,
             (SELECT c.name FROM membership_queue_entry q JOIN party_contact c ON c.id = q.contact_id
              WHERE q.group_id = t.id AND q.deleted_at IS NULL AND q.status = 'waiting'
              ORDER BY q.priority DESC, q.requested_on, q.created_at LIMIT 1) AS next,
             (SELECT COUNT(*) FROM membership_queue_entry q WHERE q.group_id = t.id AND q.deleted_at IS NULL
              AND q.status = 'offered' AND q.offer_expires_at >= ?) AS offered
           FROM membership_group t WHERE t.deleted_at IS NULL AND t.status = 'open' AND t.capacity IS NOT NULL
             AND t.id IN (SELECT group_id FROM membership_queue_entry WHERE status = 'waiting' AND deleted_at IS NULL))
           WHERE free > offered AND next IS NOT NULL ORDER BY name`
        )
        .all(clock.now()) as { id: string; name: string; next: string }[]
    ).map(({ id, name, next }) => ({
      id: `queue:${id}`,
      text: `${name}: yer boşaldı`,
      detail: `Sırada ${next}`,
      contact: null,
      queue: id,
    }))
  );
  // One who enrolled into what they waited for waits no more.
  hooks.events.on("membership.enrolled", ({ contactId, group, service }) => {
    for (const row of store.list({
      where: `contact_id = ? AND status IN ('waiting', 'offered')
        AND (group_id = ? OR (group_id IS NULL AND service_id = ?))`,
      params: [contactId, group, service],
    }))
      store.update(row["id"] as string, row["version"] as number, {
        status: "accepted",
      });
  });

  return {
    record,
    offer: (entry) => {
      const row = need(entry);
      if (row["status"] !== "waiting" && row["status"] !== "expired")
        throw membershipError(
          "WRONG_STATUS",
          "Bu kişiye teklif edilmiş ya da sıradan çıkmış."
        );
      const until = new Date(
        Date.parse(clock.now()) +
          (settings.read("waitlist.offer_min") as number) * 60_000
      ).toISOString();
      store.update(entry, row.version, {
        status: "offered",
        offer_expires_at: until,
      });
      const { name, phone } = people.recipient(row["contact"] as string);
      return {
        name,
        phone,
        place: (row["group_name"] ?? row["service_name"]) as string,
        until,
      };
    },
    answer: (entry, isAccepted) => {
      const row = need(entry);
      if (row["status"] === "accepted" || row["status"] === "withdrawn")
        throw membershipError("WRONG_STATUS", "Bu kişi sırada değil.");
      store.update(entry, row.version, {
        status: isAccepted ? "accepted" : "withdrawn",
      });
    },
  };
};

export type { Offer, Queue };
export { createQueue };

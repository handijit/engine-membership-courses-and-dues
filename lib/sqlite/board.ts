import {
  createSequences,
  createStore,
  type DataContext,
} from "@handijitcom/data/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import { fieldOf, inClause, tableView } from "@handijitcom/engine-kit/sqlite";
import {
  callBy,
  MEETING_BODIES,
  membershipError,
  proxyLimit,
  quorumOf,
  secondMeetingDays,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  MeetingBody,
  Quorum,
  QuorumBasis,
  Seat,
} from "@handijitcom/engine-membership-courses-and-dues";
import { foldTurkish } from "@handijitcom/tr";

import { groupedBy } from "./every";
import type { People, Recipient } from "./people";
import { MEMBERSHIP_TABLE } from "./schema";
import { CONTACT_TYPE } from "./services";
import { HELD, holder } from "./units";
import type { MembershipWorld } from "./world";

const MEETING_TYPE = "membership.meeting";

type Meeting = {
  readonly id: string;
  readonly version: number;
  readonly body: MeetingBody;
  readonly kind: string;
  readonly starts_at_local: string;
  readonly place: string;
  readonly second_on: string | null;
  readonly first_meeting_id: string | null;
  readonly qualified: number;
  readonly agenda_json: string;
  readonly quorum_basis: QuorumBasis;
  readonly round: number;
  readonly status: "planned" | "held" | "no_quorum" | "cancelled";
};
/** One line of the attendance roll. */
type Attendee = Seat & {
  /** The unit, else the person: a line is found by it. */
  readonly key: string;
  readonly name: string;
  readonly unitCode: string | null;
  /** Owes the club something now: its statutes may take the vote from them. */
  readonly owes: boolean;
  readonly calledAt: string | null;
  /** Whom to write to; none for a flat without an owner. */
  readonly recipient: Recipient | null;
};
type Roll = {
  readonly rows: readonly Attendee[];
  readonly quorum: Quorum;
  /** The last day the law lets them be called; null when it names none. */
  readonly callBy: string | null;
  /** The second meeting made when too few came to this one. */
  readonly second: string | null;
};
type Mark = {
  readonly key: string;
  readonly present: boolean;
  readonly proxy?: string | null | undefined;
  readonly eligible?: boolean | undefined;
};
type Resolution = {
  readonly id: string;
  readonly meeting: string;
  readonly date: string;
  readonly body: MeetingBody;
  readonly no: string;
  readonly text: string;
  readonly votesFor: number;
  readonly votesAgainst: number;
  readonly votesAbstain: number;
  readonly followUpOn: string | null;
  readonly followUp: "open" | "done" | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string | null;
};

type Board = {
  readonly record: RecordService;
  readonly need: (meeting: string) => Meeting;
  readonly agenda: (meeting: string) => readonly string[];
  readonly roll: (meeting: string) => Roll;
  /** Keeps who came; `isDone` closes the roll: the meeting is held, or its second one is planned. */
  readonly attend: (given: {
    readonly meeting: string;
    readonly marks: readonly Mark[];
    readonly isDone: boolean;
  }) => { readonly status: Meeting["status"]; readonly second: string | null };
  /** Opens a closed roll again while nothing was decided over it. */
  readonly reopen: (meeting: string) => void;
  readonly cancel: (meeting: string) => void;
  readonly called: (meeting: string, contacts: readonly string[]) => void;
  /** Who sits on the board, of its own meeting. */
  readonly join: (meeting: string, contact: string) => void;
  readonly leave: (meeting: string, contact: string) => void;
  readonly resolutions: (query: {
    readonly meeting?: string | undefined;
    readonly body?: string | undefined;
    readonly year?: string | undefined;
    readonly isOpen?: boolean | undefined;
    readonly search?: string | undefined;
    readonly limit: number;
    readonly offset: number;
  }) => { readonly rows: readonly Resolution[]; readonly total: number };
  /** The years each organ's book has a resolution of, the newest first. */
  readonly books: () => Readonly<Record<MeetingBody, readonly string[]>>;
  readonly resolve: (given: {
    readonly meeting: string;
    readonly text: string;
    readonly votesFor: number;
    readonly votesAgainst: number;
    readonly votesAbstain: number;
    readonly followUpOn: string | null;
  }) => string;
  readonly follow: (resolution: string, isDone: boolean) => void;
  readonly withdraw: (resolution: string, reason: string) => void;
};

const dayText = (day: string): string => day.split("-").reverse().join(".");
const dayOf = ({ starts_at_local: at }: Meeting): string => at.slice(0, 10);
const bodyName = (body: MeetingBody): string =>
  (MEETING_BODIES.find(({ value }) => value === body) as { label: string })
    .label;
const keyOf = (unit: string | null, contact: string | null): string =>
  (unit ?? contact) as string;

/** The flats with who owns each today and its land share, one without an owner too. */
const ownersOf = (data: DataContext, today: string) =>
  data.db
    .prepare(
      `SELECT t.id AS unit, t.code AS unitCode, ${holder("owner", "c.id", today)} AS contact,
         json_extract(t.custom_json, '$.land_share') AS landShare, 0 AS owes
       FROM asset_object t JOIN asset_type y ON y.id = t.type_id LEFT JOIN asset_object p ON p.id = t.parent_id
       WHERE t.deleted_at IS NULL AND y.code IN (${HELD})
       ORDER BY p.code_key, length(t.code), t.code_key`
    )
    .all() as SeatRow[];
/** The club's members who have not left. */
const membersOf = (data: DataContext) =>
  data.db
    .prepare(
      `SELECT NULL AS unit, NULL AS unitCode, c.id AS contact, NULL AS landShare,
         COALESCE((SELECT SUM(b.debit - b.credit) FROM party_balance b JOIN party_account a ON a.id = b.account_id
           WHERE a.contact_id = c.id AND a.deleted_at IS NULL), 0) > 0 AS owes
       FROM party_contact c
       WHERE c.deleted_at IS NULL AND c.status = 'active'
         AND EXISTS (SELECT 1 FROM json_each(c.roles) r WHERE r.value = 'member')
       ORDER BY c.name_sort`
    )
    .all() as SeatRow[];
type SeatRow = {
  readonly unit: string | null;
  readonly unitCode: string | null;
  readonly contact: string | null;
  readonly landShare: number | null;
  readonly owes: number;
};
type StoredSeat = {
  readonly id: string;
  readonly version: number;
  readonly contact_id: string | null;
  readonly unit_object_id: string | null;
  readonly land_share: number | null;
  readonly present: number;
  readonly proxy_name: string | null;
  readonly eligible: number;
};

/** `board`: the meetings, who came to them, whether they were enough, and what they decided. */
const createBoard = (
  { clock, data, hooks, program, settings }: MembershipWorld,
  people: People
): Board => {
  const store = createStore(data, MEMBERSHIP_TABLE.meeting);
  const seats = createStore(data, MEMBERSHIP_TABLE.meeting_attendee);
  const invitations = createStore(data, MEMBERSHIP_TABLE.invitation);
  const decisions = createStore(data, MEMBERSHIP_TABLE.resolution);
  const numbers = createSequences(data);

  const need: Board["need"] = (id) => {
    const meeting = store.get(id);
    if (meeting === undefined)
      throw membershipError(
        "NOT_FOUND",
        "Toplantı bulunamadı; silinmiş olabilir."
      );
    return meeting as unknown as Meeting;
  };
  /** A meeting still to come: what is planned may change, what was held may not. */
  const planned = (id: string): Meeting => {
    const meeting = need(id);
    if (meeting.status !== "planned")
      throw membershipError(
        "WRONG_STATUS",
        meeting.status === "cancelled"
          ? "Bu toplantı iptal edilmiş."
          : "Bu toplantının hazirunu kapatılmış; değiştirmek için önce hazirunu yeniden açın."
      );
    return meeting;
  };
  const seatsOf = (meeting: string): readonly StoredSeat[] =>
    seats.list({
      where: "meeting_id = ?",
      params: [meeting],
      orderBy: "id",
    }) as unknown as readonly StoredSeat[];
  const callsOf = (meeting: string) =>
    invitations.list({
      where: "subject_type = ? AND subject_id = ?",
      params: [MEETING_TYPE, meeting],
    }) as unknown as readonly {
      readonly id: string;
      readonly version: number;
      readonly contact_id: string;
      readonly invited_at: string | null;
    }[];
  const secondOf = (meeting: string): Meeting | undefined =>
    store.list({
      where: "first_meeting_id = ?",
      params: [meeting],
    })[0] as unknown as Meeting | undefined;
  const agendaOf = ({ agenda_json: agenda }: Meeting): readonly string[] =>
    JSON.parse(agenda) as string[];

  /** Who has a vote: read from the records until the roll is closed, then as it was closed. */
  const linesOf = (meeting: Meeting): readonly (SeatRow & Seat)[] => {
    const stored = seatsOf(meeting.id);
    const marks = new Map(
      stored.map((seat) => [keyOf(seat.unit_object_id, seat.contact_id), seat])
    );
    const isLive =
      meeting.status === "planned" && meeting.body === "general_assembly";
    const codeOf = (unit: string | null): string | null =>
      unit === null
        ? null
        : (
            data.db
              .prepare("SELECT code FROM asset_object WHERE id = ?")
              .get(unit) as { code: string }
          ).code;
    const rows: readonly SeatRow[] = isLive
      ? meeting.quorum_basis === "share"
        ? ownersOf(data, clock.today())
        : membersOf(data)
      : stored.map((seat) => ({
          unit: seat.unit_object_id,
          unitCode: codeOf(seat.unit_object_id),
          contact: seat.contact_id,
          landShare: seat.land_share,
          owes: 0,
        }));
    return rows.map((row) => {
      const known = marks.get(keyOf(row.unit, row.contact));
      // Marked for the owner before: the new one is asked anew.
      const mark = known?.contact_id === row.contact ? known : undefined;
      return {
        ...row,
        present: mark?.present === 1,
        proxy: mark?.proxy_name ?? null,
        eligible: mark?.eligible !== 0,
      };
    });
  };
  const quorum = (meeting: Meeting, rows: readonly Seat[]): Quorum =>
    quorumOf(
      {
        body: meeting.body,
        basis: meeting.quorum_basis,
        round: meeting.round,
        qualified: meeting.qualified === 1,
        organMembers: settings.read("board.organ_members") as number,
      },
      rows
    );

  const roll: Board["roll"] = (id) => {
    const meeting = need(id);
    const calls = new Map(
      callsOf(id).map((call) => [call.contact_id, call.invited_at])
    );
    const rows = linesOf(meeting).map((row): Attendee => {
      const { contact, unit } = row;
      return {
        ...row,
        key: keyOf(unit, contact),
        name: contact === null ? "Malik kaydı yok" : people.need(contact).name,
        owes: row.owes === 1,
        calledAt: contact === null ? null : (calls.get(contact) ?? null),
        recipient: contact === null ? null : people.recipient(contact),
      };
    });
    return {
      rows,
      quorum: quorum(meeting, rows),
      callBy: callBy(
        {
          body: meeting.body,
          basis: meeting.quorum_basis,
          kind: meeting.kind,
          round: meeting.round,
        },
        dayOf(meeting)
      ),
      second: secondOf(id)?.id ?? null,
    };
  };

  const view = tableView(data, {
    table: MEMBERSHIP_TABLE.meeting,
    select: `t.body AS body, t.kind AS kind, substr(t.starts_at_local, 1, 10) AS date, substr(t.starts_at_local, 12) AS time,
      t.place AS place, t.second_on AS second_on, t.qualified AS qualified, t.agenda_json AS agenda_json,
      t.quorum_basis AS quorum_basis, t.round AS round, t.status AS status,
      CASE t.status WHEN 'planned' THEN NULL ELSE (SELECT COUNT(*) FROM membership_meeting_attendee a
        WHERE a.meeting_id = t.id AND a.deleted_at IS NULL AND a.present = 1) END AS present,
      (SELECT COUNT(*) FROM membership_resolution r WHERE r.meeting_id = t.id AND r.deleted_at IS NULL
        AND r.cancelled_at IS NULL) AS resolutions`,
    name: "t.starts_at_local",
    booleans: ["qualified"],
    sorts: { date: "t.starts_at_local" },
    filters: {
      status: (value) => inClause("t.status", value),
      body: (value) => inClause("t.body", value),
    },
    read: ({ agenda_json: agenda }) => ({
      agenda: (JSON.parse(agenda as string) as string[]).map((item) => ({
        item,
      })),
    }),
  });

  /** The members of the board as its last meeting had them. */
  const seatBoard = (meeting: string): void => {
    const last = store.list({
      where: "body = 'board' AND id <> ?",
      params: [meeting],
      orderBy: "starts_at_local DESC, id DESC",
      limit: 1,
    })[0] as unknown as Meeting | undefined;
    for (const { contact_id: contact } of last === undefined
      ? []
      : seatsOf(last.id))
      seats.insert({ meeting_id: meeting, contact_id: contact });
  };

  const record: RecordService = {
    list: view.list,
    get: view.get,
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const body = value("body") as MeetingBody;
      const date = value("date") as string;
      const before = id === null ? null : planned(id);
      if (before !== null && before.body !== body)
        throw membershipError(
          "INVALID",
          "Kurul sonradan değişmez; toplantıyı silip yenisini açın.",
          "body"
        );
      const basis = body === "board" ? "person" : program.face().assembly;
      const isFirst = body === "general_assembly" && (before?.round ?? 1) === 1;
      const { from, to } = secondMeetingDays(basis, date);
      const second = isFirst
        ? ((value("second_on") as string | null) ?? from)
        : null;
      if (second !== null && (second < from || second > to))
        throw membershipError(
          "INVALID",
          `İkinci toplantı ${dayText(from)} ile ${dayText(to)} arasında olmalı.`,
          "second_on"
        );
      const row = {
        body,
        kind: value("kind"),
        starts_at_local: `${date}T${value("time") as string}`,
        place: value("place"),
        second_on: second,
        qualified: basis === "person" && value("qualified") === true,
        agenda_json: JSON.stringify(
          (value("agenda") as readonly { item: string }[]).map(
            ({ item }) => item
          )
        ),
        quorum_basis: basis,
      };
      if (before !== null && version !== null)
        return store.update(before.id, version, row)["id"] as string;
      const saved = store.insert({ ...row, round: 1, status: "planned" })[
        "id"
      ] as string;
      if (body === "board") seatBoard(saved);
      return saved;
    },
    remove: ({ id, version }) => {
      const { status } = need(id);
      if (status === "held" || status === "no_quorum")
        throw membershipError(
          "CONFLICT",
          "Hazirunu kapatılmış toplantı silinmez."
        );
      drop(id, version);
    },
  };
  const drop = (id: string, version: number): void => {
    for (const seat of seatsOf(id)) seats.remove(seat.id, seat.version);
    for (const call of callsOf(id)) invitations.remove(call.id, call.version);
    store.remove(id, version);
  };

  /** A proxy stands for as many as the law lets them; an association's member votes in person. */
  const checkProxies = (meeting: Meeting, rows: readonly Seat[]): void => {
    const given = groupedBy(
      rows.filter(({ present, proxy }) => present && proxy !== null),
      ({ proxy }) => foldTurkish((proxy as string).trim())
    );
    if (given.size === 0) return;
    if (meeting.quorum_basis === "person")
      throw membershipError(
        "INVALID",
        "Bu toplantıda vekille oy kullanılmaz; üye kendisi gelir.",
        "marks"
      );
    const most = proxyLimit(rows.length);
    for (const held of given.values()) {
      // Up to forty flats the law counts the owners, above it the votes.
      const count =
        rows.length <= 40
          ? new Set(held.map(({ contact }) => contact)).size
          : held.length;
      if (count > most)
        throw membershipError(
          "INVALID",
          `${held[0]?.proxy as string} en çok ${String(most)} ${rows.length <= 40 ? "kişiye" : "oya"} vekil olabilir; ${String(count)} yazılmış.`,
          "marks"
        );
    }
  };

  const attend: Board["attend"] = ({ meeting: id, marks, isDone }) => {
    const meeting = planned(id);
    const asked = new Map(marks.map((mark) => [mark.key, mark]));
    const rows = linesOf(meeting).map((row) => {
      const mark = asked.get(keyOf(row.unit, row.contact));
      if (mark === undefined) return row;
      const present = mark.present && row.contact !== null;
      return {
        ...row,
        present,
        proxy: present ? mark.proxy?.trim() || null : null,
        eligible: mark.eligible ?? row.eligible,
      };
    });
    if (rows.some(({ eligible, present }) => present && !eligible))
      throw membershipError(
        "INVALID",
        "Katılma hakkı olmayan biri geldi işaretlenmiş; birini düzeltin.",
        "marks"
      );
    checkProxies(meeting, rows);
    const stored = new Map(
      seatsOf(id).map((seat) => [
        keyOf(seat.unit_object_id, seat.contact_id),
        seat,
      ])
    );
    for (const row of rows) {
      const key = keyOf(row.unit, row.contact);
      const known = stored.get(key);
      const values = {
        contact_id: row.contact,
        land_share: row.landShare,
        present: row.present,
        proxy_name: row.proxy,
        eligible: row.eligible,
      };
      stored.delete(key);
      if (known === undefined)
        seats.insert({ meeting_id: id, unit_object_id: row.unit, ...values });
      else seats.update(known.id, known.version, values);
    }
    // Who left since the roll was first kept has no line any more.
    for (const seat of stored.values()) seats.remove(seat.id, seat.version);
    if (!isDone) return { status: "planned", second: null };
    if (dayOf(meeting) > clock.today())
      throw membershipError(
        "BLOCKED",
        `Toplantı günü (${dayText(dayOf(meeting))}) gelmeden hazirun kapatılmaz.`
      );
    const { asksShares, isMet, shareless } = quorum(meeting, rows);
    if (asksShares && shareless > 0)
      throw membershipError(
        "BLOCKED",
        `${String(shareless)} ${program.term("apartment").toLocaleLowerCase("tr")} için arsa payı yazılmamış; çoğunluk hesaplanamaz. Önce arsa paylarını yazın.`
      );
    const status = isMet ? "held" : "no_quorum";
    const { version } = need(id);
    store.update(id, version, { status });
    // The law asks for one more: it was announced with the first call.
    const second =
      isMet || meeting.second_on === null
        ? null
        : (store.insert({
            body: meeting.body,
            kind: meeting.kind,
            starts_at_local: `${meeting.second_on}${meeting.starts_at_local.slice(10)}`,
            place: meeting.place,
            first_meeting_id: id,
            qualified: meeting.qualified === 1,
            agenda_json: meeting.agenda_json,
            quorum_basis: meeting.quorum_basis,
            round: 2,
            status: "planned",
          })["id"] as string);
    return { status, second };
  };

  const resolutions: Board["resolutions"] = ({
    meeting = null,
    body = null,
    year = null,
    isOpen = false,
    search = "",
    limit,
    offset,
  }) => {
    const from = `membership_resolution r JOIN membership_meeting m ON m.id = r.meeting_id
      WHERE r.deleted_at IS NULL AND (?1 IS NULL OR r.meeting_id = ?1) AND (?2 IS NULL OR r.body = ?2)
        AND (?3 IS NULL OR substr(m.starts_at_local, 1, 4) = ?3)
        AND (?4 = 0 OR (r.follow_up_status = 'open' AND r.cancelled_at IS NULL))
        AND (?5 = '' OR r.search LIKE '%' || ?5 || '%')`;
    const asked = [
      meeting,
      body,
      year,
      isOpen ? 1 : 0,
      foldTurkish(search.trim()),
    ] as const;
    const { total } = data.db
      .prepare(`SELECT COUNT(*) AS total FROM ${from}`)
      .get(...asked) as { total: number };
    return {
      total,
      rows: data.db
        .prepare(
          `SELECT r.id, r.meeting_id AS meeting, substr(m.starts_at_local, 1, 10) AS date, r.body, r.no, r.text,
             r.votes_for AS votesFor, r.votes_against AS votesAgainst, r.votes_abstain AS votesAbstain,
             r.follow_up_on AS followUpOn, r.follow_up_status AS followUp, r.cancelled_at AS cancelledAt,
             r.cancel_reason AS cancelReason
           FROM ${from} ORDER BY m.starts_at_local DESC, r.id DESC LIMIT ?6 OFFSET ?7`
        )
        .all(...asked, limit, offset) as Resolution[],
    };
  };
  const books: Board["books"] = () => {
    const kept = data.db
      .prepare(
        `SELECT DISTINCT r.body, substr(m.starts_at_local, 1, 4) AS year
         FROM membership_resolution r JOIN membership_meeting m ON m.id = r.meeting_id
         WHERE r.deleted_at IS NULL ORDER BY year DESC`
      )
      .all() as { body: string; year: string }[];
    const yearsOf = (body: MeetingBody): readonly string[] =>
      kept.filter((each) => each.body === body).map(({ year }) => year);
    return {
      general_assembly: yearsOf("general_assembly"),
      board: yearsOf("board"),
    };
  };
  const decision = (id: string) => {
    const row = decisions.get(id);
    if (row === undefined)
      throw membershipError(
        "NOT_FOUND",
        "Karar bulunamadı; sayfayı yenileyin."
      );
    if (row["cancelled_at"] !== null)
      throw membershipError("WRONG_STATUS", "Bu karar iptal edilmiş.");
    return row;
  };

  hooks.inUse.push((type, id) =>
    type === CONTACT_TYPE &&
    seats.count({ where: "contact_id = ?", params: [id] }) > 0
      ? "Toplantı hazirununda olan kişi silinmez; durumunu “Ayrıldı” yapın."
      : null
  );
  hooks.waiting.push(() =>
    (
      data.db
        .prepare(
          `SELECT id, body, no, text, follow_up_on AS day FROM membership_resolution
           WHERE deleted_at IS NULL AND cancelled_at IS NULL AND follow_up_status = 'open' AND follow_up_on <= ?
           ORDER BY follow_up_on, id LIMIT 20`
        )
        .all(clock.today()) as {
        id: string;
        body: MeetingBody;
        no: string;
        text: string;
        day: string;
      }[]
    ).map(({ id, body, no, text, day }) => ({
      id: `resolution-${id}`,
      text: `${bodyName(body)} kararı ${no}: ${text.length > 80 ? `${text.slice(0, 79)}…` : text}`,
      detail: `Takip günü ${dayText(day)}`,
      contact: null,
      isResolution: true as const,
    }))
  );

  return {
    record,
    need,
    agenda: (id) => agendaOf(need(id)),
    roll,
    attend,
    reopen: (id) => {
      const meeting = need(id);
      if (meeting.status !== "held" && meeting.status !== "no_quorum")
        throw membershipError("WRONG_STATUS", "Bu toplantının hazirunu açık.");
      if (decisions.count({ where: "meeting_id = ?", params: [id] }) > 0)
        throw membershipError(
          "CONFLICT",
          "Kararı deftere yazılmış toplantının hazirunu yeniden açılmaz."
        );
      const second = secondOf(id);
      if (second !== undefined) {
        if (second.status !== "planned")
          throw membershipError(
            "CONFLICT",
            "İkinci toplantısı yapılmış; ilk toplantının hazirunu yeniden açılmaz."
          );
        drop(second.id, second.version);
      }
      store.update(id, meeting.version, { status: "planned" });
    },
    cancel: (id) => {
      const { version } = planned(id);
      store.update(id, version, { status: "cancelled" });
    },
    called: (id, contacts) => {
      planned(id);
      const known = new Map(
        callsOf(id).map((call) => [call.contact_id, call] as const)
      );
      for (const contact of new Set(contacts)) {
        const call = known.get(contact);
        const values = { invited_at: data.now() };
        if (call !== undefined)
          invitations.update(call.id, call.version, values);
        else
          invitations.insert({
            subject_type: MEETING_TYPE,
            subject_id: id,
            contact_id: people.need(contact).id,
            ...values,
          });
      }
    },
    join: (id, contact) => {
      if (planned(id).body !== "board")
        throw membershipError(
          "INVALID",
          "Genel kurulun hazirunu kayıtlardan gelir."
        );
      if (seatsOf(id).some((seat) => seat.contact_id === contact))
        throw membershipError("CONFLICT", "Bu kişi zaten listede.", "contact");
      seats.insert({ meeting_id: id, contact_id: people.need(contact).id });
    },
    leave: (id, contact) => {
      const { body } = planned(id);
      const seat = seatsOf(id).find((each) => each.contact_id === contact);
      if (body !== "board" || seat === undefined)
        throw membershipError(
          "NOT_FOUND",
          "Bu kişi kurul listesinde değil; sayfayı yenileyin."
        );
      seats.remove(seat.id, seat.version);
    },
    resolutions,
    books,
    resolve: ({
      meeting: id,
      text,
      votesFor,
      votesAgainst,
      votesAbstain,
      followUpOn,
    }) => {
      const meeting = need(id);
      if (meeting.status !== "held")
        throw membershipError(
          "WRONG_STATUS",
          "Karar, hazirunu kapatılmış ve çoğunluğu sağlanmış toplantıya yazılır."
        );
      const { present } = quorum(meeting, linesOf(meeting));
      const cast = votesFor + votesAgainst + votesAbstain;
      if (cast > present)
        throw membershipError(
          "INVALID",
          `Toplantıda ${String(present)} oy var; ${String(cast)} oy yazılmış.`,
          "votesFor"
        );
      const year = dayOf(meeting).slice(0, 4);
      return decisions.insert({
        meeting_id: id,
        body: meeting.body,
        no: numbers.next(`membership.resolution.${meeting.body}.${year}`, {
          prefix: `${year}/`,
        }).text,
        text,
        votes_for: votesFor,
        votes_against: votesAgainst,
        votes_abstain: votesAbstain,
        follow_up_on: followUpOn,
        follow_up_status: followUpOn === null ? null : "open",
        finalized_at: data.now(),
      })["id"] as string;
    },
    follow: (id, isDone) => {
      if (decision(id)["follow_up_status"] === null)
        throw membershipError(
          "WRONG_STATUS",
          "Bu kararın takip günü yazılmamış."
        );
      decisions.link(id, "follow_up_status", isDone ? "done" : "open");
    },
    withdraw: (id, reason) => {
      decision(id);
      decisions.link(id, "cancelled_at", data.now());
      decisions.link(id, "cancel_reason", reason);
    },
  };
};

export type { Attendee, Board, Meeting, Resolution };
export { bodyName, createBoard, dayOf, dayText };

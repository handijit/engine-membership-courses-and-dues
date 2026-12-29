import { createStore } from "@handijitcom/data/sqlite";
import {
  column,
  defineSectorModule,
  defineSectorSchema,
} from "@handijitcom/engine-kit/sqlite";
import { describe, expect, it, vi } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";
import { FACES } from "../support/programs";

type Imported = {
  readonly batchId: number;
  readonly report: { readonly rows: readonly { readonly id: string }[] };
};
type Column = readonly [field: string, first: unknown, second: unknown];

const DELETED = "2026-12-20T09:00:00.000Z";

/** Two rows brought in; the ids they got and the batch that takes them back. */
const bring = (
  club: Club,
  record: string,
  columns: readonly Column[]
): { readonly batch: number; readonly ids: readonly [string, string] } => {
  const { batchId, report } = club.call<Imported>(`${record}:import-commit`, {
    fileName: "liste.xlsx",
    mapping: Object.fromEntries(
      columns.map(([field], index) => [field, index])
    ),
    rows: [columns.map(([, first]) => first), columns.map((row) => row[2])],
  });
  return {
    batch: batchId,
    ids: report.rows.map(({ id }) => id) as [string, string],
  };
};
/** The used one of two stays, by "Sil" and by the import's "Geri al" alike; the other goes. */
const staysWhenUsed = (
  record: string,
  columns: (club: Club) => readonly Column[],
  use: (club: Club, id: string) => void,
  why: string,
  club = openClub()
): void => {
  const { batch, ids } = bring(club, record, columns(club));
  use(club, ids[0]);
  const { id, version } = club.get(record, ids[0]);
  expect(club.why(`${record}:remove`, { id, version })).toContain(why);
  expect(club.call(`${record}:import-undo`, batch)).toMatchObject({
    done: 1,
    skipped: [{}],
  });
  expect(club.get(record, id).id).toBe(id);
  expect(club.refusal(`${record}:get`, ids[1])).toBe("NOT_FOUND");
};
const sql = (club: Club, text: string, ...params: string[]): void => {
  club
    .engine()
    .data.db.prepare(text)
    .run(...params);
};
const goes = (club: Club, record: string, id: string): void => {
  club.call(`${record}:remove`, {
    id,
    version: club.get(record, id).version,
  });
  expect(club.refusal(`${record}:get`, id)).toBe("NOT_FOUND");
};

const group = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("program.group", { name: "Minikler", ...values });
const lesson = (
  club: Club,
  of: string,
  values: Record<string, unknown> = {},
  startsAt = "2026-12-24T10:00"
): string =>
  club.call<{ id: string }>("schedule.session.save", {
    group: of,
    startsAt,
    duration: 60,
    ...values,
  }).id;
const plan = (club: Club, of: string, values: Record<string, unknown> = {}) =>
  club.call<{ count: number }>("schedule.series.create", {
    group: of,
    slots: [{ weekday: 4, startsAt: "10:00", duration: 60 }],
    from: TODAY,
    until: "2027-01-10",
    ...values,
  });
const service = (club: Club): Row =>
  club.add("catalog.service", {
    name: "A1",
    kind: "term_course",
    price: 800_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "once",
    entitlement_unit: "session",
    entitlement_amount: 8,
  });

describe("one of the staff, brought in and used", () => {
  const staff = (): readonly Column[] => [
    ["name", "Deniz Ak", "Ece Can"],
    ["title", "Eğitmen", "Eğitmen"],
    ["phone", "0532 111 22 33", ""],
  ];
  it.each<[string, (club: Club, id: string) => void, string]>([
    [
      "a group",
      (club, id) => {
        group(club, { instructor: id });
      },
      "bir grubun başında. İşten ayrıldıysa sayfasında “Çalışıyor” işaretini kaldırın.",
    ],
    [
      "a lesson",
      (club, instructor) => {
        lesson(club, group(club).id, { instructor });
      },
      "adına yazılmış ders var",
    ],
    [
      "a weekly plan",
      (club, instructor) => {
        plan(club, group(club).id, { instructor });
      },
      "adına yazılmış ders var",
    ],
    [
      "an absence",
      (club, staffId) => {
        club.call("schedule.absence.save", {
          staff: staffId,
          from: TODAY,
          to: TODAY,
        });
      },
      "yazılmış izni var",
    ],
    [
      "earnings",
      (club, id) => {
        club.add("commission.rule", {
          name: "Kural",
          method: "per_session",
          amount: 50_000,
          employee: id,
        });
      },
      "hakedişi var",
    ],
    [
      "an entry of their account",
      (club, id) => {
        club.engine().services.employee.ledger.record({
          staffId: id,
          kind: "advance",
          date: TODAY,
          amount: 5000,
          paymentMethod: "cash",
        } as never);
      },
      "hesabında maaş ya da hareket var",
    ],
    [
      "a school service",
      (club, driver) => {
        club.add("routes.route", {
          name: "Moda",
          driver,
          stops: [{ name: "İskele", outbound: "07:40", return: null }],
        });
      },
      "bir servisin şoförü",
    ],
    [
      "a fault",
      (club, id) => {
        const hall = club.add("units.unit", { name: "Salon", kind: "hall" });
        club.add("facility.request", {
          fault_kind: club.page("facility.kind").rows[0]?.id,
          detail: "Kapı",
          unit: hall.id,
          staff: id,
        });
      },
      "adına yazılmış arıza var",
    ],
    [
      "a lead",
      (club, owner) => {
        club.add("leads.opportunity", {
          name: "Can Er",
          phone: "0535 444 55 66",
          source: "referral",
          owner,
        });
      },
      "ilgilendiği aday var",
    ],
  ])("stays with %s", (_, use, why) => {
    staysWhenUsed("staff.employee", staff, use, why);
  });

  it("stays with a row of the sector's own", () => {
    const schema = defineSectorSchema("deneme", {
      dose: {
        columns: {
          employee_id: column.ref("employee_staff"),
          note: column.required,
        },
      },
    });
    staysWhenUsed(
      "staff.employee",
      staff,
      (club, id) => {
        createStore(club.engine().data, schema.table.dose).insert({
          employee_id: id,
          note: "08:00",
        });
      },
      "adına yazılmış kayıt var",
      openClub({
        sector: {
          modules: [
            defineSectorModule("deneme", {
              tables: schema.tables,
              steps: [schema.sql],
              after: ["employee"],
            }),
          ],
        },
      })
    );
  });

  it("keeps the person's card and its phone, and leaves by their own", () => {
    const club = openClub();
    const { batch, ids } = bring(club, "staff.employee", staff());
    const [card] = club.read(
      "SELECT c.id, c.version FROM party_contact c JOIN employee_staff e ON e.contact_id = c.id WHERE e.id = ?",
      ids[0]
    ) as [Row];
    expect(club.why("party.contact:remove", card)).toContain(
      "kaydı buradan silinmez"
    );
    expect(club.get("staff.employee", ids[0])["phone"]).toBe("+905321112233");
    expect(
      club.change("staff.employee", club.get("staff.employee", ids[0]), {
        active: false,
      })
    ).toMatchObject({ active: false, left_on: TODAY });
    // Nothing names either of them: the one changed since stays, the other goes with its person.
    expect(club.call("staff.employee:import-undo", batch)).toMatchObject({
      done: 1,
    });
    goes(club, "staff.employee", ids[0]);
  });

  it("is not held by what a removed record left behind", () => {
    const club = openClub();
    const ids = bring(club, "staff.employee", staff()).ids;
    const of = group(club, { instructor: ids[0] });
    const open = lesson(club, of.id);
    // An older version removed a group with its lessons there.
    sql(
      club,
      "UPDATE membership_group SET deleted_at = ? WHERE id = ?",
      DELETED,
      of.id
    );
    goes(club, "staff.employee", ids[0]);
    expect(open).not.toBe("");

    // The lessons of a plan were taken off the board: the plan itself holds nobody.
    const other = group(club, { name: "Yıldızlar" });
    plan(club, other.id, { instructor: ids[1] });
    club.call("schedule.series.end", { group: other.id, from: TODAY });
    goes(club, "staff.employee", ids[1]);
    goes(club, "program.group", other.id);
  });

  it("is still paid, named and planned in a file where they were removed", () => {
    const club = openClub();
    const [id] = bring(club, "staff.employee", staff()).ids;
    const of = group(club, { instructor: id });
    const held = lesson(club, of.id, {}, "2026-12-15T10:00");
    club.call("attendance.close", { session: held });
    club.add("commission.rule", {
      name: "Kural",
      method: "per_session",
      amount: 50_000,
    });
    club.call("schedule.absence.save", {
      staff: id,
      from: "2026-12-28",
      to: "2026-12-29",
    });
    sql(
      club,
      "UPDATE employee_staff SET deleted_at = ? WHERE id = ?",
      DELETED,
      id
    );

    club.call("commission.period.compute", {
      startsOn: "2026-12-01",
      endsOn: "2026-12-31",
    });
    expect(club.call("commission.month", { month: "2026-12" })).toMatchObject({
      entries: [{ name: "Deniz Ak", payableAmount: 50_000 }],
    });
    expect(plan(club, of.id).count).toBeGreaterThan(0);
    expect(club.get("program.group", of.id)["instructor_name"]).toBe(
      "Deniz Ak"
    );
    expect(club.call("schedule.absence.list", {})).toMatchObject([
      { name: "Deniz Ak", from: "2026-12-28", to: "2026-12-29" },
    ]);
  });

  it("gets their person's card back when it was removed on its own", () => {
    const club = openClub();
    const [id] = bring(club, "staff.employee", staff()).ids;
    sql(
      club,
      "UPDATE party_contact SET deleted_at = ? WHERE id = (SELECT contact_id FROM employee_staff WHERE id = ?)",
      DELETED,
      id
    );
    expect(club.get("staff.employee", id)["phone"]).toBeNull();
    expect(
      club.change("staff.employee", club.get("staff.employee", id), {
        name: "Deniz Akın",
        title: "Eğitmen",
      })
    ).toMatchObject({ name: "Deniz Akın", phone: "+905321112233" });
  });
});

describe("a group, brought in and used", () => {
  const groups = (): readonly Column[] => [["name", "Minikler", "Yıldızlar"]];
  it.each<[string, (club: Club, id: string) => void, string]>([
    [
      "a person",
      (club, to) => {
        club.call("program.member.move", {
          contact: club.person("Ada").id,
          from: null,
          to,
          on: TODAY,
          reason: "",
          isSure: true,
        });
      },
      "Birinin eklendiği grup",
    ],
    [
      "a lesson",
      (club, id) => {
        lesson(club, id);
      },
      "Takviminde ders olan grup",
    ],
    [
      "someone in its line",
      (club, id) => {
        club.add("leads.queue", {
          contact: club.person("Ada").id,
          group: id,
          requested_on: TODAY,
          priority: 0,
        });
      },
      "Sırada bekleyeni olan grup",
    ],
    [
      "a match",
      (club, id) => {
        club.add("match.match", {
          opponent: "Kartal",
          group: id,
          date: "2026-12-26",
          time: "14:00",
        });
      },
      "Maçı olan grup",
    ],
  ])("stays with %s", (_, use, why) => {
    staysWhenUsed("program.group", groups, use, why);
  });
});

describe("a person, brought in and used", () => {
  const people = (): readonly Column[] => [["name", "Ada Kaya", "Ece Kaya"]];
  it.each<[string, (club: Club, id: string) => void, string]>([
    [
      "a lesson",
      (club, contact) => {
        club.call("schedule.book", {
          session: lesson(club, group(club).id),
          contact,
        });
      },
      "Adına ders yazılmış kişi",
    ],
    [
      "a place in line",
      (club, contact) => {
        club.add("leads.queue", {
          contact,
          group: group(club).id,
          requested_on: TODAY,
          priority: 0,
        });
      },
      "Sırada bekleyen kişi",
    ],
    [
      "a flat of theirs",
      (club, contact) => {
        club.call("units.owner.change", {
          unit: club.add("units.unit", { name: "1", kind: "apartment" }).id,
          role: "owner",
          contact,
          on: TODAY,
        });
      },
      "Malik ya da kiracı olan kişi",
    ],
  ])("stays with %s", (_, use, why) => {
    staysWhenUsed("party.contact", people, use, why);
  });

  it("is not held by the lesson of a removed group", () => {
    const club = openClub();
    const [id] = bring(club, "party.contact", people()).ids;
    const of = group(club);
    club.call("schedule.book", { session: lesson(club, of.id), contact: id });
    sql(
      club,
      "UPDATE membership_group SET deleted_at = ? WHERE id = ?",
      DELETED,
      of.id
    );
    goes(club, "party.contact", id);
  });
});

describe("the other lists, brought in and used", () => {
  it("leaves a lead who has a lesson to try", () => {
    staysWhenUsed(
      "leads.opportunity",
      () => [
        ["name", "Can Er", "Ece Ak"],
        ["phone", "0535 444 55 66", "0535 444 55 67"],
        ["source", "Tavsiye", "Tavsiye"],
      ],
      (club, lead) => {
        const session = lesson(club, group(club).id);
        club.call("leads.trial.book", { lead, session });
      },
      "Adına ders yazılmış kişi"
    );
  });

  it("asks a lead's person to be removed with the lead", () => {
    const club = openClub();
    const lead = club.add("leads.opportunity", {
      name: "Can Er",
      phone: "0535 444 55 66",
      source: "referral",
    });
    const { id, version } = club.get(
      "party.contact",
      lead["contact"] as string
    );
    expect(club.why("party.contact:remove", { id, version })).toContain(
      "Adına aday kaydı olan kişi"
    );
    goes(club, "leads.opportunity", lead.id);
    expect(club.refusal("party.contact:get", id)).toBe("NOT_FOUND");
  });

  it("leaves a place that has a lesson", () => {
    staysWhenUsed(
      "units.unit",
      () => [
        ["name", "Salon 1", "Salon 2"],
        ["kind", "Salon", "Salon"],
      ],
      (club, room) => {
        lesson(club, group(club).id, { room });
      },
      "Takviminde ders olan yer"
    );
  });

  it("takes an enrolment back with the place and the rights it brought", () => {
    const club = openClub();
    const of = group(club);
    service(club);
    const [ada, ece] = ["Ada", "Ece"].map((name) => club.person(name).id) as [
      string,
      string,
    ];
    // Ece was in the group before: that place is not the enrolment's to take.
    club.call("program.member.move", {
      contact: ece,
      from: null,
      to: of.id,
      on: "2026-12-01",
      reason: "",
      isSure: true,
    });
    const { batch, ids } = bring(club, "enrollment.enrollment", [
      ["contact", "Ada", "Ece"],
      ["service", "A1", "A1"],
      ["group", "Minikler", "Minikler"],
      ["starts_on", "22.12.2026", "22.12.2026"],
      ["remaining", 5, 5],
    ]);
    expect(club.get("program.group", of.id)["members"]).toBe(2);
    expect(club.call("enrollment.enrollment:import-undo", batch)).toMatchObject(
      {
        done: 2,
        skipped: [],
      }
    );
    expect(
      club.read(
        "SELECT contact_id, enrollment_id FROM membership_group_member WHERE deleted_at IS NULL"
      )
    ).toEqual([{ contact_id: ece, enrollment_id: null }]);
    const { packages } = club.engine().services.entitlements;
    expect(
      ids.flatMap((enrollment) =>
        packages.list({
          owner: { type: "membership.enrollment", id: enrollment },
        })
      )
    ).toEqual([]);
    goes(club, "party.contact", ada);
  });

  it("leaves an enrolment a certificate was given for", () => {
    staysWhenUsed(
      "enrollment.enrollment",
      (club) => {
        service(club);
        group(club);
        club.person("Ada");
        club.person("Ece");
        return [
          ["contact", "Ada", "Ece"],
          ["service", "A1", "A1"],
          ["group", "Minikler", "Minikler"],
          ["starts_on", "01.12.2026", "01.12.2026"],
        ];
      },
      (club, enrollment) => {
        const { contact, group: of } = club.get(
          "enrollment.enrollment",
          enrollment
        );
        const session = lesson(club, of as string, {}, "2026-12-15T10:00");
        club.call("attendance.mark", { session, contact, status: "present" });
        club.call("attendance.close", { session });
        club.call("assessment.certificate.issue", {
          enrollment,
          kind: "attendance",
        });
      },
      "belge verilmiş kayıt silinmez"
    );
  });

  // An expense is never removed: its undo gives the money back, but for one that was shared out.
  it("leaves an expense that was shared out to the flats", () => {
    const club = openClub({ spec: { assembly: "share" } });
    const flat = club.add("units.unit", {
      name: "1",
      kind: "apartment",
      land_share: 10,
    });
    club.call("units.owner.change", {
      unit: flat.id,
      role: "owner",
      contact: club.person("Ada").id,
      on: "2026-01-01",
    });
    const till = club.add("treasury.account", { name: "Banka", kind: "bank" });
    const { batch, ids } = bring(club, "treasury.expense", [
      ["date", "22.12.2026", "22.12.2026"],
      ["category", "Kira", "Kira"],
      ["amount", 3400, 100],
      ["account", "Banka", "Banka"],
    ]);
    const sharing = {
      expenses: [ids[0]],
      key: club.page("allocation.key").rows[0]?.id,
      payer: "owner",
    };
    const { token } = club.call<{ token: string }>(
      "allocation.run.preview",
      sharing
    );
    club.call("allocation.run.post", { ...sharing, token, dueOn: TODAY });
    expect(club.call("treasury.expense:import-undo", batch)).toMatchObject({
      done: 1,
      skipped: [{}],
    });
    expect(club.get("treasury.account", till.id)["balance"]).toBe(-340_000);
    expect(club.get("treasury.expense", ids[0])["is_taken_back"]).toBe(false);
  });
});

/** The table a step reads whole; a search by a kind or a status alone reads as good as all of it. */
const readWhole = (step: string): string | null => {
  const [, how, table, by] =
    /^(SCAN|SEARCH) (\S+)(?:.*\((.+)\))?/u.exec(step) ?? [];
  if (table === undefined) return null;
  const columns = [...(by ?? "").matchAll(/(\w+)[=<>]/gu)].map(
    ([, name]) => name
  );
  return how === "SCAN" ||
    columns.every((name) =>
      /(?:^|_)(?:type|kind|status|state)$/u.test(name as string)
    )
    ? table
    : null;
};

// Taking an import back asks this for every row: a table that grows with the years is not read whole.
it("finds what names a record by an index", () => {
  const club = openClub();
  const { db } = club.engine().data;
  const prepare = vi.spyOn(db, "prepare");
  const { inUse } = club.engine().hooks;
  const read = Object.fromEntries(
    ["party.contact", "employee.staff", "units.unit", "membership.group"].map(
      (type) => {
        prepare.mockClear();
        for (const check of inUse) check(type, club.person("Ada").id);
        const asked = new Set(
          prepare.mock.calls
            .map(([sql]) => sql)
            .filter(
              (sql) =>
                /^SELECT (1|COUNT)/u.test(sql) && !sql.includes("sqlite_schema")
            )
        );
        return [
          type,
          [...asked].flatMap((sql) =>
            (
              db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as {
                detail: string;
              }[]
            ).flatMap(({ detail }) => readWhole(detail) ?? [])
          ),
        ];
      }
    )
  );
  prepare.mockRestore();
  // Only what a business has a few of: its months, services, lines, matches, meetings and papers given.
  expect(read).toEqual({
    "party.contact": ["f", "membership_queue_entry"],
    "employee.staff": [
      "commission_share",
      "commission_period",
      "commission_period",
      "commission_period",
      "route_route",
    ],
    "units.unit": ["membership_group", "membership_meeting_attendee"],
    "membership.group": ["membership_queue_entry", "membership_match"],
  });
});

describe("what stays is told in the program's own words", () => {
  const openOwn = (): Club => openClub({ spec: { terms: FACES.club.terms } });

  it("of a group, a person, a place and one of the staff", () => {
    const club = openOwn();
    const why = (record: string, id: string): string => {
      const { version } = club.get(record, id);
      return club.why(`${record}:remove`, { id, version });
    };
    const room = club.add("units.unit", { name: "Salon 1", kind: "hall" });
    const coach = club.add("staff.employee", { name: "Hoca", title: "Koç" });
    const taught = group(club, { name: "Yıldızlar", instructor: coach.id });
    expect(why("staff.employee", coach.id)).toContain(
      "Bu antrenör silinmez: bir takımın başında."
    );

    const played = group(club);
    const session = lesson(club, played.id, { room: room.id });
    expect(why("program.group", played.id)).toContain(
      "Takviminde antrenman olan takım silinmez"
    );
    expect(why("units.unit", room.id)).toContain(
      "Takviminde antrenman olan tesis silinmez"
    );
    const ada = club.person("Ada");
    club.call("schedule.book", { session, contact: ada.id });
    expect(why("party.contact", ada.id)).toContain(
      "Adına antrenman yazılmış kişi"
    );

    club.call("program.member.move", {
      contact: ada.id,
      from: null,
      to: taught.id,
      on: TODAY,
      reason: "",
      isSure: true,
    });
    expect(why("program.group", taught.id)).toContain(
      "Birinin eklendiği takım silinmez"
    );
  });
});

import { createHash, randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { openClub } from "../support/club";
import type { Club, Row } from "../support/club";

type Answer = {
  readonly pass: string | null;
  readonly isAllowed: boolean;
  readonly direction: string;
  readonly message: string;
  readonly warnings: readonly { readonly message: string }[];
  readonly person: {
    readonly name: string;
    readonly service: string | null;
    readonly endsOn: string | null;
    readonly remaining: number | null;
  } | null;
};
type Enrolled = { enrollment: string; contact: string; account: string };
type Passes = {
  readonly total: number;
  readonly rows: readonly {
    readonly id: string;
    readonly name: string | null;
    readonly isAllowed: boolean;
    readonly isTakenBack: boolean;
    readonly override: string | null;
    readonly warning: string | null;
  }[];
};

/** A club whose clock the scenario moves (local time, Türkiye). */
const door = (spec?: Parameters<typeof openClub>[0]) => {
  let at = "2026-12-22T12:00";
  const club = openClub({
    ...spec,
    now: () => Date.parse(`${at}:00+03:00`),
  });
  return {
    club,
    at: (local: string) => {
      at = local;
    },
    enter: (code: string) => club.call<Answer>("gate.enter", { code }),
  };
};
const membership = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("catalog.service", {
    name: "Aylık üyelik",
    kind: "membership",
    price: 150_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "once",
    duration_days: 30,
    ...values,
  });
const join = (
  club: Club,
  service: Row,
  values: Record<string, unknown> = {}
): Enrolled =>
  club.call("enrollment.wizard.submit", {
    person: { name: "Selin Arslan" },
    service: service.id,
    startsOn: "2026-12-10",
    isSure: true,
    ...values,
  });
/** Writes the number of the person's card. */
const card = (club: Club, contact: string, code = "K1"): Row =>
  club.change("party.contact", club.get("party.contact", contact), {
    card_no: code,
  });
const pay = (club: Club, { account }: Enrolled): void =>
  club.pay(account, 150_000, "2026-12-10");

describe("the gate", () => {
  it("S09: refuses outside the hours and warns of a debt", () => {
    const { club, at, enter } = door();
    const morning = membership(club, {
      windows: [{ weekday: "2", starts_at: "07:00", ends_at: "13:00" }],
    });
    const selin = join(club, morning);
    card(club, selin.contact);
    const inside = enter("K1");
    expect(inside).toMatchObject({
      isAllowed: true,
      direction: "in",
      person: {
        name: "Selin Arslan",
        service: "Aylık üyelik",
        remaining: null,
      },
    });
    // The fee's day is today: nothing is late yet.
    expect(inside.warnings).toHaveLength(0);
    expect(club.call("gate.inside")).toEqual([
      expect.objectContaining({ name: "Selin Arslan" }),
    ]);
    at("2026-12-22T14:00");
    expect(enter("K1").direction).toBe("out");
    at("2026-12-22T14:30");
    expect(enter("K1")).toMatchObject({
      isAllowed: false,
      message: "Üyelik bu saatte giriş vermiyor.",
    });
    at("2026-12-29T07:30");
    expect(enter("K1")).toMatchObject({
      isAllowed: true,
      warnings: [{ code: "debt" }],
    });
    at("2026-12-29T07:45");
    enter("K1");
    club.call("core.settings.save", { key: "gate.debt_block", value: true });
    at("2026-12-29T08:00");
    expect(enter("K1").isAllowed).toBe(false);
    pay(club, selin);
    at("2026-12-29T08:10");
    expect(enter("K1")).toMatchObject({ isAllowed: true, warnings: [] });
  });

  it("takes one right a day, gives it back, and says when none is left", () => {
    const { club, at, enter } = door();
    const ten = membership(club, {
      entitlement_unit: "entry",
      entitlement_amount: 2,
    });
    const selin = join(club, ten);
    pay(club, selin);
    card(club, selin.contact);
    const first = enter("K1");
    expect(first.person?.remaining).toBe(1);
    at("2026-12-22T13:00");
    enter("K1");
    at("2026-12-22T15:00");
    const again = enter("K1");
    expect(again.person?.remaining).toBe(1);
    // The day's right comes back once none of its entries stands.
    for (const { pass } of [first, again])
      club.call("gate.pass.reverse", { pass, reason: "Yanlış kart okundu" });
    at("2026-12-23T10:00");
    enter("K1");
    at("2026-12-23T11:00");
    enter("K1");
    const rows = club.call<Passes>("gate.passes", {}).rows;
    expect(rows.some(({ isTakenBack }) => isTakenBack)).toBe(true);
    for (const day of ["24", "25", "26"]) {
      at(`2026-12-${day}T10:00`);
      if (!enter("K1").isAllowed) break;
      at(`2026-12-${day}T11:00`);
      enter("K1");
    }
    at("2026-12-28T10:00");
    const refused = enter("K1");
    expect(refused).toMatchObject({
      isAllowed: false,
      message: "Giriş hakkı kalmadı.",
      person: { remaining: 0 },
    });
    expect(
      club.call("gate.override", {
        pass: refused.pass,
        reason: "izin",
      })
    ).toMatchObject({ isAllowed: true });
    expect(
      club.call<Passes>("gate.passes", {
        from: "2026-12-28",
        to: "2026-12-28",
        contact: selin.contact,
      })
    ).toMatchObject({
      total: 2,
      rows: expect.arrayContaining([
        expect.objectContaining({ override: "Neden: izin" }),
      ]),
    });
    expect(
      club.call<Passes>("gate.passes", { isRefused: true, search: "arslan" })
        .total
    ).toBe(2);
    expect(club.call<Passes>("gate.passes", { search: "yok" }).total).toBe(0);
  });

  it("finds one without a card by name or phone, and a refusal is no entry", () => {
    const { club, at, enter } = door();
    const selin = join(club, membership(club), {
      person: { name: "Selin Arslan", phone: "0532 700 10 01" },
    });
    const find = (text: string) =>
      club
        .call<{ id: string; name: string }[]>("gate.find", { text })
        .map(({ name }) => name);
    expect(find("ARSLAN")).toEqual(["Selin Arslan"]);
    expect(find("0532 700 10 01")).toEqual(["Selin Arslan"]);
    // A card's code asks for nobody.
    expect(find("04A3B2")).toEqual([]);
    expect(find("123")).toEqual([]);
    card(club, selin.contact, "Selin");
    expect(find("Selin")).toEqual([]);
    const pass = () =>
      club.call<Answer>("gate.enter.person", { contact: selin.contact });
    expect(pass()).toMatchObject({ isAllowed: true, direction: "in" });
    at("2026-12-22T12:10");
    expect(pass()).toMatchObject({ isAllowed: true, direction: "out" });
    at("2026-12-22T12:30");
    enter("YOK");
    const count = (query: Record<string, unknown>): number =>
      club.call<Passes>("gate.passes", query).total;
    expect(count({ isRefused: false })).toBe(2);
    expect(count({ isRefused: true })).toBe(1);
    expect(count({})).toBe(3);
  });

  it("says who has no membership, whose is frozen and whose is over", () => {
    const { club, at, enter } = door();
    const guest = club.person("Can Ak");
    card(club, guest.id, "K2");
    expect(enter("K2").message).toBe("Geçerli üyeliği yok.");
    const { id, version } = club.get("party.contact", guest.id);
    expect(club.why("party.contact:remove", { id, version })).toContain(
      "Girişi olan kişi silinmez"
    );
    const later = join(club, membership(club), {
      person: { name: "Ece Su" },
      startsOn: "2027-01-10",
    });
    card(club, later.contact, "K3");
    expect(enter("K3").message).toBe("Geçerli üyeliği yok.");
    const selin = join(
      club,
      membership(club, { freeze_allowance_days: 10, freeze_allowance_count: 1 })
    );
    card(club, selin.contact);
    club.call("enrollment.freeze", {
      enrollment: selin.enrollment,
      startsOn: "2026-12-22",
      endsOn: "2026-12-25",
      reason: "Tatil",
    });
    expect(enter("K1").message).toBe("Üyeliği dondurulmuş.");
    at("2027-03-01T12:00");
    expect(enter("K1").message).toBe("Üyeliğinin süresi bitti.");
    expect(enter("BİLİNMEYEN")).toMatchObject({
      isAllowed: false,
      person: null,
    });
  });

  it("marks the lesson one comes in for", () => {
    const { club, at, enter } = door();
    const service = membership(club, {
      kind: "term_course",
      entitlement_unit: "session",
      entitlement_amount: 8,
    });
    const group = club.add("program.group", {
      name: "Pilates",
      service: service.id,
    });
    const selin = join(club, service, { group: group.id });
    pay(club, selin);
    card(club, selin.contact);
    const lesson = (startsAt: string): string =>
      club.call<{ id: string }>("schedule.session.save", {
        group: group.id,
        startsAt,
        duration: 60,
      }).id;
    const early = lesson("2026-12-22T09:00");
    const now = lesson("2026-12-22T12:20");
    const statusOf = (session: string): unknown =>
      club.call<{ people: readonly { status: string | null }[] }>(
        "attendance.list",
        { session }
      ).people[0]?.status;
    expect(enter("K1").isAllowed).toBe(true);
    expect(statusOf(now)).toBe("present");
    expect(statusOf(early)).not.toBe("present");
    club.call("attendance.close", { session: now });
    // Out and in again: the closed lesson is left alone.
    at("2026-12-22T12:30");
    enter("K1");
    at("2026-12-22T12:40");
    expect(enter("K1").isAllowed).toBe(true);
    expect(statusOf(now)).toBe("present");
  });

  it("answers with the last photo kept on the person's card", () => {
    const { club, at } = door();
    const selin = join(club, membership(club));
    card(club, selin.contact);
    const { attachments } = club.engine().services;
    const keep = (kind: "image" | "pdf", category: string): string => {
      const hash = createHash("sha256").update(randomUUID()).digest("hex");
      const extension = kind === "image" ? "jpg" : "pdf";
      attachments.putFile({
        hash,
        storedName: `${hash}.${extension}`,
        size: 8,
        mime: kind === "image" ? "image/jpeg" : "application/pdf",
        extension,
        kind,
        width: null,
        height: null,
        thumbnail: null,
      });
      attachments.createDocument({
        entity: { type: "party.contact", id: selin.contact },
        title: "Belge",
        category,
        file: { hash, fileName: `belge.${extension}` },
        expiresOn: null,
      });
      return hash;
    };
    const photo = () =>
      club.call<{ person: { photo: string | null } }>("gate.enter", {
        code: "K1",
      }).person.photo;
    keep("image", "identity");
    keep("pdf", "photo");
    expect(photo()).toBeNull();
    const kept = keep("image", "photo");
    expect(photo()).toBe(kept);
    at("2026-12-22T12:05");
    const newer = keep("image", "photo");
    expect(photo()).toBe(newer);
  });

  it("opens to the card its person has now, and keeps who came in", () => {
    const { club, enter } = door();
    const selin = join(club, membership(club));
    const { code } = card(club, selin.contact);
    expect(enter("K1").isAllowed).toBe(true);
    // The number printed on a card without one of its own opens as well.
    expect(club.call("shell.scan.route", { code })).toMatchObject({
      id: selin.contact,
      title: "Selin Arslan",
    });
    expect(club.call("shell.scan.route", { code: "yok" })).toBeNull();
    // A lost card opens nothing from the moment another number stands on the person's card.
    card(club, selin.contact, "K9");
    expect(enter("K1").isAllowed).toBe(false);
    expect(enter("K9").isAllowed).toBe(true);
    // The old card given to another opens for them, and is theirs only.
    const can = club.person("Can Ak");
    card(club, can.id);
    expect(enter("K1").person?.name).toBe("Can Ak");
    card(club, can.id, "");
    card(club, selin.contact);
    expect(enter("K1").person?.name).toBe("Selin Arslan");
    const person = club.get("party.contact", selin.contact);
    expect(
      club.refusal("party.contact:remove", {
        id: person.id,
        version: person.version,
      })
    ).not.toBeNull();
    const report = club.call<{ rows: readonly unknown[] }>(
      "dashboard.report.page",
      { id: "gate-entries" }
    );
    expect(report.rows.length).toBeGreaterThan(0);
  });
});

describe("the visitors", () => {
  it("come to a flat or a person, and leave", () => {
    const { club } = door();
    const flat = club.add("units.unit", {
      name: "Daire 5",
      kind: "apartment",
    });
    const host = club.person("Ali Kaya");
    const courier = club.add("gate.visitor", {
      name: "Veli Kurye",
      unit: flat.id,
      plate: "34 ABC 123",
      relation: "Kurye",
    });
    expect(courier).toMatchObject({ unit: flat.id, left_at: null });
    const guest = club.add("gate.visitor", {
      name: "Oya Misafir",
      contact: host.id,
    });
    expect(
      club.change("gate.visitor", guest, { plate: "06 X 1" })
    ).toMatchObject({ contact_name: "Ali Kaya", relation: "" });
    expect(
      club.why("gate.visitor:save", { id: null, version: null, name: "X" })
    ).toContain("Nereye ya da kime geldiğini seçin.");
    club.call("gate.visitor.leave", { visitor: courier.id });
    const page = (filters: Record<string, unknown>): number =>
      club.page("gate.visitor", { filters }).total;
    expect(page({ inside: true })).toBe(1);
    expect(page({ inside: false })).toBe(1);
    expect(page({})).toBe(2);
    expect(page({ unit: [flat.id] })).toBe(1);
    expect(page({ day: { from: "2026-12-22", to: "2026-12-22" } })).toBe(2);
    expect(club.page("gate.visitor", { search: "kurye" }).total).toBe(1);
    expect(club.refusal("gate.visitor.leave", { visitor: "yok" })).toBe(
      "NOT_FOUND"
    );
    const row = club.get("units.unit", flat.id);
    expect(
      club.why("units.unit:remove", { id: row.id, version: row.version })
    ).toContain("Ziyaretçi kaydı olan yer silinmez.");
    const left = club.get("gate.visitor", courier.id);
    club.call("gate.visitor:remove", { id: left.id, version: left.version });
    expect(page({})).toBe(1);
    club.call("units.unit:remove", { id: row.id, version: row.version });
    const nobody = club.person("Hiç Gelmeyen");
    club.call("party.contact:remove", {
      id: nobody.id,
      version: nobody.version,
    });
  });
});

it("writes a pass on the company's day: a sample's past stays past", () => {
  const club = openClub({
    sector: {
      sample: (call, { today, on }) => {
        const { id } = call<{ row: Row }>("party.contact:save", {
          name: "Can Ak",
          role_member: true,
          card_no: "K9",
        }).row;
        on("2026-12-20", () => call("gate.enter", { code: "K9" }), "10:15");
        on("2026-12-20", () => {
          const { row } = call<{ row: Row }>("gate.visitor:save", {
            name: "Gül Ak",
            contact: id,
          });
          call("gate.visitor.leave", { visitor: row.id });
        });
        expect(today).toBe("2026-12-22");
      },
    },
  });
  club.call("sample.load");
  const { rows } = club.call<{ rows: { at: string }[] }>("gate.passes", {});
  const minute = (at: unknown): string => String(at).slice(0, 16);
  expect(rows.map(({ at }) => minute(at))).toEqual(["2026-12-20T07:15"]);
  const [visitor] = club.page("gate.visitor").rows;
  expect(visitor?.["day"]).toBe("2026-12-20");
  expect(minute(visitor?.["entered_at"])).toBe("2026-12-20T06:00");
  expect(minute(visitor?.["left_at"])).toBe("2026-12-20T06:00");
});

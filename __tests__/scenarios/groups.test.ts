import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Stay = {
  readonly groupName: string;
  readonly from: string;
  readonly to: string | null;
  readonly isNow: boolean;
};

const move = (club: Club, input: Record<string, unknown>): Stay[] =>
  club.call<Stay[]>("program.member.move", { on: TODAY, ...input });

const openCourse = () => {
  const club = openClub();
  const period = club.add("program.period", {
    name: "2026 Güz",
    starts_on: "2026-09-01",
    ends_on: "2027-01-31",
  });
  const [a1, a2] = ["A1", "A2"].map((name, index) =>
    club.add("program.level", { track: "İngilizce", order_no: index + 1, name })
  ) as [Row, Row];
  return { club, period, a1, a2 };
};

describe("the periods, the levels and the groups", () => {
  it("says where a period stands from its days", () => {
    const { club } = openCourse();
    club.add("program.period", {
      name: "2027 Bahar",
      starts_on: "2027-02-01",
      ends_on: "2027-06-15",
    });
    club.add("program.period", {
      name: "2025 Güz",
      starts_on: "2025-09-01",
      ends_on: "2026-01-31",
    });
    const states = club
      .page("program.period")
      .rows.map(({ name, state }) => [name, state]);
    expect(states).toEqual([
      ["2027 Bahar", "coming"],
      ["2026 Güz", "running"],
      ["2025 Güz", "over"],
    ]);
    expect(
      club.page("program.period", { filters: { state: ["running", "coming"] } })
        .total
    ).toBe(2);
    expect(club.page("program.period", { filters: { state: [] } }).total).toBe(
      3
    );
    expect(
      club.refusal("program.period:save", {
        id: null,
        version: null,
        name: "Ters",
        starts_on: "2027-02-01",
        ends_on: "2027-01-01",
      })
    ).toBe("INVALID");
  });

  it("numbers a group, says how full it is and lists it", () => {
    const { club, period, a1 } = openCourse();
    const coach = club.add("staff.employee", {
      name: "Deniz Ak",
      title: "Eğitmen",
    });
    const room = club.add("units.unit", {
      name: "Derslik 1",
      kind: "classroom",
      capacity: 12,
    });
    const group = club.add("program.group", {
      name: "Minikler",
      period: period.id,
      level: a1.id,
      instructor: coach.id,
      room: room.id,
      capacity: 2,
    });
    expect(group).toMatchObject({
      code: "G001",
      members: 0,
      fill: "0 / 2",
      status: "open",
    });
    move(club, { contact: club.person("Ada").id, to: group.id });
    expect(club.get("program.group", group.id)).toMatchObject({
      members: 1,
      fill: "1 / 2",
    });
    expect(
      club.add("program.group", { name: "Yıldızlar", code: "Y-1" })
    ).toMatchObject({ code: "Y-1", fill: "0" });
    expect(
      club.page("program.group", {
        filters: {
          instructor: [coach.id],
          level: [a1.id],
          period: [period.id],
          status: ["open"],
        },
      }).total
    ).toBe(1);
    expect(
      club.refusal("units.unit:remove", { id: room.id, version: room.version })
    ).toBe("CONFLICT");
    expect(
      club.refusal("program.group:remove", {
        id: group.id,
        version: group.version,
      })
    ).toBe("CONFLICT");
    expect(
      club.refusal("program.period:remove", {
        id: period.id,
        version: period.version,
      })
    ).toBe("CONFLICT");
    expect(
      club.refusal("program.level:remove", { id: a1.id, version: a1.version })
    ).toBe("CONFLICT");
    const other = club.page("program.group", { search: "yıldız" })
      .rows[0] as Row;
    club.call("program.group:remove", { id: other.id, version: other.version });
    club.engine().undo.undo();
    expect(club.page("program.group").total).toBe(2);
  });

  it("brings a removed group back", () => {
    const { club } = openCourse();
    const group = club.add("program.group", { name: "Minikler" });
    club.call("program.group:remove", { id: group.id, version: group.version });
    club.call("program.group:restore", {
      id: group.id,
      version: group.version + 1,
    });
    expect(club.get("program.group", group.id)["name"]).toBe("Minikler");
    expect(
      club.refusal("program.group:save", {
        id: null,
        version: null,
        name: "Ters",
        birth_year_from: 2015,
        birth_year_to: 2012,
      })
    ).toBe("INVALID");
  });

  it("removes a period and a level nothing uses", () => {
    const { club, period, a2 } = openCourse();
    club.call("program.period:remove", {
      id: period.id,
      version: period.version,
    });
    club.call("program.level:remove", { id: a2.id, version: a2.version });
    expect(club.page("program.period").total).toBe(0);
    expect(club.page("program.level").total).toBe(1);
  });

  it("moves a person from group to group with the days kept", () => {
    const { club } = openCourse();
    const [one, two] = ["Minikler", "Yıldızlar"].map((name) =>
      club.add("program.group", { name })
    ) as [Row, Row];
    const ada = club.person("Ada", { phone: "05321112233" });
    move(club, { contact: ada.id, to: one.id, on: "2026-10-01" });
    expect(
      move(club, {
        contact: ada.id,
        from: one.id,
        to: two.id,
        on: "2026-11-01",
        reason: "Saat değişti",
      })
    ).toMatchObject([
      { groupName: "Yıldızlar", from: "2026-11-01", to: null, isNow: true },
      {
        groupName: "Minikler",
        from: "2026-10-01",
        to: "2026-10-31",
        isNow: false,
        reason: "Saat değişti",
      },
    ]);
    expect(club.get("party.contact", ada.id)["group"]).toBe(two.id);
    expect(
      club.page("party.contact", { filters: { group: [two.id] } }).total
    ).toBe(1);
    expect(
      club.page("party.contact", { filters: { group: [one.id] } }).total
    ).toBe(0);
    expect(club.call("program.group.members", { group: two.id })).toMatchObject(
      [{ name: "Ada", phone: "+905321112233", isNow: true }]
    );
    // Left the day they came: the stay never was.
    expect(
      move(club, { contact: ada.id, from: two.id, on: "2026-11-01" })
    ).toHaveLength(1);
    expect(
      club.refusal("party.contact:remove", {
        id: ada.id,
        version: club.get("party.contact", ada.id).version,
      })
    ).toBe("BLOCKED");
  });

  it("refuses a second stay, a closed group and a closed period", () => {
    const { club, period } = openCourse();
    const group = club.add("program.group", {
      name: "Minikler",
      period: period.id,
    });
    const shut = club.add("program.group", { name: "Eski", status: "closed" });
    const ada = club.person("Ada");
    move(club, { contact: ada.id, to: group.id, on: "2026-10-01" });
    const code = (input: Record<string, unknown>) =>
      club.refusal("program.member.move", {
        contact: ada.id,
        on: TODAY,
        ...input,
      });
    expect(code({ to: group.id })).toBe("MEMBER_OVERLAP");
    expect(code({ to: shut.id })).toBe("WRONG_STATUS");
    expect(code({ from: shut.id, to: null })).toBe("WRONG_STATUS");
    expect(code({ from: group.id, to: null, on: "2026-09-01" })).toBe(
      "WRONG_STATUS"
    );
    expect(code({ to: "yok" })).toBe("NOT_FOUND");
    expect(code({})).toBe("INVALID");
    const { data } = club.engine();
    data.db.exec(
      "UPDATE membership_period SET closed_at = '2026-12-01T00:00:00.000Z'"
    );
    expect(club.get("program.period", period.id)["state"]).toBe("closed");
    expect(code({ from: group.id, to: null })).toBe("PERIOD_LOCKED");
    const saved = (record: string, row: Row, values: Record<string, unknown>) =>
      club.refusal(`${record}:save`, {
        ...values,
        id: row.id,
        version: row.version,
      });
    expect(saved("program.period", period, { name: "Güz" })).toBe(
      "PERIOD_LOCKED"
    );
    expect(saved("program.group", group, { name: "Büyükler" })).toBe(
      "PERIOD_LOCKED"
    );
    expect(saved("program.group", group, { period: null })).toBe(
      "PERIOD_LOCKED"
    );
  });

  it("takes nothing back in a period closed since, but still makes two cards one", () => {
    const { club, period } = openCourse();
    const group = club.add("program.group", {
      name: "Minikler",
      period: period.id,
    });
    const [ada, twin] = [club.person("Ada Ak"), club.person("Ada Ak")];
    move(club, { contact: ada.id, to: group.id, on: "2026-10-01" });
    move(club, { contact: twin.id, to: group.id, on: "2026-11-01" });
    const last = club.call<{ step: number }>("core.undo.peek");
    club
      .engine()
      .data.db.exec(
        "UPDATE membership_period SET closed_at = '2026-12-01T00:00:00.000Z'"
      );
    expect(club.refusal("core.undo", { step: last.step })).toBe(
      "PERIOD_LOCKED"
    );
    // The finder gives the version the merge checks.
    const [{ version }] = club.call<[{ version: number }]>(
      "party.duplicates.find",
      { name: "Ada Ak", exclude: ada.id }
    );
    club.call("party.duplicates.merge", {
      keep: ada.id,
      merge: twin.id,
      version,
    });
    expect(club.get("program.group", group.id)["members"]).toBe(1);
    // And taken back, the closed period's stays are each their own person's again.
    club.call("party.duplicates.unmerge", { merge: twin.id });
    expect(club.get("program.group", group.id)["members"]).toBe(2);
  });

  it("offers the groups that suit first and asks before one that does not", () => {
    const { club, a1, a2 } = openCourse();
    const full = club.add("program.group", { name: "Dolu", capacity: 1 });
    club.add("program.group", {
      name: "Gençler",
      birth_year_from: 2010,
      birth_year_to: 2012,
    });
    club.add("program.group", { name: "İleri", level: a2.id });
    club.add("program.group", { name: "Temel", level: a1.id });
    club.add("program.group", { name: "Kapalı", status: "closed" });
    move(club, { contact: club.person("Ece").id, to: full.id });
    const ada = club.person("Ada", { birth_date: "2016-05-01" });
    const { data } = club.engine();
    data.db
      .prepare(
        `INSERT INTO membership_level_move (id, version, created_at, updated_at, contact_id, to_level_id, decided_on, basis)
       VALUES (?, 1, '2026-12-01', '2026-12-01', ?, ?, '2026-12-01', 'manual')`
      )
      .run("0193a000-0000-7000-8000-000000000001", ada.id, a1.id);
    expect(
      club
        .call<{ name: string; misfits: string[] }[]>("program.group.suggest", {
          contact: ada.id,
        })
        .map(({ name, misfits }) => [name, misfits])
    ).toEqual([
      ["Temel", []],
      ["Dolu", ["full"]],
      ["Gençler", ["birth_year"]],
      ["İleri", ["level"]],
    ]);
    // Someone not written yet, known by a birthday alone.
    expect(
      club
        .call<{ name: string }[]>("program.group.suggest", {
          birthDate: "2016-05-01",
        })
        .map(({ name }) => name)
    ).toContain("Temel");
    expect(club.call("program.group.suggest", {})).toHaveLength(4);
    const into = { contact: ada.id, to: full.id, on: TODAY };
    expect(() => move(club, into)).toThrow(/Dolu: yer yok\./);
    expect(move(club, { ...into, isSure: true })).toMatchObject([
      { groupName: "Dolu" },
    ]);
  });
});

it("gives the next free code when a person has written the one that was due", () => {
  const club = openClub();
  const group = (values: Record<string, unknown>): string =>
    club.add("program.group", { name: "Grup", ...values })["code"] as string;
  expect(group({ code: "g001" })).toBe("g001");
  expect(group({})).toBe("G002");
  expect(() => group({ code: "G002" })).toThrow("Bu kod “Grup” kaydında");
});

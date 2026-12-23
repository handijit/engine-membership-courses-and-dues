import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Completion = {
  readonly id: string;
  readonly on: string;
  readonly note: string;
  readonly isVoided: boolean;
};

const NOWHERE = "0198f0a0-0000-7000-8000-000000000000";
const kindOf = (club: Club, label: string): Row =>
  club.page("facility.kind").rows.find((row) => row["label"] === label) as Row;
const flatOf = (club: Club, name = "1"): Row =>
  club.add("units.unit", { name, kind: "apartment" });
const report = (
  club: Club,
  unit: Row,
  values: Record<string, unknown> = {}
): Row =>
  club.add("facility.request", {
    unit: unit.id,
    fault_kind: kindOf(club, "Su ve tesisat").id,
    detail: "Mutfakta su sızıyor",
    ...values,
  });
const states = (club: Club, status: string): readonly unknown[] =>
  club
    .page("facility.request", { filters: { status: [status] } })
    .rows.map((row) => row["detail"]);

describe("faults", () => {
  it("is given to one of the staff as it is written, and to another later", () => {
    const club = openClub();
    const flat = flatOf(club);
    const employee = (name: string): Row =>
      club.add("staff.employee", { name, title: "Görevli" });
    const [hasan, veli] = [employee("Hasan Koç"), employee("Veli Ak")];
    const known = report(club, flat, { staff: hasan.id });
    expect(known).toMatchObject({ status: "assigned", assignee: "Hasan Koç" });
    expect(
      club.change("facility.request", known, { staff: veli.id })
    ).toMatchObject({ status: "assigned", assignee: "Veli Ak" });
    expect(
      club.change("facility.request", club.get("facility.request", known.id), {
        detail: "Banyoda su sızıyor",
      })
    ).toMatchObject({ assignee: "Veli Ak" });
  });

  it("Y5: is reported, given to one of the staff and closed with what was done", () => {
    const club = openClub();
    const flat = flatOf(club);
    const ada = club.person("Ada");
    const hasan = club.add("staff.employee", {
      name: "Hasan Koç",
      title: "Görevli",
    });
    const fault = report(club, flat, { reporter: ada.id });
    expect(fault).toMatchObject({
      status: "open",
      unit_name: "1",
      fault_kind_name: "Su ve tesisat",
      reporter_name: "Ada",
      opened_on: TODAY,
      assignee: null,
      days: 0,
    });
    expect(() => report(club, flat, { fault_kind: NOWHERE })).toThrow(
      "Arızanın türünü seçin"
    );
    expect(club.why("facility.assign", { fault: fault.id })).toContain(
      "Bir görevli seçin"
    );
    club.call("facility.assign", { fault: fault.id, staff: hasan.id });
    expect(club.get("facility.request", fault.id)).toMatchObject({
      status: "assigned",
      assignee: "Hasan Koç",
    });
    // A firm is called in instead.
    club.call("facility.assign", { fault: fault.id, vendor: " Su Usta " });
    expect(club.get("facility.request", fault.id)["assignee"]).toBe("Su Usta");
    expect(
      club.refusal("facility.request:remove", {
        id: fault.id,
        version: club.get("facility.request", fault.id).version,
      })
    ).toBe("CONFLICT");
    club.call("facility.close", {
      fault: fault.id,
      workDone: "Conta değişti",
    });
    expect(club.get("facility.request", fault.id)).toMatchObject({
      status: "closed",
      work_done: "Conta değişti",
      completed_on: TODAY,
    });
    expect(
      club.why("facility.assign", { fault: fault.id, vendor: "Başka" })
    ).toContain("yeniden açın");
    club.call("facility.reopen", { fault: fault.id, reason: "Yine akıyor" });
    expect(states(club, "assigned")).toEqual(["Mutfakta su sızıyor"]);
    expect(
      club.refusal("facility.reopen", { fault: fault.id, reason: "Yine" })
    ).toBe("WRONG_STATUS");
    club.call("facility.close", { fault: fault.id, workDone: "Boru değişti" });
    expect(states(club, "closed")).toHaveLength(1);

    // The same thing in the same place within ninety days is shown beside the new one.
    const again = report(club, flat, { detail: "Yine su" });
    expect(club.call("facility.repeats", { fault: again.id })).toEqual([
      { id: fault.id, completedOn: TODAY, workDone: "Boru değişti" },
    ]);
    expect(
      club.refusal("units.unit:remove", { id: flat.id, version: flat.version })
    ).toBe("CONFLICT");
    expect(
      club.refusal("party.contact:remove", {
        id: ada.id,
        version: ada.version,
      })
    ).toBe("BLOCKED");
    const guest = club.person("Misafir");
    club.call("party.contact:remove", { id: guest.id, version: guest.version });
  });

  it("is put right while it is open, cancelled for a reason, removed when it was a mistake", () => {
    const club = openClub();
    const [first, second] = [flatOf(club), flatOf(club, "2")];
    const fault = report(club, first);
    expect(
      club.change("facility.request", fault, {
        unit: second.id,
        detail: "Banyoda su",
      })
    ).toMatchObject({ unit_name: "2", detail: "Banyoda su" });
    expect(
      club
        .page("facility.request", { filters: { unit: [second.id] } })
        .rows.map(({ id }) => id)
    ).toEqual([fault.id]);
    expect(
      club.page("facility.request", {
        filters: { kind: [kindOf(club, "Elektrik").id] },
      }).total
    ).toBe(0);
    expect(club.page("facility.request", { search: "banyo" }).total).toBe(1);
    // Closed at once, by whoever was there.
    const quick = report(club, first, { detail: "Lamba" });
    club.call("facility.close", { fault: quick.id, workDone: "Takıldı" });
    club.call("facility.cancel", { fault: fault.id, reason: "Yanlış daire" });
    expect(
      club.why("facility.close", { fault: fault.id, workDone: "Bitti" })
    ).toContain("iptal edilmiş");
    expect(() =>
      club.change("facility.request", club.get("facility.request", quick.id), {
        detail: "Başka",
      })
    ).toThrow("kapanmış");
    club.call("facility.request:remove", {
      id: fault.id,
      version: club.get("facility.request", fault.id).version,
    });
    expect(club.page("facility.request").total).toBe(1);
    expect(
      club.refusal("facility.close", { fault: NOWHERE, workDone: "Bitti" })
    ).toBe("NOT_FOUND");
    expect(
      club.call<{ rows: { values: Record<string, unknown> }[] }>(
        "dashboard.report.page",
        { id: "faults", request: { filters: {}, grouping: null, limit: 50 } }
      ).rows
    ).toMatchObject([{ values: { state: "Kapandı", days: 0, repeats: 0 } }]);
  });

  it("keeps the kinds as a list of the page", () => {
    const club = openClub();
    const water = kindOf(club, "Su ve tesisat");
    report(club, flatOf(club));
    expect(
      club.refusal("facility.kind:remove", {
        id: water.id,
        version: water.version,
      })
    ).toBe("CONFLICT");
    const own = club.add("facility.kind", { label: "Bahçe" });
    expect(club.change("facility.kind", own, { active: false })).toMatchObject({
      label: "Bahçe",
      active: false,
    });
    club.call("facility.kind:remove", {
      id: own.id,
      version: club.get("facility.kind", own.id).version,
    });
    expect(kindOf(club, "Bahçe")).toBeUndefined();
  });
});

describe("maintenance", () => {
  it("is counted from the last time, reminded of, and counted anew when done", () => {
    const club = openClub();
    const block = club.add("units.unit", { name: "A Blok", kind: "block" });
    const plan = (name: string, values: Record<string, unknown>): Row =>
      club.add("facility.plan", { name, unit: block.id, ...values });
    const lift = plan("Asansör", {
      months: 1,
      starts_on: "2026-11-10",
      note: "Yükselen Asansör",
    });
    plan("Jeneratör", { months: 6, starts_on: "2026-12-01" });
    plan("Hidrofor", { months: 12, starts_on: "2025-12-30" });
    expect(lift).toMatchObject({
      unit_name: "A Blok",
      due_on: "2026-12-10",
      last_on: null,
      remind_days: 15,
    });
    expect(club.call("facility.maintenance.due")).toMatchObject([
      { name: "Asansör", unit: "A Blok", isLate: true },
      { name: "Hidrofor", dueOn: "2026-12-30", isLate: false },
    ]);
    expect(
      club
        .call<{ waiting: { text: string; detail: string }[] }>(
          "dashboard.tiles"
        )
        .waiting.map(({ text, detail }) => [text, detail])
    ).toEqual([
      ["Asansör", "A Blok · bakım günü 10.12.2026, gecikti"],
      ["Hidrofor", "A Blok · bakım günü 30.12.2026"],
    ]);
    expect(
      club.why("facility.plan.done", { plan: lift.id, on: "2027-01-01" })
    ).toContain("Gelecek bir gün");
    const [made] = club.call<Completion[]>("facility.plan.done", {
      plan: lift.id,
      note: "Form 12",
    });
    expect(made).toMatchObject({ on: TODAY, note: "Form 12", isVoided: false });
    expect(club.get("facility.plan", lift.id)).toMatchObject({
      last_on: TODAY,
      due_on: "2027-01-22",
    });
    club.call("facility.plan.undone", {
      completion: made?.id,
      reason: "Yanlış plan",
    });
    expect(club.get("facility.plan", lift.id)).toMatchObject({
      last_on: null,
      due_on: "2026-12-10",
    });
    expect(
      club.call<Completion[]>("facility.plan.history", { plan: lift.id })
    ).toMatchObject([{ isVoided: true }]);

    const names = (query: Record<string, unknown>): unknown[] =>
      club.page("facility.plan", query).rows.map((row) => row["name"]);
    club.change("facility.plan", lift, { active: false, note: null });
    expect(names({ sort: { field: "due_on", direction: "asc" } })).toEqual([
      "Hidrofor",
      "Jeneratör",
      "Asansör",
    ]);
    expect(names({ filters: { active: true, unit: [block.id] } })).toEqual([
      "Hidrofor",
      "Jeneratör",
    ]);
    expect(
      club.refusal("units.unit:remove", {
        id: block.id,
        version: block.version,
      })
    ).toBe("CONFLICT");
    club.call("facility.plan:remove", {
      id: lift.id,
      version: club.get("facility.plan", lift.id).version,
    });
    expect(club.refusal("facility.plan.history", { plan: lift.id })).toBe(
      "NOT_FOUND"
    );
    const empty = club.add("units.unit", { name: "B Blok", kind: "block" });
    club.call("units.unit:remove", { id: empty.id, version: empty.version });
  });

  it("is in the list and the handover report again when its removal or its change is taken back", () => {
    const club = openClub();
    const block = club.add("units.unit", { name: "A Blok", kind: "block" });
    const lift = club.add("facility.plan", {
      name: "Asansör",
      unit: block.id,
      months: 1,
      starts_on: "2026-11-10",
    });
    const listed = (): unknown[] =>
      club
        .page("facility.plan", {
          sort: { field: "due_on", direction: "asc" },
        })
        .rows.map((row) => [row["name"], row["due_on"]]);
    const handed = (): unknown[] =>
      club
        .call<{ rows: { values: Record<string, unknown> }[] }>(
          "dashboard.report.page",
          { id: "building-handover", request: { filters: {} } }
        )
        .rows.map(({ values }) => values)
        .filter((row) => row["part_name"] === "Bakım planları")
        .map((row) => [row["name"], row["date"]]);
    const was = [["Asansör", "2026-12-10"]];
    expect([listed(), handed()]).toEqual([was, was]);

    // Each is asked first after a "Geri al": neither leans on the other's reading.
    const remove = () =>
      club.call("facility.plan:remove", {
        id: lift.id,
        version: club.get("facility.plan", lift.id).version,
      });
    remove();
    expect([listed(), handed()]).toEqual([[], []]);
    club.undo();
    expect(listed()).toEqual(was);
    remove();
    club.undo();
    expect(handed()).toEqual(was);

    const stretch = () =>
      club.change("facility.plan", club.get("facility.plan", lift.id), {
        starts_on: "2026-12-20",
      });
    stretch();
    expect([listed(), handed()]).toEqual(
      Array.from({ length: 2 }, () => [["Asansör", "2027-01-20"]])
    );
    club.undo();
    expect(handed()).toEqual(was);
    stretch();
    club.undo();
    expect(listed()).toEqual(was);
    stretch();
    club.undo();
    expect(club.get("facility.plan", lift.id)["due_on"]).toBe("2026-12-10");
  });
});

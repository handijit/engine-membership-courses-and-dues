// What a screen reads beside each of its rows. A partial index answers only a query that repeats its
// condition: without it a pass read every override, a member every account, a mark every refund.
import { expect, it, vi } from "vitest";

import { openClub, TODAY } from "./support/club";
import type { Club, Row } from "./support/club";

/** The steps SQLite takes for the one query of `work` that holds `part`. */
const planOf = (club: Club, part: string, work: () => unknown): string => {
  const { db } = club.engine().data;
  const prepare = vi.spyOn(db, "prepare");
  work();
  const asked = new Set(
    prepare.mock.calls.map(([sql]) => sql).filter((sql) => sql.includes(part))
  );
  prepare.mockRestore();
  expect(asked.size).toBe(1);
  return db
    .prepare(`EXPLAIN QUERY PLAN ${[...asked].join("")}`)
    .all()
    .map((step) => (step as { detail: string }).detail)
    .join("\n");
};

it("a pass finds the override that let it in by its index", () => {
  const club = openClub();
  const plan = planOf(club, "FROM entrycontrol_override o", () =>
    club.call("gate.passes", {})
  );
  expect(plan).toContain(
    "SEARCH o USING INDEX entrycontrol_override_granted_idx (granted_pass_id=?)"
  );
});

it("whether the people of a page owe is read from their own accounts", () => {
  const club = openClub();
  club.person("Ada", { role_member: true });
  const plan = planOf(club, "AS is_debtor", () => {
    club.page("party.contact");
  });
  expect(plan).not.toMatch(/SCAN (pa|m|b)\b/);
});

it("a member's debt is read from their own accounts", () => {
  const club = openClub();
  club.person("Ada", { role_member: true });
  const { id: meeting } = club.add("board.meeting", {
    body: "general_assembly",
    kind: "ordinary",
    date: TODAY,
    time: "19:30",
    place: "Lokal",
    agenda: [{ item: "Açılış" }],
  });
  const plan = planOf(club, "r.value = 'member'", () =>
    club.call("board.roll", { meeting })
  );
  expect(plan).toContain(
    "SEARCH a USING INDEX party_account_contact_idx (contact_id=?)"
  );
});

it("a mark finds the refund of an ended enrolment by its index", () => {
  const club = openClub();
  const service = club.add("catalog.service", {
    name: "İngilizce A1",
    kind: "term_course",
    price: 800_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "once",
    entitlement_unit: "session",
    entitlement_amount: 8,
  });
  const group: Row = club.add("program.group", {
    name: "A1 Akşam",
    service: service.id,
  });
  const { contact } = club.call<{ contact: string }>(
    "enrollment.wizard.submit",
    {
      person: { name: "Ada Ak" },
      service: service.id,
      group: group.id,
      startsOn: "2026-12-01",
      isSure: true,
    }
  );
  const { id: session } = club.call<{ id: string }>("schedule.session.save", {
    group: group.id,
    startsAt: "2026-12-21T18:00",
    duration: 90,
  });
  const plan = planOf(club, "LEFT JOIN membership_refund r", () =>
    club.call("attendance.mark", { session, contact, status: "present" })
  );
  expect(plan).toContain(
    "SEARCH r USING INDEX membership_refund_u1_idx (enrollment_id=?)"
  );
});

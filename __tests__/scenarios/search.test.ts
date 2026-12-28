import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

/** The ways a number is typed by who reads it from a phone, a card or a message. */
const TYPED = [
  "0532 555 12 34",
  "05325551234",
  "532 555 12 34",
  "+90 532 555 12 34",
  "1234",
] as const;
const PHONE = "0532 555 12 34";
const OTHER = "0533 444 99 88";

/** Every way finds the one it belongs to, and not the other. */
const findsBy = (find: (search: string) => readonly unknown[], own: unknown) =>
  expect(TYPED.map((search) => [search, find(search)])).toEqual(
    TYPED.map((search) => [search, [own]])
  );
const names =
  (club: Club, channel: string, column = "name", filters = {}) =>
  (search: string) =>
    club.page(channel, { search, filters }).rows.map((row) => row[column]);
const serviceOf = (club: Club): Row =>
  club.add("catalog.service", {
    name: "Gitar kursu",
    kind: "membership",
    price: 120_000,
    revenue_item: (club.page("catalog.revenue-item").rows[0] as Row).id,
  });

describe("a list finds a person by telephone", () => {
  it("in the people, their guardians, and those who owe", () => {
    const club = openClub();
    const guardian = club.person("Ela Çetin", { phone: PHONE });
    const other = club.person("Can Ak", { phone: OTHER });
    findsBy(names(club, "party.contact"), "Ela Çetin");
    const family = club.add("party.account", {
      name: "Çetin ailesi",
      kind: "family",
      contact: guardian.id,
      members: [club.person("Yusuf Çetin").id],
    });
    for (const account of [family.id, club.accountOf(other.id)])
      club.owe(account, 50_000, "2026-12-01", "2026-12-10");
    findsBy(
      names(club, "party.account", "name", { overdue: true }),
      "Çetin ailesi"
    );
  });

  it("in the enrolments, the leads, those waiting and the staff", () => {
    const club = openClub();
    const service = serviceOf(club);
    for (const [name, phone] of [
      ["Ela Çetin", PHONE],
      ["Can Ak", OTHER],
    ] as const) {
      const contact = club.person(name, { phone });
      club.call("enrollment.wizard.submit", {
        person: { id: contact.id },
        service: service.id,
        startsOn: TODAY,
      });
      club.add("leads.queue", {
        contact: contact.id,
        service: service.id,
        requested_on: TODAY,
      });
      club.add("leads.opportunity", {
        name: `${name} aday`,
        phone,
      });
      club.add("staff.employee", {
        name: `${name} hoca`,
        title: "Öğretmen",
        phone,
      });
    }
    findsBy(names(club, "enrollment.enrollment", "contact_name"), "Ela Çetin");
    findsBy(names(club, "leads.queue", "contact_name"), "Ela Çetin");
    findsBy(names(club, "leads.opportunity"), "Ela Çetin aday");
    findsBy(names(club, "staff.employee"), "Ela Çetin hoca");
  });

  it("in the flats, by who owns one or lives in it today", () => {
    const club = openClub({
      spec: { roles: ["owner", "tenant"], unitKinds: ["apartment", "block"] },
    });
    const block = club.add("units.unit", { name: "A Blok", kind: "block" });
    const flat = (name: string): Row =>
      club.add("units.unit", { name, kind: "apartment", parent: block.id });
    const hold = (unit: string, role: string, contact: string, on: string) =>
      club.call("units.owner.change", { unit, role, contact, on });
    const [one, two] = [flat("1"), flat("2")];
    const ela = club.person("Ela Çetin", { phone: PHONE });
    const can = club.person("Can Ak", { phone: OTHER });
    hold(one.id, "owner", ela.id, "2026-01-01");
    hold(two.id, "owner", can.id, "2026-01-01");
    findsBy(names(club, "units.unit", "path"), "A Blok / 1");
    expect(names(club, "units.unit", "path")("can ak")).toEqual(["A Blok / 2"]);
    // A tenant is found too; who sold is not there any more.
    const tenant = club.person("Nil Su", { phone: "0535 111 77 66" });
    hold(two.id, "tenant", tenant.id, "2026-06-01");
    expect(names(club, "units.unit", "path")("7766")).toEqual(["A Blok / 2"]);
    hold(one.id, "owner", can.id, TODAY);
    expect(names(club, "units.unit", "path")("1234")).toEqual([]);
    expect(names(club, "units.unit", "path")("A Blok 1")).toEqual([
      "A Blok / 1",
    ]);
  });
});

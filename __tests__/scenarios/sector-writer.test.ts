import {
  createSectorWriter,
  samplePeople,
} from "@handijitcom/engine-membership-courses-and-dues/sqlite";
import { expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";

it("invents people of whom no two share a name or a telephone", () => {
  const people = samplePeople(400);
  expect(new Set(people.map(([name]) => name)).size).toBe(400);
  expect(new Set(people.map(([, phone]) => phone)).size).toBe(400);
  expect(people[95]).toEqual(["Yusuf Şahin", "0538 201 15 41"]);
});

it("writes a member, what they join and what they pay", () => {
  const club = openClub();
  const write = createSectorWriter(club.call, { today: TODAY, role: "member" });
  expect(write.kind()).toBeNull();
  const child = write.person("Ada Kaya", null, "member");
  const mother = write.person("Ece Kaya", "0538 200 10 41", "guardian");
  write.bond(child, mother);
  expect(club.get("party.contact", mother.id)).toMatchObject({
    role_member: false,
    role_guardian: true,
  });
  const service = write.service("Aylık aidat", 900);
  const enrollment = write.enroll(child, {
    service: service.id,
    startsOn: write.day(-30),
  });
  expect(club.get("enrollment.enrollment", enrollment)["contact"]).toBe(
    child.id
  );
  const account = write.accountOf(mother);
  write.owes(account, 500, -40);
  write.collect(account, 200);
  expect(club.get("party.account", account)["balance"]).toBe(30_000);
  const till = write.add("treasury.account", { name: "Banka", kind: "bank" });
  write.spend("Kira", till, 1_000, -2, "Aralık kirası");
  expect(club.page("treasury.expense").total).toBe(1);
  const family = write.add("party.account", {
    name: "Kaya Ailesi",
    contact: mother.id,
    members: [child.id],
  });
  expect(write.accountOf(child)).toBe(family.id);
  // A list of kinds names its rows by a label.
  const kind = write.add("attachments.kind", { label: "Okul yazısı" });
  expect(write.named("attachments.kind", "Okul yazısı").id).toBe(kind.id);
  expect(() => write.named("catalog.service", "Yok")).toThrow('no "Yok"');
});

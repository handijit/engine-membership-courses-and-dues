// The tabs of the people count the business's own people, and nobody who takes part is left out.
import {
  ownRoles,
  peopleOf,
} from "@handijitcom/engine-membership-courses-and-dues";
import type {
  PeopleList,
  PersonRole,
} from "@handijitcom/engine-membership-courses-and-dues";
import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

const SCHOOL: readonly PersonRole[] = ["student", "guardian"];
const PARENT = { role_student: false, role_guardian: true };

const names = (
  club: Club,
  tab: PeopleList,
  roles: readonly PersonRole[] = SCHOOL
): readonly unknown[] =>
  club
    .page("party.contact", { filters: peopleOf(roles, tab) })
    .rows.map(({ name }) => name);
const rolesOf = (club: Club, id: string): readonly string[] =>
  Object.entries(club.get("party.contact", id))
    .filter(([field, value]) => field.startsWith("role_") && value === true)
    .map(([field]) => field.slice("role_".length));
const school = (): Club => openClub({ spec: { roles: SCHOOL } });
const teacher = (club: Club, name: string): string => {
  const { id } = club.add("staff.employee", { name, title: "Eğitmen" });
  return (
    club
      .engine()
      .data.db.prepare(
        "SELECT contact_id AS id FROM employee_staff WHERE id = ?"
      )
      .get(id) as { id: string }
  ).id;
};
const service = (club: Club): Row =>
  club.add("catalog.service", {
    name: "A1",
    kind: "term_course",
    price: 800_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "once",
  });
const enroll = (
  club: Club,
  person: object,
  guardian: object | null = null
): string =>
  club.call<{ contact: string }>("enrollment.wizard.submit", {
    person,
    guardian,
    service: service(club).id,
    startsOn: TODAY,
    isSure: true,
  }).contact;

describe("the tabs of the people", () => {
  it("leave out who is only a guardian and who only works there", () => {
    const club = school();
    club.add("attachments.kind", { label: "Kimlik", required: true });
    const ada = enroll(club, { name: "Ada" }, { name: "Veli" });
    club.person("Ayrılan", { status: "passive" });
    club.person("Ayrılan veli", { ...PARENT, status: "passive" });
    club.person("Hem veli hem öğrenci", { ...PARENT, role_student: true });
    teacher(club, "Hoca");
    expect(names(club, "active")).toEqual(["Ada", "Hem veli hem öğrenci"]);
    expect(names(club, "debtors")).toEqual(["Ada"]);
    expect(names(club, "missing")).toEqual(["Ada", "Hem veli hem öğrenci"]);
    expect(names(club, "passive")).toEqual(["Ayrılan"]);
    expect(names(club, "all")).toEqual([
      "Ada",
      "Ayrılan",
      "Hem veli hem öğrenci",
    ]);
    expect(club.call<{ people: number }>("dashboard.tiles").people).toBe(2);
    // The guardian is found by the search and on the child's page, and the debt among the debts.
    expect(
      club
        .call<{ title: string }[]>("shell.search", { text: "Veli" })
        .map(({ title }) => title)
    ).toContain("Veli");
    const [bond] = club.call<{ contact: string; name: string }[]>(
      "party.bonds",
      { contact: ada }
    );
    expect(bond?.name).toBe("Veli");
    expect(rolesOf(club, bond?.contact as string)).toEqual(["guardian"]);
    expect(
      club
        .page("party.account", { filters: { debtor: true } })
        .rows.map((row) => [row["contact_name"], row["learners"]])
    ).toEqual([["Veli", "Ada"]]);
  });

  it("keep the owners and the tenants of a site", () => {
    const roles: readonly PersonRole[] = ["owner", "tenant"];
    const club = openClub({ spec: { roles } });
    club.person("Malik");
    club.person("Kiracı", { role_owner: false, role_tenant: true });
    expect(ownRoles(roles)).toEqual(roles);
    expect(names(club, "all", roles)).toEqual(["Kiracı", "Malik"]);
  });
});

describe("who takes part is one of the business's own", () => {
  it("whichever way the card was made", () => {
    const club = school();
    expect(rolesOf(club, club.person("Ada").id)).toEqual(["student"]);
    const bring = (rows: string[][], mapping: Record<string, number>) =>
      club
        .call<{ report: { rows: { id: string }[] } }>(
          "party.contact:import-commit",
          { fileName: "liste.xlsx", rows, mapping }
        )
        .report.rows.map(({ id }) => rolesOf(club, id));
    expect(bring([["Ece"]], { name: 0 })).toEqual([["student"]]);
    // A list of children and parents in one file: a parent is a parent only.
    expect(
      bring(
        [
          ["Efe", "", ""],
          ["Can", "Evet", ""],
          ["Elif", "", "Evet"],
          ["Oya", "Evet", "Evet"],
        ],
        { name: 0, role_student: 1, role_guardian: 2 }
      )
    ).toEqual([
      ["student"],
      ["student"],
      ["guardian"],
      ["student", "guardian"],
    ]);
    const lead = club.add("leads.opportunity", {
      name: "Aday",
      phone: "0532 111 22 33",
    });
    const { contact } = club.call<{ contact: string }>("leads.convert", {
      lead: lead.id,
    });
    expect(rolesOf(club, contact)).toEqual(["student"]);
    expect(names(club, "all")).not.toContain("Aday");
    enroll(club, { id: contact });
    expect(names(club, "active")).toContain("Aday");
  });

  it("when a guardian or one of the staff enrols or joins a group", () => {
    const club = school();
    const parent = club.person("Veli", PARENT).id;
    const works = teacher(club, "Hoca");
    enroll(club, { id: parent });
    club.call("program.member.move", {
      contact: works,
      to: club.add("program.group", { name: "Akşam" }).id,
      on: TODAY,
    });
    expect(rolesOf(club, parent)).toEqual(["student", "guardian"]);
    expect(names(club, "active")).toEqual(["Hoca", "Veli"]);
    club.undo();
    expect(names(club, "active")).toEqual(["Veli"]);
  });
});

it("a person with entries in the account stays, in the program's own words", () => {
  const club = school();
  const ada = club.person("Ada");
  club.owe(club.accountOf(ada.id), 10_000, TODAY);
  const why = club.why("party.contact:remove", {
    id: ada.id,
    version: ada.version,
  });
  expect(why).toContain("“Ayrıldı” yapın");
  expect(why.toLocaleLowerCase("tr")).not.toContain("cari");
});

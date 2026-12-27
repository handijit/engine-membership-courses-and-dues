import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Row } from "../support/club";

const SETUP = {
  roles: ["member", "guardian"],
  presets: {
    lateRules: [{ code: "kmk", name: "Aylık %5", ratePct2: 500 }],
    revenueItems: [
      { code: "dues", name: "Aidat", lateRule: "kmk" },
      { code: "kit", name: "Malzeme" },
    ],
  },
  setup: {
    label: "Ne açıyorsunuz?",
    kinds: [
      {
        value: "club",
        label: "Spor kulübü",
        terms: {
          group: "Takım",
          "group.plural": "Takımlar",
          "group.acc": "takımı",
          "group.gen": "takımın",
          "group.dat": "takıma",
          "group.abl": "takımdan",
        },
        presets: {
          lists: {
            document_kind: [
              {
                code: "licence",
                label: "Lisans",
                required: true,
                warnDays: 60,
              },
            ],
          },
          skills: ["Basketbol", "Voleybol"],
          discounts: [
            {
              code: "sibling",
              name: "Kardeş",
              ratePct2: 1000,
              when: "sibling" as const,
            },
            {
              code: "early",
              name: "Erken",
              ratePct2: 500,
              when: "early" as const,
              until: "2027-08-31",
            },
            {
              code: "grant",
              name: "Burs",
              ratePct2: 5000,
              when: "manual" as const,
            },
          ],
        },
        start: "groups" as const,
      },
    ],
  },
};

describe("the kind of business, chosen at the first start", () => {
  const { setup } = SETUP;
  const kinds = [
    setup.kinds[0],
    { value: "gym", label: "Spor salonu" },
  ] as never;
  const open = () =>
    openClub({
      spec: {
        ...SETUP,
        roles: ["member", "guardian"],
        setup: { label: setup.label, kinds },
      },
    });

  it("puts in that kind's lists and words, once and for good", () => {
    const club = open();
    expect(club.page("catalog.revenue-item").total).toBe(0);
    expect(club.call("core.terms.get")).toMatchObject({ group: "Grup" });
    expect(club.refusal("core.setup.apply", { kind: "yok" })).toBe("INVALID");
    expect(club.call("core.setup.apply", { kind: "club" })).toEqual({
      kind: "club",
      start: "groups",
    });
    expect(club.call("core.terms.get")).toMatchObject({ group: "Takım" });
    const names = (record: string): unknown[] =>
      club.page(record).rows.map((row) => row["name"] ?? row["label"]);
    expect(names("staff.skill")).toEqual(["Basketbol", "Voleybol"]);
    expect(names("attachments.kind")).toEqual(["Lisans"]);
    expect(names("catalog.revenue-item")).toEqual(["Aidat", "Malzeme"]);
    const [dues] = club.page("catalog.revenue-item").rows;
    expect(dues?.["late_rule"]).toBe(
      club.page("catalog.late-rule").rows[0]?.id
    );
    // A discount waits for its rate to be looked at.
    expect(
      club
        .page("catalog.discount")
        .rows.map(({ name, active, when }) => [name, active, when])
    ).toEqual(
      expect.arrayContaining([
        ["Kardeş", false, "sibling"],
        ["Erken", false, "early"],
        ["Burs", false, "manual"],
      ])
    );
    expect(club.refusal("core.setup.apply", { kind: "gym" })).toBe(
      "WRONG_STATUS"
    );
    expect(
      club.refusal("core.settings.save", {
        key: "setup.kind",
        value: "gym",
        version: 1,
      })
    ).toBe("INVALID");
    club.restart();
    expect(club.call("core.terms.get")).toMatchObject({ group: "Takım" });
    expect(club.page("staff.skill").total).toBe(2);
    expect(
      club
        .call<{ reports: { title: string }[] }[]>("dashboard.report.list")
        .flatMap(({ reports }) => reports.map(({ title }) => title))
    ).toContain("Takım doluluğu");
  });

  it("puts in what a later version of the program brings, and nothing twice", () => {
    const club = openClub({
      spec: {
        presets: {
          lists: {
            document_kind: [
              { code: "visa", label: "Vize" },
              { code: "VISA", label: "Vize (yeni)" },
            ],
          },
          revenueItems: [{ code: "dues", name: "Aidat", lateRule: "yok" }],
          skills: ["Yüzme"],
        },
      },
    });
    expect(club.page("attachments.kind").total).toBe(1);
    expect(club.page("catalog.revenue-item").rows[0]?.["late_rule"]).toBeNull();
    // As if the version before had not known the branch.
    const { settings } = club.engine();
    const { value, version } = settings.entry("setup.presets");
    settings.save(
      "setup.presets",
      (value as string[]).filter((key) => key !== "skill:Yüzme"),
      version as number
    );
    const [swim] = club.page("staff.skill").rows;
    club.call("staff.skill:remove", { id: swim?.id, version: swim?.version });
    club.restart();
    expect(club.page("staff.skill").total).toBe(1);
    expect(club.page("catalog.revenue-item").total).toBe(1);
  });

  it("does not ask a restored file again", () => {
    const club = open();
    expect(club.call("shell.firstRun")).toMatchObject({ due: true });
    club.person("Ada");
    expect(club.call("shell.firstRun")).toMatchObject({ due: false });
  });
});

describe("Bugün, the search and the reports", () => {
  it("counts the people, the groups, the money and the things to do", () => {
    const club = openClub({
      sector: {
        operations: ({ hooks }) => {
          hooks.waiting.push(() => [
            { id: "1", text: "Teklif bekliyor", detail: "Ada", contact: null },
          ]);
          return {};
        },
      },
    });
    const ada = club.person("Ada Kaya", { phone: "05321112233" });
    // A guardian and a teacher are not counted among the students.
    club.person("Fatma Kaya", { role_student: false, role_guardian: true });
    club.add("staff.employee", { name: "Ali Er", title: "Eğitmen" });
    club.add("program.group", { name: "Ada takımı" });
    club.add("units.unit", { name: "Ada salonu", kind: "hall" });
    club.owe(club.accountOf(ada.id), 30_000, "2026-12-01", "2026-12-10");
    club.call("messaging.task.add", {
      title: "Ada'yı ara",
      dueDate: TODAY,
      contact: ada.id,
    });
    club.call("messaging.task.add", { title: "Yarın", dueDate: "2026-12-30" });
    expect(club.call("dashboard.tiles")).toMatchObject({
      day: TODAY,
      people: 1,
      groups: 1,
      tasks: 1,
      receivables: { amount: 30_000, overdue: { count: 1 } },
      waiting: [{ text: "Teklif bekliyor" }],
    });
    expect(
      club.call<{ kind: string; title: string; subtitle: string }[]>(
        "shell.search",
        { text: "ada" }
      )
    ).toEqual([
      expect.objectContaining({
        kind: "contact",
        title: "Ada Kaya",
        subtitle: "Öğrenci · 0532 111 22 33",
      }),
      expect.objectContaining({
        kind: "unit",
        title: "Ada salonu",
        subtitle: "",
      }),
      expect.objectContaining({
        kind: "group",
        title: "Ada takımı",
        subtitle: "0 kişi",
      }),
    ]);
    club.person("Bora", { role_student: false });
    expect(club.call("shell.search", { text: "bora" })).toMatchObject([
      { subtitle: "" },
    ]);
    const page = (report: string, filters = {}) =>
      club.call<{ rows: Row[] }>("dashboard.report.page", {
        id: report,
        request: { filters },
      }).rows;
    expect(page("group-fill")).toMatchObject([
      { values: { name: "Ada takımı", members: 0 } },
    ]);
    expect(page("debtors")).toHaveLength(1);
  });
});

describe("the invitations and the things to do", () => {
  it("asks each person once and keeps the answer", () => {
    const club = openClub();
    const [ada, ece] = [club.person("Ada"), club.person("Ece")];
    const subject = { type: "membership.meeting", id: "t1" };
    const invite = (contacts: string[]) =>
      club.call<Row[]>("messaging.invite", { subject, contacts });
    invite([ada.id]);
    const [first] = invite([ada.id, ece.id, ece.id]);
    const answer = (row: Row, value: string | null) =>
      club.call("messaging.answer", {
        id: row.id,
        version: row.version,
        answer: value,
      });
    answer(first as Row, "no");
    const [now, other] = club.call<Row[]>("messaging.invitations", { subject });
    expect(now).toMatchObject({
      name: "Ada",
      answer: "no",
      answeredAt: expect.any(String) as string,
    });
    expect(other).toMatchObject({ name: "Ece", answer: null });
    answer(now as Row, null);
    expect(
      club.call<Row[]>("messaging.invitations", { subject })[0]
    ).toMatchObject({ answer: null, answeredAt: null });
    expect(club.refusal("messaging.invite", { subject, contacts: [] })).toBe(
      "INVALID"
    );
  });

  it("keeps the tasks of a person", () => {
    const club = openClub();
    const ada = club.person("Ada");
    club.call("messaging.task.add", { title: "Belge iste", contact: ada.id });
    club.call("messaging.task.add", {
      title: "Telefon et",
      contact: ada.id,
      dueDate: TODAY,
    });
    club.call("messaging.task.add", { title: "Genel iş" });
    const list = (query = {}) =>
      club.call<{ items: Row[]; total: number }>("messaging.task.list", query);
    const { items: rows } = list({ contact: ada.id });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ person: ada["name"] });
    club.call("messaging.task.complete", {
      id: rows[0]?.id,
      version: rows[0]?.version,
      note: "Oldu",
    });
    club.call("messaging.task.cancel", {
      id: rows[1]?.id,
      version: rows[1]?.version,
    });
    expect(list()).toMatchObject({ total: 1, items: [{ person: null }] });
    expect(list({ status: "all" }).total).toBe(3);
    expect(list({ status: "all", dueBefore: "2027-01-01" }).total).toBe(1);
  });

  it("has nothing to take back in a new file", () => {
    expect(openClub().call("core.undo.peek")).toBeNull();
  });
});

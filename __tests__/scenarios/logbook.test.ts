import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Sheet = {
  readonly people: readonly {
    readonly name: string;
    readonly isAbsent: boolean;
    readonly entries: Readonly<Record<string, string>>;
    readonly summaryAt: string | null;
  }[];
};
type Summary = {
  readonly contact: string;
  readonly text: string;
  readonly recipient: { readonly name: string };
};

const classWith = (
  club: Club,
  names: readonly string[]
): { readonly group: Row; readonly children: readonly Row[] } => {
  const group = club.add("program.group", { name: "Papatyalar" });
  const children = names.map((name) => {
    const child = club.person(name, { role_child: true });
    club.call("program.member.move", {
      contact: child.id,
      to: group.id,
      on: "2026-12-01",
      isSure: true,
    });
    return child;
  });
  return { group, children };
};

describe("the day log", () => {
  it("is written for the class, put right by writing again, and told to the guardians", () => {
    const club = openClub();
    const { group, children } = classWith(club, ["Ada Şahin", "Can Ak"]);
    const [ada, can] = children as [Row, Row];
    const mother = club.person("Fatma Şahin", {
      role_guardian: true,
      phone: "0542 318 90 12",
    });
    club.call("party.link", {
      contact: ada.id,
      related: mother.id,
      kind: "guardian",
    });
    const write = (entries: readonly Record<string, string>[]): Sheet =>
      club.call("logbook.enterForGroup", {
        group: group.id,
        day: TODAY,
        entries,
      });
    write([
      { contact: ada.id, kind: "sleep", text: "1 saat" },
      { contact: ada.id, kind: "meal", text: "yarısını yedi" },
      { contact: can.id, kind: "meal", text: "yemedi" },
    ]);
    club.call("handover.absent", { contact: can.id });
    const after = write([
      { contact: ada.id, kind: "meal", text: "hepsini yedi" },
      { contact: ada.id, kind: "sleep", text: "1 saat" },
      { contact: can.id, kind: "meal", text: "" },
      { contact: can.id, kind: "diaper", text: "" },
    ]);
    expect(after.people).toEqual([
      {
        contact: ada.id,
        name: "Ada Şahin",
        isAbsent: false,
        entries: { meal: "hepsini yedi", sleep: "1 saat" },
        summaryAt: null,
      },
      {
        contact: can.id,
        name: "Can Ak",
        isAbsent: true,
        entries: {},
        summaryAt: null,
      },
    ]);
    const about = { group: group.id, day: TODAY };
    const summaries = club.call<readonly Summary[]>("logbook.summary", about);
    expect(summaries).toMatchObject([
      {
        contact: ada.id,
        text: "Öğün: hepsini yedi · Uyku: 1 saat",
        recipient: { name: "Fatma Şahin" },
      },
    ]);
    for (let round = 0; round < 2; round += 1)
      club.call("logbook.told", { day: TODAY, contacts: [ada.id] });
    const told = (): string | null | undefined =>
      club.call<Sheet>("logbook.sheet", about).people[0]?.summaryAt;
    expect(told()).not.toBeNull();
    // Something new since: the guardian has not been told of it.
    write([{ contact: ada.id, kind: "activity", text: "resim yaptı" }]);
    expect(told()).toBeNull();
    expect(club.call("logbook.groups", { day: TODAY })).toEqual([
      { id: group.id, name: "Papatyalar", people: 2, written: 1 },
    ]);
    const { html } = club.engine().outputs.render({
      output: "day-summary",
      record: ada.id,
      params: { day: TODAY },
    }) as { html: string };
    expect(html).toContain("resim yaptı");
    club.call("logbook.enterForGroup", {
      group: group.id,
      day: "2026-12-21",
      entries: [{ contact: ada.id, kind: "meal", text: "yemedi" }],
    });
    expect(club.call("logbook.history", { contact: ada.id })).toMatchObject({
      total: 2,
      rows: [{ day: TODAY }, { day: "2026-12-21", text: "Öğün: yemedi" }],
    });
  });

  it("refuses a day to come, a stranger, an unknown column and what a sector forbids", () => {
    const club = openClub();
    const { group, children } = classWith(club, ["Ada Şahin"]);
    const ada = children[0] as Row;
    const stranger = club.person("Oya Er");
    const why = (
      entry: Record<string, string> = {},
      about: Record<string, string> = {}
    ): string =>
      club.why("logbook.enterForGroup", {
        group: group.id,
        day: TODAY,
        ...about,
        entries: [{ contact: ada.id, kind: "meal", text: "yedi", ...entry }],
      });
    expect(why({}, { day: "2026-12-23" })).toContain("Günü gelmeden");
    expect(why({}, { group: "yok" })).toContain("Grup bulunamadı");
    expect(why({ contact: stranger.id })).toContain(
      "bu grubun listesinde değil"
    );
    expect(why({ kind: "yok" })).toContain("bu grubun listesinde değil");
    club
      .engine()
      .hooks.logRules.push(({ text }) =>
        text === "2 ölçek" ? "ilaç talimatı yok." : null
      );
    expect(why({ text: "2 ölçek" })).toContain("Ada Şahin: ilaç talimatı yok.");
    expect(why()).toBe("");
  });
});

describe("a column the sector's own record fills", () => {
  it("is read in the grid, the summary, the paper and the history, and never typed", () => {
    const club = openClub({
      spec: {
        logKinds: [
          { value: "meal", label: "Öğün" },
          { value: "dose", label: "İlaç", isReadOnly: true },
        ],
      },
    });
    const { group, children } = classWith(club, ["Ada Şahin", "Can Ak"]);
    const [ada, can] = children as [Row, Row];
    const lines = [
      { day: TODAY, at: "2026-12-22T09:00:00.000Z", text: "09:00 Şurup" },
      { day: "2026-12-21", at: "2026-12-21T09:00:00.000Z", text: "Damla" },
    ].map((line) => ({ ...line, contact: ada.id, kind: "dose" }));
    let isLate = false;
    club
      .engine()
      .hooks.logSources.push((asked) =>
        lines
          .filter((line) =>
            "day" in asked
              ? line.day === asked.day
              : line.contact === asked.contact
          )
          .map((line) => (isLate ? { ...line, at: "2027-01-01" } : line))
      );
    const about = { group: group.id, day: TODAY };
    const first = () => club.call<Sheet>("logbook.sheet", about).people[0];
    expect(first()).toMatchObject({
      entries: { dose: "09:00 Şurup" },
      summaryAt: null,
    });
    expect(
      club.why("logbook.enterForGroup", {
        ...about,
        entries: [{ contact: can.id, kind: "dose", text: "Şurup" }],
      })
    ).toContain("sayfayı yenileyin");
    club.call("logbook.enterForGroup", {
      ...about,
      entries: [{ contact: ada.id, kind: "meal", text: "yedi" }],
    });
    expect(
      club
        .call<readonly Summary[]>("logbook.summary", about)
        .map(({ text }) => text)
    ).toEqual(["Öğün: yedi · İlaç: 09:00 Şurup"]);
    const { html } = club.call<{ html: string }>("outputs.render", {
      output: "day-summary",
      record: ada.id,
      params: { day: TODAY },
    });
    expect(html).toContain("09:00 Şurup");
    expect(html).not.toContain("Damla");
    club.call("logbook.told", { day: TODAY, contacts: [ada.id] });
    expect(first()?.summaryAt).not.toBeNull();
    // A dose given after the guardian was told: they are not told of everything any more.
    isLate = true;
    expect(first()?.summaryAt).toBeNull();
    expect(club.call("logbook.history", { contact: ada.id })).toMatchObject({
      total: 2,
      rows: [{ day: TODAY }, { day: "2026-12-21", text: "İlaç: Damla" }],
    });
  });
});

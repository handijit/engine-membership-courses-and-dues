import { expect, it } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import { openClub, TODAY } from "../support/club";

it.each(["course", "site"])("the sample of a %s loads whole", (kind) => {
  const club = openClub({ program: PROGRAM, sector: { sample: SAMPLE } });
  club.call("core.setup.apply", { kind });
  club.call("sample.load");
  expect(club.page("party.contact").total).toBeGreaterThan(2);
});

it("the handover report of a building leaves nothing out", () => {
  const club = openClub({ program: PROGRAM, sector: { sample: SAMPLE } });
  club.call("core.setup.apply", { kind: "site" });
  club.call("sample.load");
  const rowsOf = (
    id: string,
    filters: Record<string, unknown> = {}
  ): Record<string, unknown>[] =>
    club
      .call<{ rows: { values: Record<string, unknown> }[] }>(
        "dashboard.report.page",
        { id, request: { filters } }
      )
      .rows.map(({ values }) => values);
  const handed = rowsOf("building-handover");
  const part = (name: string): Record<string, unknown>[] =>
    handed.filter((row) => row["part_name"] === name);
  expect([...new Set(handed.map((row) => row["part_name"]))]).toEqual([
    "Kasa ve banka",
    "Fonlar",
    "Borçlular",
    "Hukuki takip",
    "Açık arızalar",
    "Bakım planları",
    "Takipteki kararlar",
    "Süren sözleşmeler",
  ]);
  const sum = (rows: readonly Record<string, unknown>[], key: string): number =>
    rows.reduce((total, row) => total + (row[key] as number), 0);
  expect(sum(part("Borçlular"), "amount")).toBe(
    sum(rowsOf("debtors", { as_of: TODAY }), "balance")
  );
  expect(part("Borçlular").map(({ detail }) => detail)).toContain(
    "0535 700 10 03"
  );
  expect(sum(part("Fonlar"), "amount")).toBe(sum(rowsOf("funds"), "left_over"));
  expect(sum(part("Hukuki takip"), "amount")).toBe(
    sum(club.page("billing.legal").rows, "remaining")
  );
  expect(part("Bakım planları")).toHaveLength(club.page("facility.plan").total);
  expect(part("Süren sözleşmeler")).toMatchObject([
    { name: "Yükseliş Asansör", detail: "Asansör bakımı" },
  ]);
});

// "Geri al" beside a done message keeps its word: it is offered for the file's last change alone,
// and only when that can be taken back. That what is offered works is asked at every scenario's
// end (`openClub`).
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import { expect, it } from "vitest";
import { z } from "zod";

import { openClub, TODAY } from "../support/club";
import type { Club } from "../support/club";

const offered = (club: Club): unknown =>
  club.call<{ label: string } | null>("core.undo.peek")?.label;

it("takes back the last changes, one after the other", () => {
  const club = openClub();
  const units = ["1", "2"].map((name) =>
    club.add("units.unit", { name, kind: "apartment" })
  );
  expect(offered(club)).toBe("2 kaydedildi");
  club.undo();
  expect(offered(club)).toBe("1 kaydedildi");
  club.undo();
  for (const { id } of units)
    expect(club.why("units.unit:get", id)).toContain("bulunamadı");
  expect(offered(club)).toBeUndefined();
});

it("does not offer an earlier change after one that has no undo", () => {
  const club = openClub();
  const unit = club.add("units.unit", { name: "1", kind: "apartment" });
  const rename = (name: string): void => {
    club.change("units.unit", club.get("units.unit", unit.id), { name });
  };
  rename("2");
  expect(offered(club)).toBe("2 kaydedildi");
  const account = club.accountOf(club.person("Ece Ak").id);
  club.call("party.openingDebt", { account, amount: 10_000, on: TODAY });
  expect(offered(club)).toBeUndefined();
  // Nor when a later one is taken back: what came between them still stands.
  rename("3");
  club.undo();
  expect(offered(club)).toBeUndefined();
});

it("does not offer what wrote a ledger row", () => {
  const club: Club = openClub({
    sector: {
      operations: ({ operations }) =>
        operationTable(operations, "party", {
          "sector.owe": operation({
            input: z.object({ account: z.string() }),
            undo: "Borç",
            run: ({ account }) => {
              club.owe(account, 10_000, TODAY);
            },
          }),
        }),
    },
  });
  const account = club.accountOf(club.person("Ece Ak").id);
  club.call("sector.owe", { account });
  expect(offered(club)).toBeUndefined();
});

// The lists edit in place what is typed by hand (TASARIM section 6): a cell sends its record whole,
// as the form does, so each record must take back what it answered.
import { expect, it } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import { openClub } from "../support/club";
import type { Club, Row } from "../support/club";

/** The cells the lists open, by the record's channels. */
const OPEN: Readonly<Record<string, readonly string[]>> = {
  "party.contact": ["phone"],
  "staff.employee": ["title", "phone", "active"],
  "staff.skill": ["active"],
  "catalog.service": ["kind", "billing_period", "price", "active"],
  "catalog.discount": ["rate_pct2", "when", "joins", "active"],
  "catalog.revenue-item": ["late_rule", "active"],
  "catalog.late-rule": ["rate_pct2", "grace_days", "active"],
  "units.unit": ["kind", "capacity", "land_share", "people_count"],
  "program.period": ["starts_on", "ends_on"],
  "program.level": ["track", "order_no"],
  "program.group": ["level", "instructor", "status"],
  "leads.opportunity": ["phone", "service"],
  "leads.queue": ["service", "requested_on"],
  "commission.rule": ["method", "amount", "rate", "employee", "active"],
  "gate.visitor": ["plate", "relation"],
  "routes.route": ["vehicle", "driver"],
  "assessment.template": ["pass_pct2"],
  "exams.exam": ["exam_type", "publisher", "held_on"],
  "match.match": ["date", "time", "venue", "result", "status"],
  "facility.request": ["unit", "fault_kind"],
  "facility.kind": ["active"],
  "facility.plan": ["unit", "months"],
  "contracts.contract": ["ends_on", "amount"],
  "billing.legal": ["reference", "stage"],
  "treasury.account": ["kind", "is_active"],
  "treasury.category": ["kind"],
  "attachments.kind": ["required", "warn_days", "active"],
};
/** What a list closes by itself, and the parts a kind of business has not. */
const isClosed = (channel: string, row: Row): boolean =>
  channel === "facility.request" &&
  ["closed", "cancelled"].includes(String(row["status"]));
const rowsOf = (club: Club, channel: string): readonly Row[] => {
  try {
    return club.page(channel).rows;
  } catch (cause) {
    if ((cause as Error).message.includes("kapalı")) return [];
    throw cause;
  }
};
/** What the business writes beside the sample, for the records the sample has none of. */
const write = (club: Club): void => {
  const [flat] = rowsOf(club, "units.unit");
  if (flat === undefined) return;
  const debtor = club.accountOf(club.person("Borçlu Kişi").id);
  const debt = club.owe(debtor, 50_000, "2026-10-01", "2026-10-05");
  club.call("billing.legal.open", { account: debtor, movements: [debt] });
  club.add("gate.visitor", { name: "Kargo", unit: flat["id"] });
};

const seen = new Set<string>();

it.each(["course", "site"])(
  "every open cell of a %s is saved the way its form is",
  (kind) => {
    const club = openClub({ program: PROGRAM, sector: { sample: SAMPLE } });
    club.call("core.setup.apply", { kind });
    club.call("sample.load");
    write(club);
    const refused: string[] = [];
    for (const [channel, cells] of Object.entries(OPEN)) {
      const definition = PROGRAM.records.find(
        (each) => each.channel === channel
      );
      if (definition === undefined) continue;
      const row = rowsOf(club, channel).find(
        (each) => !isClosed(channel, each)
      );
      if (row === undefined) continue;
      seen.add(channel);
      for (const cell of cells)
        if (!(cell in row)) refused.push(`${channel}: the list has no ${cell}`);
      const now = club.get(channel, row["id"] as string);
      const written = Object.entries(definition.fields).flatMap(
        ([field, { readOnly }]) =>
          readOnly === true ? [] : [[field, now[field] ?? null] as const]
      );
      const why = (() => {
        try {
          club.call(`${channel}:save`, {
            id: now["id"],
            version: now["version"],
            ...Object.fromEntries(written),
          });
          return null;
        } catch (cause) {
          return (cause as Error).message;
        }
      })();
      if (why !== null) refused.push(`${channel}: ${why}`);
    }
    expect(refused).toEqual([]);
  }
);

it("the samples have a row of every such record", () => {
  expect(Object.keys(OPEN).filter((channel) => !seen.has(channel))).toEqual([]);
});

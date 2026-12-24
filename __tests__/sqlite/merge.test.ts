import type { Contact } from "@handijitcom/domain-party";
import {
  auditPartyMerge,
  findPartyReferences,
} from "@handijitcom/domain-party/testing";
import type { MembershipWorld } from "@handijitcom/engine-membership-courses-and-dues/sqlite";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { describe, expect, it, onTestFinished } from "vitest";

import {
  createCardMove,
  moveReferences,
  referencesTo,
} from "../../lib/sqlite/merge";
import { readState, stateDifferences } from "../../lib/testing/merge-back";

type Card = Contact & { readonly account: string };

/** Columns that never name a card, each with the reason. */
const SOURCE = "the record the money or the paper came from, never a card";
const EXEMPT: Readonly<Record<string, string>> = {
  "access_scope_assignment.value_id": "no program has users or their scopes",
  "billingschedule_accrual.source_id": SOURCE,
  "billingschedule_charge.base_id": SOURCE,
  "billingschedule_due_override.source_id": SOURCE,
  "billingschedule_plan.source_id": SOURCE,
  "billingschedule_schedule.source_id": SOURCE,
  "budget_actual.source_id": SOURCE,
  "commercialdocument_document.origin_id": SOURCE,
  "commercialdocument_line.origin_id": SOURCE,
  "costallocation_result.target_id": "the flat a cost is shared to",
  "costallocation_run.source_id": SOURCE,
  "membership_enrollment.source_id": "the application the enrolment came from",
  "membership_invitation.subject_id": "the match or the meeting it is for",
  "print_job.source_id": SOURCE,
  "scheduling_allocation.owner_id": "the lesson that takes the slot",
  "stock_reservation.source_id": SOURCE,
  "treasury_account.owner_id": "a staff member's own till",
  "treasury_deposit.source_id": SOURCE,
  "treasury_expected_receipt.source_id": SOURCE,
  "treasury_movement.source_id": SOURCE,
  "workflow_transition.subject_id": "the file whose stage moved",
};

/** The open file's services. */
const open = (): MembershipWorld => {
  let engine: MembershipWorld | undefined;
  const world = createTestWorld({
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
  });
  onTestFinished(world.close);
  return engine as MembershipWorld;
};

describe("a merge of two cards", () => {
  // Every table of the chain: a package without its face in `party.ts`, or a new column that
  // names a card, fails here. A column that never names one is exempt, with the reason (ORTAK
  // section 17).
  it("moves every column that names a card", () => {
    const {
      data,
      services: { party },
    } = open();
    expect(auditPartyMerge({ data, party, exempt: EXEMPT }).problems).toEqual(
      []
    );
  });

  // The same rows, column by column: what the merge wrote is all in the journal, or it stays behind.
  it("is taken back whole, every column that names a card", () => {
    const {
      data,
      services: { party },
    } = open();
    const read = (<R>(sql: string) =>
      data.db.prepare(sql).all() as R[]) as Parameters<typeof readState>[0];
    const left: string[] = [];
    const contacts: typeof party.contacts = {
      ...party.contacts,
      merge: (input) => {
        const before = readState(read);
        party.contacts.merge(input);
        const { contact } = party.contacts.unmerge({ mergeId: input.mergeId });
        left.push(...stateDifferences(before, readState(read)));
        return party.contacts.merge({
          ...input,
          mergeVersion: contact.version,
        });
      },
    };
    const { checked, problems } = auditPartyMerge({
      data,
      party: { ...party, contacts },
      exempt: EXEMPT,
    });
    expect(checked.length).toBeGreaterThan(50);
    expect([...problems, ...new Set(left)]).toEqual([]);
  }, 180_000); // three merges for every column of every package

  it("leaves one card with one account", () => {
    const {
      data,
      services: { party },
    } = open();
    const [keep, gone] = ["Veli Can", "Veli C."].map((name) => {
      const card = party.contacts.save({ kind: "customer", name });
      return { ...card, account: party.accounts.ensure(card.id).id };
    }) as [Card, Card];
    party.contacts.merge({
      keepId: keep.id,
      mergeId: gone.id,
      mergeVersion: gone.version,
    });
    expect(party.contacts.get(keep.id)?.name).toBe("Veli Can");
    for (const id of [gone.id, gone.account])
      expect(findPartyReferences(data.db, id)).toEqual([]);
  }, 60_000); // grows with the engine: one merge for every column of every package

  it("calls the ledgers for an account, and every package for both", () => {
    const calls: string[] = [];
    const move = createCardMove(() => ({
      subjects: [
        {
          moveSubject: (type, from, to) => calls.push(`${type} ${from}>${to}`),
        },
      ],
      accounts: [
        { movePartyAccount: (from, to) => calls.push(`${from}>${to}`) },
      ],
    }));
    move("party.contact", "a", "b");
    move("party.account", "c", "d");
    expect(calls).toEqual(["party.contact a>b", "c>d", "party.account c>d"]);
  });

  it("moves the engine's own rows, each in the journal", () => {
    const {
      data,
      services: { party },
    } = open();
    const [from, to] = ["Veli C.", "Veli Can"].map(
      (name) => party.contacts.save({ kind: "customer", name }).id
    ) as [string, string];
    data.db.exec(
      "CREATE TABLE membership_visit (id TEXT PRIMARY KEY, contact_id TEXT, note TEXT)"
    );
    data.db
      .prepare("INSERT INTO membership_visit VALUES ('1', ?, '')")
      .run(from);
    const references = referencesTo(
      [
        {
          name: "membership_visit",
          columns: {
            contact_id: { type: "id", references: "party_contact" },
            note: { type: "text" },
          },
        } as never,
      ],
      "party_contact"
    );
    expect(references).toEqual([
      { table: "membership_visit", column: "contact_id" },
    ]);
    moveReferences(data, references, from, to);
    expect(findPartyReferences(data.db, to)).toContain(
      "membership_visit.contact_id"
    );
    expect(data.journal.verify().ok).toBe(true);
  });
});

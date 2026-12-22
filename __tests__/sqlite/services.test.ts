import { CASE_FILE_TYPE } from "@handijitcom/domain-case-file";
import { findPartyReferences } from "@handijitcom/domain-party/testing";
import { describe, expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";

describe("the packages' services, wired to each other", () => {
  it("moves an application by its flow, and with its person when two cards become one", () => {
    const club = openClub();
    const { data, services } = club.engine();
    const { caseFiles, workflow } = services;
    caseFiles.fileTypes.define("lead", {
      label: "Aday",
      closeReasonRequired: false,
      stages: [
        { key: "new", label: "Yeni" },
        { key: "trial", label: "Deneme dersi" },
        { key: "won", label: "Kaydoldu", state: "done" },
      ],
    });
    const [kept, gone] = [club.person("Veli Can"), club.person("Veli C.")];
    const file = caseFiles.files.save({
      type: "lead",
      title: "Yüzme",
      party: { type: "party.contact", id: gone.id, name: "Veli C." },
    });
    workflow.moveStage("program", {
      subjectType: CASE_FILE_TYPE,
      subjectId: file.id,
      stage: "trial",
    } as never);
    expect(caseFiles.files.get(file.id)).toMatchObject({ stage: "trial" });
    const [twin] = club.call<{ version: number }[]>("party.duplicates.find", {
      name: "Veli C.",
    });
    club.call("party.duplicates.merge", {
      keep: kept.id,
      merge: gone.id,
      version: twin?.version,
    });
    expect(caseFiles.files.get(file.id)?.party?.id).toBe(kept.id);
    expect(findPartyReferences(data.db, gone.id)).toEqual([]);
  });

  // S21: the invoice is the paper of a debt, not a second one.
  it("writes no debt for the invoice of a charge", () => {
    const club = openClub();
    const account = club.accountOf(
      club.person("Ada Kaya", { phone: "05321112233" }).id
    );
    club.owe(account, 120_000, TODAY);
    const { documents } = club.engine().services;
    documents.series.create({
      documentType: "sales_invoice",
      prefix: "AID",
      name: "Aidat faturaları",
      isDefault: true,
    });
    const draft = documents.createDraft({
      type: "sales_invoice",
      date: TODAY,
      accountId: account,
      pricesIncludeVat: true,
      lines: [
        {
          description: "Aidat",
          quantity: 10_000,
          unitPrice: 12_000_000,
          vatRate: 1_000,
        },
      ],
    } as never);
    expect(draft.party).toMatchObject({ name: "Ada Kaya" });
    documents.finalize(draft.id, draft.version);
    expect(club.call("party.account.state", { account })).toMatchObject({
      balance: 120_000,
    });
  });

  it("takes a collection off the account it is for", () => {
    const club = openClub();
    const account = club.accountOf(club.person("Ada").id);
    club.owe(account, 50_000, TODAY);
    const { treasury } = club.engine().services;
    treasury.recordMovement({
      kind: "collection",
      accountId: treasury.createAccount({ kind: "cash", name: "Kasa" }).id,
      amount: 20_000 as never,
      date: TODAY,
      partyAccountId: account as never,
    });
    expect(club.call("party.account.state", { account })).toMatchObject({
      balance: 30_000,
    });
  });
});

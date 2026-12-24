import { createStore } from "@handijitcom/data/sqlite";
import {
  defineMembershipProgram,
  MEMBERSHIP_CHANNELS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { membershipProgramOptions } from "@handijitcom/engine-membership-courses-and-dues/main";
import {
  column,
  defineSectorModule,
  defineSectorSchema,
  operation,
  operationTable,
} from "@handijitcom/engine-kit/sqlite";
import { createSectorWriter } from "@handijitcom/engine-membership-courses-and-dues/sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { openClub } from "../support/club";
import type { Club, Row } from "../support/club";

const SCHEMA = defineSectorSchema("deneme", {
  consent: {
    columns: {
      contact_id: column.ref("party_contact"),
      scope: column.required,
    },
  },
});
const SPEC = {
  channels: { "deneme.consent.add": "write", "deneme.consent.list": "read" },
  outputNames: { "deneme-consent": "Rıza yazısı" },
  hasConsentRecords: true,
} as const;

/** A program whose sector keeps the consents of its people in a table of its own. */
const openNursery = (): Club =>
  openClub({
    spec: SPEC,
    sector: {
      modules: [
        defineSectorModule("deneme", {
          tables: SCHEMA.tables,
          steps: [SCHEMA.sql],
          after: ["party"],
        }),
      ],
      sampleParts: [["paket_deneme_consent", "contact_id"]],
      operations: ({ data, operations }) => {
        const store = createStore(data, SCHEMA.table.consent);
        return operationTable(operations, "party", {
          "deneme.consent.add": operation({
            input: z.object({ contact: z.string() }),
            write: true,
            run: ({ contact }) =>
              store.insert({ contact_id: contact, scope: "photo" }),
          }),
          "deneme.consent.list": operation({
            input: z.object({}),
            run: () => store.list(),
          }),
        });
      },
      sample: (call, { today }) => {
        const { person } = createSectorWriter(call, { today, role: "child" });
        call("deneme.consent.add", {
          contact: person("Can Ak", null, "child").id,
        });
      },
    },
  });
const consents = (club: Club): readonly Row[] =>
  club.call<readonly Row[]>("deneme.consent.list", {});

describe("a sector's own table", () => {
  it("follows a card into the one it is merged with", () => {
    const club = openNursery();
    const ada = club.person("Ada Ak");
    const twin = club.person("Ada Ak");
    club.call("deneme.consent.add", { contact: twin.id });
    const version = club
      .call<{ id: string; version: number }[]>("party.duplicates.find", {
        name: "Ada Ak",
        exclude: ada.id,
      })
      .find(({ id }) => id === twin.id)?.version;
    club.call("party.duplicates.merge", {
      keep: ada.id,
      merge: twin.id,
      version,
    });
    expect(consents(club).map((row) => row["contact_id"])).toEqual([ada.id]);
    club.call("party.duplicates.unmerge", { merge: twin.id });
    expect(consents(club).map((row) => row["contact_id"])).toEqual([twin.id]);
  });

  it("goes with the sample that filled it", () => {
    const club = openNursery();
    club.call("sample.load", {});
    expect(consents(club)).toHaveLength(1);
    club.call("sample.clear", {});
    expect(consents(club)).toHaveLength(0);
  });
});

it("a sample record the business leans on keeps what it is whole with", () => {
  const club = openNursery();
  club.call("sample.load", {});
  const [can] = club.page("party.contact").rows as [Row];
  club.owe(club.accountOf(can.id as string), 40_000, "2026-12-22");
  club.call("sample.clear", {});
  expect(club.page("party.contact").rows.map(({ id }) => id)).toEqual([can.id]);
  expect(consents(club).map((row) => row["contact_id"])).toEqual([can.id]);
});

describe("a sector's program", () => {
  const define = (more: object = {}) =>
    defineMembershipProgram({
      id: "deneme",
      name: "Deneme",
      glyph: "program-frame",
      ...SPEC,
      ...more,
    });

  it("opens its operations to the page and guards its writes", () => {
    const { channels, outputs, writeChannels } =
      membershipProgramOptions(define());
    expect(channels).toEqual([
      ...MEMBERSHIP_CHANNELS.all,
      "deneme.consent.add",
      "deneme.consent.list",
    ]);
    expect(writeChannels).toContain("deneme.consent.add");
    expect(writeChannels).not.toContain("deneme.consent.list");
    expect(outputs(undefined as never).titleOf?.("deneme-consent")).toBe(
      "Rıza yazısı"
    );
  });

  it("has no plain consent on the card when it keeps them as records", () => {
    const fieldsOf = (more?: object) =>
      define(more).records.find(({ id }) => id === "contact")?.fields;
    expect(fieldsOf()).not.toHaveProperty("photo_consent");
    expect(fieldsOf({ hasConsentRecords: undefined })).toHaveProperty(
      "photo_consent"
    );
  });

  it("may not take a channel the engine has", () => {
    expect(() => define({ channels: { "core.undo": "write" } })).toThrow(
      'the engine already has "core.undo"'
    );
  });
});

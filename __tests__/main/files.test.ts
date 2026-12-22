import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { DataRequest } from "@handijitcom/data";
import { createBackupService, writeArchive } from "@handijitcom/data/node";
import {
  ATTACHMENTS_CHANNEL,
  defineMembershipProgram,
} from "@handijitcom/engine-membership-courses-and-dues";
import { membershipProgramOptions } from "@handijitcom/engine-membership-courses-and-dues/main";
import { expect, it, onTestFinished } from "vitest";

import { openClub } from "../support/club";

type Answer = { ok: boolean; value?: unknown[]; error?: { code: string } };

const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0,
  1, 0, 0, 0xff, 0xd9,
]);

/** A file of every kind the business keeps, as its programs write them. */
const writeFiles = async (folder: string): Promise<string[]> => {
  const office = async (name: string, part: string): Promise<void> => {
    await writeArchive(join(folder, name), [
      { name: "[Content_Types].xml", data: Buffer.from("<Types/>") },
      { name: part, data: Buffer.from("<x/>") },
    ] as never);
  };
  await office("sozlesme.docx", "word/document.xml");
  await office("liste.xlsx", "xl/workbook.xml");
  writeFileSync(join(folder, "not.txt"), "Alerji: fıstık\n");
  writeFileSync(join(folder, "rapor.pdf"), "%PDF-1.4\n%%EOF\n");
  writeFileSync(join(folder, "foto.jpg"), JPEG);
  return readdirSync(folder).map((name) => join(folder, name));
};

const open = () => {
  const club = openClub();
  const files = mkdtempSync(join(tmpdir(), "files-"));
  const picked = mkdtempSync(join(tmpdir(), "picked-"));
  onTestFinished(() => {
    for (const folder of [files, picked])
      rmSync(folder, { recursive: true, force: true });
  });
  const state = { isReadOnly: false, paths: [] as string[] };
  const options = membershipProgramOptions(
    defineMembershipProgram({
      id: "deneme",
      name: "Deneme",
      glyph: "program-frame",
    })
  );
  const request = (message: DataRequest) =>
    Promise.resolve(club.request(message));
  const handlers = options.extension.handlers({
    data: { request },
    dialog: {
      showOpenDialog: () =>
        Promise.resolve({ canceled: false, filePaths: state.paths }),
    },
    folders: { folder: files, attachments: files, backups: files },
    guard: {
      check: (channel: string) =>
        state.isReadOnly && [...options.writeChannels].includes(channel)
          ? { ok: false, code: "READ_ONLY", message: "Salt okunur" }
          : null,
    },
    window: () => null,
  } as never) as unknown as Record<
    string,
    (input: { method: string; args: unknown[] }) => Promise<Answer>
  >;
  const call = (method: string, ...args: unknown[]): Promise<Answer> =>
    (handlers[ATTACHMENTS_CHANNEL] as (typeof handlers)[string])({
      method,
      args,
    });
  return { club, files, picked, state, options, request, call };
};

it("carries a person's files of every kind in the backup and puts them back", async () => {
  const { club, files, picked, state, options, request, call } = open();
  const ada = club.person("Ada");
  const entity = { type: "party.contact", id: ada.id };
  state.paths = await writeFiles(picked);
  expect(state.paths).toHaveLength(5);
  expect(await call("pick", { entity })).toMatchObject({ ok: true });
  expect((await call("list", entity)).value).toHaveLength(5);
  const kept = readdirSync(files).filter((name) => name.includes("."));
  const before = new Map(
    kept.map((name) => [name, readFileSync(join(files, name))])
  );
  expect(
    [...before.keys()].map((name) => name.split(".").at(-1)).sort()
  ).toEqual(["docx", "jpg", "pdf", "txt", "xlsx"]);

  const backups = join(club.directory, "backups");
  mkdirSync(backups, { recursive: true });
  const service = createBackupService({
    data: { request } as never,
    backupDirectory: backups,
    program: { slug: "deneme", productName: "Deneme", version: "1.0.0" },
    extension: "yedek",
    settings: {
      get: () => ({
        autoEnabled: true,
        keepAuto: 5,
        extraFolder: null,
        lastAutoAt: null,
        extraFolderError: null,
      }),
      set: () => Promise.resolve(),
    },
    attachments: options.backupAttachments(files),
  });
  const { path } = await service.create("manual");
  expect((await service.inspect(path)).missing).toEqual([]);
  // Another computer: nothing of the files is there.
  for (const name of kept) rmSync(join(files, name));
  const [first] = club.page("attachments.document").rows;
  club.call("attachments.document:remove", {
    id: first?.id,
    version: first?.version,
  });
  await service.restore(path);
  for (const [name, bytes] of before)
    expect(readFileSync(join(files, name)).equals(bytes)).toBe(true);
  expect(club.page("attachments.document").total).toBe(5);
});

it("opens the files of a read-only program and takes no new one", async () => {
  const { club, picked, state, options, call } = open();
  const entity = { type: "party.contact", id: club.person("Ada").id };
  // Nothing was opened: there is nothing to clear at the quit.
  await options.extension.atQuit?.();
  state.paths = (await writeFiles(picked)).slice(0, 1);
  state.isReadOnly = true;
  expect(await call("pick", { entity })).toMatchObject({
    ok: false,
    error: { code: "READ_ONLY" },
  });
  expect((await call("list", entity)).value).toEqual([]);
  await options.extension.atQuit?.();
  expect(existsSync(picked)).toBe(true);
});

import { createHash, randomUUID } from "node:crypto";

import { defineMembershipProgram } from "@handijitcom/engine-membership-courses-and-dues";
import type { MembershipProgramSpec } from "@handijitcom/engine-membership-courses-and-dues";
import type { MembershipWorld } from "@handijitcom/engine-membership-courses-and-dues/sqlite";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import type {
  TestWorld,
  TestWorldOptions,
} from "@handijitcom/engine-membership-courses-and-dues/testing";
import { onTestFinished } from "vitest";

type Row = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
};
type Page = { readonly rows: readonly Row[]; readonly total: number };

/** The day every scenario stands on, a Tuesday. */
const TODAY = "2026-12-22";

type Club = TestWorld & {
  readonly engine: () => MembershipWorld;
  /** Adds a record and answers it as its page shows it. */
  readonly add: (record: string, values: Record<string, unknown>) => Row;
  readonly change: (
    record: string,
    row: Row,
    values: Record<string, unknown>
  ) => Row;
  readonly get: (record: string, id: string) => Row;
  readonly page: (record: string, query?: Record<string, unknown>) => Page;
  readonly person: (name: string, values?: Record<string, unknown>) => Row;
  /** A person's own account. */
  readonly accountOf: (contact: string) => string;
  readonly owe: (
    account: string,
    amount: number,
    on: string,
    dueOn?: string | null
  ) => string;
  /** Money in the till for an account. */
  readonly pay: (account: string, amount: number, on: string) => void;
  /** What a refused operation says. */
  readonly why: (channel: string, input?: unknown) => string;
  /** "Geri al" of the last write. */
  readonly undo: () => void;
  /** Puts a document's record in, as main does after it kept the file. */
  readonly document: (
    contact: string,
    kind: string,
    expiresOn?: string,
    hasFile?: boolean,
    number?: string
  ) => string;
};

/** An open file of the engine with the short words the scenarios are written in. */
const openClub = ({
  spec,
  ...options
}: TestWorldOptions & {
  readonly spec?: Partial<MembershipProgramSpec>;
} = {}): Club => {
  let engine: MembershipWorld | undefined;
  const { operations, ...sector } = options.sector ?? {};
  const world = createTestWorld({
    now: () => Date.parse(`${TODAY}T09:00:00Z`),
    ...(spec === undefined
      ? {}
      : {
          program: defineMembershipProgram({
            id: "test",
            name: "Test",
            glyph: "program-frame",
            ...spec,
          }),
        }),
    ...options,
    sector: {
      ...sector,
      operations: (opened) => {
        engine = opened;
        return operations?.(opened) ?? {};
      },
    },
  });
  onTestFinished(({ task }) => {
    // "Geri al" keeps its word: what every scenario offers at its end is taken back.
    const last =
      task.result?.state === "fail"
        ? null
        : world.call<{ step: number } | null>("core.undo.peek");
    try {
      const refusal =
        last === null
          ? undefined
          : world.refusal("core.undo", { step: last.step });
      // A scenario closes a period behind the program's back: its lock may stand in the way.
      if (refusal !== undefined && refusal !== "PERIOD_LOCKED")
        throw new Error(`"Geri al" is offered and refused: ${refusal}`);
    } finally {
      world.close();
    }
  });
  const opened = (): MembershipWorld => engine as MembershipWorld;
  const get = (record: string, id: string): Row =>
    world.call<Row>(`${record}:get`, id);
  const save = (
    record: string,
    id: string | null,
    version: number | null,
    values: Record<string, unknown>
  ): Row => {
    const { id: saved } = world.call<Row>(`${record}:save`, {
      ...values,
      id,
      version,
    });
    return get(record, saved);
  };
  const post = (
    account: string,
    side: "debit" | "credit",
    kind: string,
    amount: number,
    date: string,
    dueDate: string | null
  ): string =>
    opened().services.party.ledger.post({
      accountId: account as never,
      date,
      dueDate,
      kind,
      side,
      amount: amount as never,
      description: side === "debit" ? "Aidat" : "Tahsilat",
    }).id;
  return {
    ...world,
    engine: opened,
    get,
    add: (record, values) => save(record, null, null, values),
    change: (record, row, values) => save(record, row.id, row.version, values),
    page: (record, query = {}) => world.call<Page>(`${record}:list`, query),
    person: (name, values = {}) =>
      save("party.contact", null, null, { name, ...values }),
    accountOf: (contact) =>
      (
        world
          .call<{ id: string; kind: string }[]>("party.accounts", { contact })
          .find(({ kind }) => kind === "person") as { id: string }
      ).id,
    owe: (account, amount, on, dueOn = null) =>
      post(account, "debit", "accrual", amount, on, dueOn),
    pay: (account, amount, on) => {
      const { party, treasury } = opened().services;
      party.ledger.collect({
        accountId: account as never,
        date: on,
        amount: amount as never,
        method: "cash",
        cashAccountId: treasury.accountFor({ method: "cash" }).id,
        allocate: "oldest",
      });
    },
    why: (channel, input) => {
      try {
        world.call(channel, input);
      } catch (error) {
        return (error as Error).message;
      }
      return "";
    },
    undo: () => {
      const last = world.call<{ step: number }>("core.undo.peek");
      world.call("core.undo", { step: last.step });
    },
    document: (contact, kind, expiresOn, hasFile = true, number = "") => {
      const { attachments } = opened().services;
      const hash = createHash("sha256").update(randomUUID()).digest("hex");
      attachments.putFile({
        hash,
        storedName: `${hash}.pdf`,
        size: 8,
        mime: "application/pdf",
        extension: "pdf",
        kind: "pdf",
        width: null,
        height: null,
        thumbnail: null,
      });
      return attachments.createDocument({
        entity: { type: "party.contact", id: contact },
        title: kind,
        category: kind,
        ...(hasFile ? { file: { hash, fileName: "belge.pdf" } } : {}),
        expiresOn: expiresOn ?? null,
        number,
      }).id;
    },
  };
};

export type { Club, Page, Row };
export { openClub, TODAY };

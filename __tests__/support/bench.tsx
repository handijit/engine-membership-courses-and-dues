import {
  defineMembershipProgram,
  MENU_ITEMS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { MembershipProgram } from "@handijitcom/engine-membership-courses-and-dues/react";
import type { MembershipProgramDefinition } from "@handijitcom/engine-membership-courses-and-dues";
import { createTestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import type { TestWorld } from "@handijitcom/engine-membership-courses-and-dues/testing";
import { toast } from "@handijitcom/ui";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { onTestFinished } from "vitest";

const PROGRAM = defineMembershipProgram({
  id: "test",
  name: "Test",
  glyph: "program-frame",
  menu: MENU_ITEMS,
});
const LONG = { timeout: 10_000 };
/** What a program says of a read that failed for no reason it knows. */
const FAILED = "Bilgiler okunamadı. Yeniden deneyin.";

type Bench = {
  /** What was refused or failed since the last asking. */
  readonly refused: () => readonly string[];
  /** Waits until nothing is asked any more. */
  readonly idle: () => Promise<void>;
  /** What a channel was asked, in its order. */
  readonly asked: (channel: string) => readonly unknown[];
  /** The next answers of a channel wait until `release`. */
  readonly hold: (channel: string) => void;
  readonly release: (channel: string) => Promise<void>;
  /** A channel fails until it is mended. */
  readonly fail: (channel: string) => void;
  readonly mend: (channel: string) => void;
};

/** Lets what was answered be drawn. */
const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((done) => setTimeout(done, 20));
  });

/**
 * Draws one screen or dialog of the engine as a page of a whole program, on an empty file; a
 * channel in `answers` is answered by the test (a refusal by its code), the others by the engine;
 * what is asked of the computer itself (a file) is in `answers` by its whole name.
 */
const openBench = async (
  screenOf: (id: string | undefined) => ReactNode,
  answers: Readonly<Record<string, (input: never) => unknown>> = {},
  failing: readonly string[] = [],
  {
    program = PROGRAM,
    world = createTestWorld({ program }),
  }: {
    readonly program?: MembershipProgramDefinition;
    readonly world?: TestWorld;
  } = {}
): Promise<Bench> => {
  onTestFinished(() => {
    toast.clear();
    world.close();
  });
  const refusals: string[] = [];
  let open = 0;
  const calls: { readonly channel: string; readonly input: unknown }[] = [];
  const waiting = new Map<string, (() => void)[]>();
  const broken = new Set(failing);
  const answerOf = async (name: string, given?: unknown): Promise<unknown> => {
    if (name === "program:seen") return ["first-run", "tour-offer"];
    if (name !== "program:invoke") return answers[name]?.(given as never);
    const { channel, input } = given as { channel: string; input: never };
    calls.push({ channel, input });
    const line = waiting.get(channel);
    if (line !== undefined)
      await new Promise<void>((done) => {
        line.push(done);
      });
    if (broken.has(channel)) throw new Error("the disk is gone");
    const own = answers[channel];
    if (own === undefined) {
      let said: { ok?: boolean; message?: string } | null;
      try {
        said = world.answer(channel, input);
      } catch (error) {
        // What does not fit the channel's input is thrown (a filter the list does not know).
        refusals.push(
          `${channel} ${JSON.stringify(input)}: ${(error as Error).message}`
        );
        throw error;
      }
      if (said?.ok === false)
        refusals.push(`${channel}: ${said.message ?? ""}`);
      return said;
    }
    const value = own(input);
    const isRefusal =
      typeof value === "object" && value !== null && "code" in value;
    return isRefusal ? value : { ok: true, value };
  };
  const invoke = async (name: string, given?: unknown): Promise<unknown> => {
    open += 1;
    try {
      return await answerOf(name, given);
    } finally {
      open -= 1;
    }
  };
  render(
    <MembershipProgram
      program={program}
      bridge={{ invoke }}
      slots={{
        pages: [
          {
            id: "bench",
            label: "Tezgâh",
            icon: null,
            after: "people",
            tour: "",
            render: screenOf,
          },
        ],
      }}
    />
  );
  fireEvent.click(
    (
      await screen.findAllByRole("link", { name: "Tezgâh" }, LONG)
    )[0] as HTMLElement
  );
  // The page the program opened on keeps its tab, drawn behind this one: here there is one page.
  fireEvent.click(
    (
      await screen.findAllByRole("button", { name: /sekmesini kapat$/u }, LONG)
    )[0] as HTMLElement
  );
  return {
    refused: () => refusals.splice(0),
    idle: async () => {
      for (let quiet = 0, asked = -1; quiet < 2;) {
        await settle();
        quiet = open === 0 && calls.length === asked ? quiet + 1 : 0;
        asked = calls.length;
      }
    },
    asked: (channel) =>
      calls.flatMap((each) => (each.channel === channel ? [each.input] : [])),
    hold: (channel) => {
      waiting.set(channel, []);
    },
    release: async (channel) => {
      const line = waiting.get(channel) ?? [];
      waiting.delete(channel);
      for (const done of line) done();
      await settle();
    },
    fail: (channel) => {
      broken.add(channel);
    },
    mend: (channel) => {
      broken.delete(channel);
    },
  };
};

/** Picks an option of a choice by what it says. */
const pick = async (
  label: string | RegExp,
  option: string | RegExp
): Promise<void> => {
  fireEvent.click(await screen.findByRole("combobox", { name: label }, LONG));
  fireEvent.click(await screen.findByRole("option", { name: option }, LONG));
  await settle();
};

/** What a choice says is chosen: a long list is typed into, a short one is a button. */
const chosenIn = (label: string | RegExp): string => {
  const box = screen.getByRole("combobox", { name: label });
  return box instanceof HTMLInputElement ? box.value : (box.textContent ?? "");
};

/** The options a choice offers now; it is left closed. */
const optionsOf = async (label: string | RegExp): Promise<string[]> => {
  const box = await screen.findByRole("combobox", { name: label }, LONG);
  fireEvent.click(box);
  const texts = screen
    .queryAllByRole("option")
    .map(({ textContent }) => textContent ?? "");
  fireEvent.keyDown(box, { key: "Escape" });
  await settle();
  return texts;
};

const button = (name: string | RegExp, within_?: HTMLElement): HTMLElement =>
  (within_ === undefined ? screen : within(within_)).getByRole("button", {
    name,
  });
/** Why a button is closed, as a screen reader says it; null while it is open. */
const closedBy = (name: string | RegExp): string | null => {
  const found = button(name);
  if (!found.matches(":disabled, [aria-disabled=true]")) return null;
  return (
    document.getElementById(found.getAttribute("aria-describedby") ?? "")
      ?.textContent ?? ""
  );
};

export type { Bench };
export {
  button,
  chosenIn,
  closedBy,
  FAILED,
  LONG,
  openBench,
  optionsOf,
  pick,
  settle,
};

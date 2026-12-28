import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { MEETING } from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import type { Board } from "../board";
import { day, id, nothing, reason } from "../input";
import type { MembershipWorld } from "../world";

const meeting = z.object({ meeting: id });
const member = meeting.extend({ contact: id });
const votes = z.number().int().min(0).max(100_000);

/** `board`: the meetings, their attendance and the book of resolutions. */
const boardModule = (
  { bridge, operations }: MembershipWorld,
  board: Board
): OperationTable => ({
  ...bridge(MEETING.id, board.record),
  ...operationTable(operations, "board", {
    "board.roll": operation({
      input: meeting,
      run: (given) => board.roll(given.meeting),
    }),
    "board.attendance": operation({
      input: meeting.extend({
        marks: z
          .array(
            z.object({
              key: id,
              present: z.boolean(),
              proxy: z.string().trim().max(120).nullable().optional(),
              eligible: z.boolean().optional(),
            })
          )
          .max(20_000),
        isDone: z.boolean().default(false),
      }),
      undo: "Hazirun",
      run: (given) => board.attend(given),
    }),
    "board.reopen": operation({
      input: meeting,
      undo: "Hazirunu yeniden açma",
      run: (given) => {
        board.reopen(given.meeting);
      },
    }),
    "board.cancel": operation({
      input: meeting,
      undo: "Toplantı iptali",
      run: (given) => {
        board.cancel(given.meeting);
      },
    }),
    "board.called": operation({
      input: meeting.extend({ contacts: z.array(id).min(1).max(20_000) }),
      undo: "Çağrı işareti",
      run: (given) => {
        board.called(given.meeting, given.contacts);
      },
    }),
    "board.member.add": operation({
      input: member,
      undo: "Kurul üyesi",
      run: (given) => {
        board.join(given.meeting, given.contact);
      },
    }),
    "board.member.remove": operation({
      input: member,
      undo: "Kurul üyesini çıkarma",
      run: (given) => {
        board.leave(given.meeting, given.contact);
      },
    }),
    "board.resolutions": operation({
      input: z.object({
        meeting: id.optional(),
        isOpen: z.boolean().optional(),
        search: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(500).default(200),
        offset: z.number().int().min(0).default(0),
      }),
      run: (given) => board.resolutions(given),
    }),
    "board.books": operation({ input: nothing, run: board.books }),
    // Numbered as it is written; one written wrong is cancelled, its number stays.
    "board.resolution.add": operation({
      input: meeting.extend({
        text: z.string().trim().min(1, "Kararı yazın.").max(4000),
        votesFor: votes,
        votesAgainst: votes.default(0),
        votesAbstain: votes.default(0),
        followUpOn: day.nullable().default(null),
      }),
      write: true,
      run: (given) => ({ id: board.resolve(given) }),
    }),
    "board.resolution.follow": operation({
      input: z.object({ resolution: id, isDone: z.boolean() }),
      write: true,
      run: ({ resolution, isDone }) => {
        board.follow(resolution, isDone);
      },
    }),
    "board.resolution.cancel": operation({
      input: z.object({ resolution: id, reason }),
      write: true,
      run: (given) => {
        board.withdraw(given.resolution, given.reason);
      },
    }),
  }),
});

export { boardModule };

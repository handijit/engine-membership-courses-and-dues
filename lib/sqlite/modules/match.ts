import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { MATCH } from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import { accept, day, id, kurus } from "../input";
import type { Matches } from "../match";
import type { MembershipWorld } from "../world";

const match = z.object({ match: id });

/** `match`: the matches, their squads and what they cost. */
const matchModule = (
  { bridge, clock, operations }: MembershipWorld,
  matches: Matches
): OperationTable => ({
  ...bridge(MATCH.id, matches.record),
  ...operationTable(operations, "match", {
    "match.squad": operation({
      input: match,
      run: (given) => matches.squad(given.match),
    }),
    "match.candidates": operation({
      input: match,
      run: (given) => matches.candidates(given.match),
    }),
    // Adds those who are not in it yet; of the others it changes what is given.
    "match.squad.save": operation({
      input: match.extend({
        players: z
          .array(
            z.object({
              contact: id,
              role: z.enum(["squad", "reserve", "staff"]).optional(),
              travels: z.boolean().optional(),
            })
          )
          .min(1, "En az bir kişi seçin.")
          .max(200),
      }),
      undo: "Maç kadrosu",
      run: (given) => {
        matches.put(given.match, given.players);
        return matches.squad(given.match);
      },
    }),
    "match.squad.remove": operation({
      input: match.extend({ contact: id }),
      undo: "Kadrodan çıkarma",
      run: (given) => {
        matches.drop(given.match, given.contact);
      },
    }),
    "match.invited": operation({
      input: match.extend({ contacts: z.array(id).min(1).max(200) }),
      write: true,
      run: (given) => {
        matches.invited(given.match, given.contacts);
      },
    }),
    "match.answer": operation({
      input: match.extend({
        contact: id,
        answer: z.enum(["yes", "no", "maybe"]).nullable(),
      }),
      undo: "Davet yanıtı",
      run: (given) => {
        matches.answer(given.match, given.contact, given.answer);
      },
    }),
    "match.expenses": operation({
      input: match,
      run: (given) => matches.costs(given.match),
    }),
    "match.expense.add": operation({
      input: match.extend({
        category: id,
        amount: kurus,
        account: id,
        date: day.optional(),
        accept,
      }),
      write: true,
      run: ({ date = clock.today(), ...given }) => {
        matches.spend({ ...given, date });
        return matches.costs(given.match);
      },
    }),
  }),
});

export { matchModule };

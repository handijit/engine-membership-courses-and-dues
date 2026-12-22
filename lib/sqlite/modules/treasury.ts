import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  membershipError,
  CASH_CATEGORY,
  EXPENSE,
  MONEY_ACCOUNT,
  PAY_METHODS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { PayMethod } from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import { MOVEMENT_TYPE } from "../allocation";
import type { Deposits } from "../deposits";
import { day, id, kurus, nothing, reason } from "../input";
import type { Statements } from "../statement";
import type { Till } from "../till";
import type { MembershipWorld } from "../world";

const method = z.enum(
  PAY_METHODS.map(({ value }) => value) as [PayMethod, ...PayMethod[]]
);
const version = z.number().int().min(1);
const note = z.string().trim().max(300).nullable().default(null);
/** A sheet as the app reads it: 20,000 lines are years of a bank's. */
const file = {
  account: id,
  rows: z
    .array(
      z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])).max(100)
    )
    .max(20_000),
  mapping: z.record(z.string(), z.number().int().min(0).nullable()).optional(),
};

/** `treasury`: tills and banks, the day end, expenses, deposits and the bank's statement. */
const treasuryModule = (
  {
    bridge,
    clock,
    operations,
    outputs,
    services: { costs, matching, treasury },
  }: MembershipWorld,
  {
    deposits,
    statements,
    till,
  }: {
    readonly deposits: Deposits;
    readonly statements: Statements;
    readonly till: Till;
  }
): OperationTable => ({
  ...bridge(MONEY_ACCOUNT.id, till.accounts),
  ...bridge(CASH_CATEGORY.id, till.categories),
  ...bridge(EXPENSE.id, till.expenses),
  ...operationTable(operations, "treasury", {
    "treasury.expense.reverse": operation({
      input: z.object({ expense: id, reason }),
      write: true,
      run: ({ expense, reason: why }) => {
        if (
          costs.runs.allocated([{ type: MOVEMENT_TYPE, id: expense }]).length >
          0
        )
          throw membershipError(
            "BLOCKED",
            "Bu gider dairelere dağıtılmış; önce Dağıtılan sekmesinden dağıtımı geri alın."
          );
        treasury.takeBack(expense as never, { reason: why });
      },
    }),
    "treasury.transfer": operation({
      input: z.object({
        from: id,
        to: id,
        amount: kurus,
        date: day,
        description: note,
      }),
      write: true,
      run: ({ from, to, amount, date, description }) => {
        treasury.transfer({
          fromAccountId: till.open(from),
          toAccountId: till.open(to),
          amount: amount as never,
          date,
          description,
        });
      },
    }),
    // Opening the page opens the day of a till that has none.
    "treasury.session.read": operation({
      input: nothing,
      write: true,
      run: till.day,
    }),
    "treasury.session.close": operation({
      input: z.object({
        counts: z
          .array(
            z.object({
              sessionId: id,
              counted: z.number().int().min(0),
              comparisons: z
                .array(
                  z.object({
                    label: z.string(),
                    expected: z.number().int(),
                    reported: z.number().int(),
                  })
                )
                .default([]),
              note,
            })
          )
          .min(1),
      }),
      write: true,
      run: ({ counts }) => {
        const closed = treasury.closeSessions(
          counts.map((count) => ({ ...count, date: clock.today() })) as never
        );
        for (const session of closed)
          outputs.render({ output: "cash-close", record: session.id });
        return closed.map(({ id: session, difference }) => ({
          id: session,
          difference,
        }));
      },
    }),
    "treasury.session.list": operation({
      input: z.object({
        offset: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(200).default(50),
      }),
      run: (page) => treasury.listSessions(page),
    }),
    "treasury.deposit.list": operation({
      input: z.object({ account: id.optional() }),
      run: ({ account }) => deposits.list(account),
    }),
    "treasury.deposit.receive": operation({
      input: z.object({ account: id, amount: kurus, method, note }),
      write: true,
      run: (given) => {
        const held = deposits.receive(given);
        outputs.render({ output: "payment", record: held.movement });
        return held;
      },
    }),
    "treasury.deposit.refund": operation({
      input: z.object({ deposit: id, amount: kurus, method, note }),
      write: true,
      run: (given) => {
        const paid = deposits.refund(given);
        outputs.render({ output: "payment", record: paid.movement });
        return paid;
      },
    }),
    "treasury.deposit.reverse": operation({
      input: z.object({ event: id, reason }),
      write: true,
      run: ({ event, reason: why }) => {
        deposits.reverse(event, why);
      },
    }),
    "treasury.statement.read": operation({
      input: z.object(file),
      run: statements.read,
    }),
    "treasury.statement.add": operation({
      input: z.object({
        ...file,
        fileName: z.string().trim().min(1).max(260),
      }),
      write: true,
      run: statements.add,
    }),
    "treasury.statement.lines": operation({
      input: z.object({
        account: id.optional(),
        statement: id.optional(),
        statuses: z
          .array(z.enum(["waiting", "partial", "matched", "ignored"]))
          .optional(),
        offset: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(500).default(200),
      }),
      run: statements.lines,
    }),
    "treasury.statement.match": operation({
      input: z.object({
        decisions: z
          .array(
            z.object({
              line: id,
              account: id.optional(),
              category: id.optional(),
            })
          )
          .min(1, "En az bir satır seçin.")
          .max(500),
      }),
      write: true,
      run: ({ decisions }) => statements.match(decisions),
    }),
    "treasury.statement.unmatch": operation({
      input: z.object({ line: id, reason }),
      write: true,
      run: ({ line, reason: why }) => {
        statements.unmatch(line, why);
      },
    }),
    "treasury.statement.ignore": operation({
      input: z.object({ line: id, version, reason }),
      write: true,
      run: ({ line, version: seen, reason: why }) => {
        matching.lines.ignore(line, seen, why);
      },
    }),
    "treasury.statement.restore": operation({
      input: z.object({ line: id, version }),
      write: true,
      run: ({ line, version: seen }) => {
        matching.lines.restore(line, seen);
      },
    }),
  }),
});

export { treasuryModule };

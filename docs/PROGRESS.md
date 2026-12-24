# Progress of engine-membership-courses-and-dues

Deleted when the engine is ready for its first release. The contract is program-docs
`engines/engine-membership-courses-and-dues-doc.md`, the screens `ux/membership-courses-and-dues.md`
(it wins), the fixed words `metinler/membership-courses-and-dues.md`.

## Done

`core` (with `core.setup.apply`, the kind chosen at the first start), `party`, `staff`, `catalog`, `units`,
`messaging`, `attachments`, `program` (periods, levels, groups), and of `dashboard`, `outputs` and `transfer`
what these need: records, operations, outputs, reports, screens. Every table is in the first migration.

`enrollment` (the wizard, the contract kept as printed, right packs, freezing, cancelling with the refund of
YASAL.md and its reversal), `schedule`, `attendance` (marking, makeups, the printed sheet and its return),
`billing` (the month's dues, late charges, payments, receipts, invoices), `treasury` (till, day end, expenses,
deposits, the bank's statement), `leads` and the journal's report, each with its screens.

The money and plan rules of section 3.5 are pure functions with their tests, in `lib/shared/rules`: discounts and
the payment plan (`price`), a payment's distribution, lateness and who is charged (`debt`), rights and freezing
(`usage`), the refund of YASAL.md (`refund`), clashes (`clash`), the gate's decision (`gate`), who suits a
group (`groups`). What a domain package computes is called, never copied.

The third slice: `commission`, `assessment`, `exams`, `handover`, `logbook`, `routes`, `gate`, `equipment`,
`match`, `board`, `facility`, `contracts`, `allocation`, `fund`, `term` and `billing.legal`, each with its screens;
the guided tours; the duties of ux section 6 within their clicks (`host/tests/duties.e2e.ts`); every kind of
import from a CSV and an Excel file (`host/tests/imports.e2e.ts`).

What is typed by hand is edited in its table's cell (`lib/react/cells.tsx`); the VAT rate goes from the service to its
revenue item to Firma (`company.vat_rate`, `vatPct2` of the program); days away of the staff and the lessons given to
someone else (`lib/sqlite/absences.ts`).

## Next

- `package-lock.json` is written anew once ui 4.25.0, app-kit 8.21.0, data 2.19.0 and qa 3.24.0 are on npm.
- Not run on this code yet: `npm run verify` (with `WORLDS=200`), the coverage, `npm run test:host` and the volumes
  of `scale.test.ts`. This repository has no git hook: `npm run verify` is run by hand before a push.
- The VAT fields of a service and of a revenue item stand in a card or at the form's end: app-kit has no section of a
  form that opens and closes.

## Hooks the next modules plug into

- `lib/sqlite/hooks.ts`: `inUse` (why a card, a group or a unit may not go), `waiting` (Bugün's list),
  `events` (`membership.unit.moved`, `membership.unit.owner_changed`, `membership.group.moved`).
- Screens: `MembershipSlots` of `lib/react/slots.tsx` (`personTabs`, `unitTabs`, `homeTiles`).
- `accounts.settle(accountId)` after every write that adds a debt or a payment, or joins two accounts.
- `lib/sqlite/locks.ts`: a closed period's rows. A new table that belongs to a period is added there: the
  guard also stands before "Geri al" and an import taken back.
- A merge: a table with a card in it is found by its reference; what must be joined, not moved, is written in
  `lib/sqlite/merge.ts`. `auditPartyMerge` fails until it is right.
- `useSaid` (`lib/react/kit.tsx`): the done message with "Geri al", for an operation with `undo`.

## Pitfalls

- A record that is never removed gives `undoInsert`, or its import cannot be taken back.
- A `ref` field's name comes in the row as `<field>_name` (`nameOf`).
- The words of a kind are read when asked (`program.text`): the kind is chosen while the file is open.
- A boolean in a record dialog is a switch: a test presses Space on it (`toggle`).
- After a restore a test waits for "Yedek geri yüklendi." before it leaves the page.
- `npx vitest run __tests__/scale.test.ts` measures the volumes, in minutes: `SCALE=20000` people,
  `ENROLLED=5000` people with 200,000 marks. The first read after a restart is inside the limits.
- `WORLDS=200` walks more random worlds than the 40 of every run (`random-worlds.test.ts`).
- SQLite picks the marks' index before the lessons' unless told: the attendance report joins with CROSS JOIN.
- A wizard whose answer is nearly always the same opens on its preview (`stepIndex`), the question one step
  back: a click less in the budgets of ux section 6, which `host/tests/tasks.e2e.ts` counts.
- A field whose zod schema has no words of its own says those of engine-kit.
- The till's day end compares the card total since the till last closed, not by calendar day.
- The SQL of the first migration may change until 1.0.0; a data file of an older build is then thrown away.

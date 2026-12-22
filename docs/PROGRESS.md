# Progress of engine-membership-courses-and-dues

Deleted when the engine is ready for its first release. The contract is program-docs
`engines/engine-membership-courses-and-dues-doc.md`, the screens `ux/membership-courses-and-dues.md`
(it wins), the fixed words `metinler/membership-courses-and-dues.md`.

## Done

`core` (with `core.setup.apply`, the kind chosen at the first start), `party`, `staff`, `catalog`, `units`,
`messaging`, `attachments`, `program` (periods, levels, groups), and of `dashboard`, `outputs` and `transfer`
what these need: records, operations, outputs, reports, screens. Every table is in the first migration.

The money and plan rules of section 3.5 are pure functions with their tests, in `lib/shared/rules`: discounts and
the payment plan (`price`), a payment's distribution, lateness and who is charged (`debt`), rights and freezing
(`usage`), the refund of YASAL.md (`refund`), clashes (`clash`), the gate's decision (`gate`), who suits a
group (`groups`). What a domain package computes is called, never copied.

## Next

1. `enrollment` with its wizard, the contract and freezing: `price`, `usage` and `refund` are ready.
2. `billing` and the till: charges, collection, invoices. The accounts list becomes a menu item then (now it is
   under ⋯ of the people's list).
3. `calendar`, `attendance`; closing a period.
4. `entry` (the gate), then the sector modules.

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

## Open

- Invoice series (`documents.series.create`, `documentType`), the ministry a course is bound to and
  `refundable_item_ids`: with enrolment and billing.
- `proxy_for_contact_id` (a vote by proxy): with the board.
- The report of the change journal. Nothing runs `documents.expiry.scan`: the list is read live.
- Contract scenarios S01 to S16 but for what S05, S11 and S16 need of people, units and import; the
  attendance and charge preview parts of S17.

## Pitfalls

- A `ref` field's name comes in the row as `<field>_name` (`nameOf`, `lib/sqlite/table-record.ts`).
- The words of a kind are read when asked (`program.text`): the kind is chosen while the file is open.
- A boolean in a record dialog is a switch: a test presses Space on it (`toggle`).
- After a restore a test waits for "Yedek geri yüklendi." before it leaves the page.
- app-kit's `DuplicateNotice onUse` submits the form it stands in (its button has no `type`): not used here.
- `npx vitest run __tests__/scale.test.ts` with `SCALE=20000` measures the volumes; it takes minutes.
- The SQL of the first migration may change until 1.0.0; a data file of an older build is then thrown away.

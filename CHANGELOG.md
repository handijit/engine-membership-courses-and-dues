# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.2.4] - 2027-01-02

### Fixed

- A long name or description takes a second line wherever an amount stands after it: Kasa, a bank statement's lines, the
  lists of people, enrolments, units, debts, invoices, contracts and matches, a person's enrolments and a shared expense.
  The amounts no longer leave the window at 1280 pixels; `host/tests/money-columns.e2e.ts` fills every such column of a
  course and of a building.
- The first day of a leave typed by keyboard no longer leaves its last day at the farthest day passed on the way: 28.12.2026
  typed over 02.01.2027 wrote a leave up to 28.12.2027. A leave of one day stays one; of more days the last one moves only
  when the first is past it.

### Changed

- "Gecikmiş" stands beside the debt in Borçlar ve tahsilat, before who pays; an enrolment's group stands after its amounts.
- Requires @handijitcom/app-kit ^8.40.0, @handijitcom/domain-treasury ^3.21.2 and @handijitcom/ui ^4.36.3.

## [1.2.3] - 2026-12-31

### Changed

- With a down payment written, a new enrolment offers its first instalment a month later, not on the day of the down
  payment; without one it is today as before, and a day written by hand stays. "İlk taksit günü" stands beside
  "Peşinat" and "Taksit sayısı". Plans already written do not change.

### Fixed

- A wrong value takes no field off the enrolment form. A down payment above the fee, or more instalments than there may
  be, made "Peşinat", "Taksit sayısı" and "Bitiş" disappear, and nothing was left to put right. Each is now said under
  its own field, the most instalments with it; 0 instalments are no longer taken as one.
- A phone with digits missing is asked for again, on the form and in `enrollment.wizard.submit`; it was kept where no
  screen shows it.
- "İptal ve iade" says under its field that more was used than the fee, and stays open to be put right.
- Votes left empty, a lesson of no length and an exam's result with no number are asked for, never written as nought.
- A child's card no longer says "Ailenin toplamı: –" where the family owes nothing.

## [1.2.2] - 2026-12-31

### Fixed

- "Konu eksikleri" opens as a plain list too; without a grouping it said "malformed JSON" once an exam had topics.
- A debt without words of its own is "Taksit" or "Borç" on a statement, its paper and its Excel file, never the ledger's
  own name of its kind (`@handijitcom/domain-party` 1.28.1).

## [1.2.1] - 2026-12-31

### Fixed

- Help and the guided tours name the buttons and tabs that are on the screens today: "Geldi" on an arrival's row, "Hesap
  dökümünü yazdır", the "Biniş" tab of a route, and how the day's log is written.

## [1.2.0] - 2026-12-30

### Added

- A discount given after an enrolment was written, as an amount or a share ("250", "%10"), typed in the "İskonto" cell of
  the list or on the enrolment's page (`enrollment.discount`). A plan's comes off what is still owed, the last instalment
  first; dues have it from the next month on. An instalment already invoiced stays, more than MEB lets is asked first,
  and the contract, the invoice and the Excel file say it on a line of its own. The files get a third schema step
  (`membership_enrollment.rebate_amount`, `rebate_pct2`).
- A lesson of one person's own, for whom no group is opened: once or week by week (`person` of `schedule.session.save`,
  `schedule.series.create`). It is taken from the person's right, and its teacher is paid a part of the fee by the
  lessons or the minutes bought.
- Every screen opens in a tab of its own and stays as it was left; a deleted record's tab turns to its list.
- `bar` of a program: the figures under every page, each the count or the sum of the list it opens (`dashboard.bar`,
  `BAR_FIGURES`). "Borçlu" is a tab of the dues page.
- An account's statement has a column for the kind, the number, whose the debt is and the description, with how a payment
  came; the screen, the paper and the Excel file have the same ones.
- A paper's file is called by whose it is, the paper's name and its number or its days.
- The bank accounts of Ayarlar stand on what is handed to one who owes.

- A row of a debt on the account's statement opens the debt, as does the row that took it off and the one it was
  written again as; none of them once it is deleted (`billing.charge.get`). A debt put right, put off or taken back is
  taken back from its message (`billing.charge.undo`), and a paid one that was written by mistake is taken back from its
  row.

### Changed

- A change closes the message of the one before it, on whatever page it is made: only the last one is taken back. A debt
  changed since then stays as it is, and the message says so.
- A grid is closed by app-kit while the program is read-only; the engine's own wrapper is gone.
- `@handijitcom/app-kit` 8.36.6, `@handijitcom/ui` 4.34.4, `@handijitcom/domain-asset` 1.5.0,
  `@handijitcom/domain-commercial-document` 2.32.0, `@handijitcom/domain-employee` 1.11.0,
  `@handijitcom/domain-party` 1.28.0, `@handijitcom/domain-treasury` 3.21.1, `@handijitcom/domain-work-order` 1.6.0,
  `@handijitcom/report` 1.9.1.

### Fixed

- A lesson's list says above it that only the absent are marked: it was written, and never drawn.
- A return invoice is made of what the invoice's line asked for after its discount.
- A debt put off counts from its new day everywhere (`DUE`): in "Vadesi gelen", the late amount of a list, the figure
  under every page, a lesson's roll, the bank's matching, a flat's report, and the plan on an enrolment's and a
  contract's page. "Vadesi gelen" no longer lists who only paid ahead.
- A late charge is asked for from the day the debt was put off to, no longer from its first day
  (`@handijitcom/domain-billing-schedule` 1.8.1). One already written stays as it is.
- "Gelir ve gider" opens in half the time on a file with hundreds of thousands of payments.
- Joining two cards closes before the other card's page opens: it no longer waits over the first card's tab.

## [1.1.0] - 2026-12-29

### Added

- The lists say it without opening the record: an enrolment's fee, what was paid of it and what is left, a person's
  services and last payment, a flat's dues and who lives there, a contract's paid part, what an invoice is for, the
  phone of whom to call. A field without an amount reads "–".
- A month begun in its middle is asked for by its days, whole or not at all, chosen where the enrolment is written and
  where dues are started for the flats. The files get a second schema step (`membership_enrollment.first_month`); an
  enrolment of before stays by its days.
- "Gelir ve gider" sets what was charged ("Yazılan") beside what was taken ("Alınan") for each item; a payment counts
  for an item on the day it closes its debt.
- The month's dues mark who is in no group any more, still chosen.
- The day end asks before it is closed with 1.000 TL or more over or short.
- A service is chosen with its price beside it, a payer with what they owe, and a fault written on a flat's page is
  reported by who lives there. The notice and the reminder of a debt say the flat and the phone.
- A receipt and an invoice say what they are for and of which flat, with the payer's phone.
- A cancelled lesson is taken back from its own page (`schedule.session.reopen`); hours given away meanwhile are asked
  about first. Needs `@handijitcom/domain-scheduling` 1.9.0.
- `offer` of a program: the kinds of service it sells, how a new one is paid, whose refund rule and contract it follows,
  and whether sport is done.
- The amount of a debt nothing was paid of is put right on the account (`billing.charge.change`), and a written expense
  on its form: either is taken back and written anew.
- A closed roll is opened again (`attendance.reopen`): whoever the closing wrote as come waits for a mark and has the
  right back; what was marked by hand stays.
- A full lesson asks before one more is written in it, then seats them all the same or puts them in line (`whenFull` of
  `schedule.book`); the lesson page shows the line and seats one from it.
- The day a payment came is chosen when it is taken (`on` of `billing.collect`); none after today.
- A flat's new owner or tenant is written where they are asked for.
- A service is written where one is asked for, on the enrolment page and for the flats' dues, and what was typed stays.
- A lesson of a series is changed or removed with every later one from its own page (`schedule.following.save`,
  `schedule.following.remove`); a lesson somebody has a place or a mark in is not removed.
- Money put in a till or a bank by hand, or taken out, which is neither income nor an expense (`treasury.move`).
- An expense shared among the flats is taken back with its sharing in one step (`withShares`).
- The last day end of a till is taken back from the list of closed days and counted anew (`treasury.session.reopen`); the
  new one has a paper of its own.
- "Parayı geri ver" on an account the business owes: the way the money came, or by the method chosen (`billing.giveBack`).
- The price agreed by word and what is paid at once, on the enrolment page (`agreed`, `downPayment`).

### Changed

- A family is one line of the debts, with each child's part; the empty accounts of its members are not listed.
- "Toplu aidat" is a button of the dues page, no longer behind "Diğer işlemler".
- A reason is never demanded; one left out reads "Neden yazılmadı".
- `@handijitcom/app-kit` 8.31.1, `@handijitcom/ui` 4.31.0, `@handijitcom/electron` 2.9.0, `@handijitcom/engine-kit` 2.33.0,
  `@handijitcom/doc-template` 1.9.0, `@handijitcom/domain-treasury` 3.21.0, `@handijitcom/domain-commercial-document`
  2.31.1, `@handijitcom/domain-party` 1.27.0, `@handijitcom/domain-scheduling` 1.9.0,
  `@handijitcom/domain-billing-schedule` 1.8.0, `@handijitcom/domain-commission` 1.8.0, `@handijitcom/domain-employee`
  1.10.0.

### Fixed

- Money taken out by hand, a deposit given back, a teacher's month paid, a match's cost and a line of the card device's paper are asked about
  when the account holds less, and written once it is said yes to, as an expense and a transfer are. They were refused
  with no way on.
- Places and invoices open on the first of their tabs, "Tümü".
- A debt, a payment and a record are called so where a sentence said "hesap" or "kart" of a person or a family;
  a flat that owes nothing reads "Borç yok", not "Hesabı kapalı".
- The line under an enrolment's name is read whole: its fee and debt stand in its card. "Yeni hizmet" stands apart from
  the choice over it.
- Without a valid license the marks of a roll, the cells of the grids (meters, scores, answers, the budget, the day
  book, the roll of the month) and the entrance's field are closed too; the entrance says why. They looked open and the
  program refused what was typed.
- A file is named by whom it is of: a contract, an enrolment form, a receipt, an invoice, a certificate, a report card
  and a letter by the person, a squad's papers by the squad, a fund's report by the fund.
- Leaving an enrolment that has neither a last day, rights nor lessons no longer keeps the whole fee from the first
  day on: the user is asked how much was used, in money. The enrolment page asks for the last day of such a sale and
  offers the last instalment's.
- What is charged by hand to one of a family stands on the family's account, for them; money taken from a child's card
  or enrolment closes that child's debts first, and the dialog says whose the sum is. A child's card, the lists and the
  roll say what the child owes, the payer's the whole.
- More than the debt is taken only after it is said yes to.
- The enrolment page says what the first days of monthly dues come to before it is saved, and the contract calls the
  price a month's.
- Who is marked as gone is not chosen in the month's dues, and their card says that the enrolment still runs.
- A month gone by is written due today, and never before the day somebody came.
- The report of debts by flat holds every open debt of the flat, shared costs too.
- An instalment a cancellation took off reads "İptal edildi", not "Ödendi".
- A wrong enrolment is taken back though a late charge stands on its dues.
- A pack of rights is not sold with dues of every month.
- The contract and the invoice say nothing of what the account owed before.
- The kind "Dönem kaydı" is named by the program's word.
- A roll with somebody unmarked is not closed before its lesson starts: they were written as come.
- "Geldi" and "Gelmedi" are taken back from their rows in the day's flow, and a thing taken back by mistake from its
  row in the equipment's list, after the message is gone too.
- A receipt says what was paid and for whom, and a family's statement whose each debt is.
- "Vadesi gelen" and "Gecikmiş" show that part of the debt beside the whole.
- The month's dues name the flats no dues were started in, and warn of dues three times last month's or more.
- A person put in a group without an enrolment is told of; the enrolment page comes with the person's group chosen.
- A flat's page shows the account of one who left with a debt. One who owes does not leave on the day they came.
- Where a lead heard of the business reads "Sorulmadı" until it is said, not "Telefon"; a lead's phone may be left out.
- Nobody is born after today.
- The cancellation says which days' fees it counts, and a paid month after the leaving reads "Ödendi, sonra iptal
  edildi", not "Ödendi".
- A person's account tab shows the payments of the one family account they are on; they were a page further.
- A new card has the role its kind of business calls its people by: a club's is "Sporcu", not "Üye" (`mainRole`).
- A pack of rights names both things it lacks at once, the number and the unit.
- A person written down by mistake is removed once the enrolment and the payment were taken back.
- A payment closes the debts whose day has come before the ones still to come.
- A till that holds less than what leaves it asks and goes on with a yes, on the expense's own form too; taking a mistake back is never stopped by it.
- A flat is not asked how many it holds; a room is.
- An account's statement opens with all of its movements; the days are chosen by the user (they were the last two months).
- The late charge is called by the program's word everywhere.
- The statement says once what is to be paid today and what is not due yet; it said both twice.
- The list to call is headed "Aranacak kişiler" and speaks of no appointment.
- A receipt says a person's name once for their debts that follow each other.
- A letter of no debt speaks of shares worked out later only for a flat, and a notice writes the IBAN in fours.
- Everyone on a board signs its minutes; three signed whatever their number was.
- The settings list the ready messages of the program's own modules only.
- A count, a lesson's minutes, the number of instalments and the limits of the rules keep what was typed: "-5" was saved
  as 5 and "1,5" as 15. What is no such number is marked and not saved.
- A child's card shows on its roll tab when they came and who took them home (`handover.history`); it said "Henüz
  gelmemiş" where the day's flow is used in place of lessons.
- The gate takes a name or a phone for one without a card, and a refusal is not counted among the day's entries.
- A lesson's title, hours and places follow a series put right, and the lessons to come take as many people as their
  group is given.
- A person who cannot be removed is told to be marked "Ayrıldı", the word their card has; it said "Pasif".

## [1.0.8] - 2026-12-28

### Fixed

- The books of resolutions are printed for every year that has a resolution, not this year's alone: on 1 January last
  year's could not be printed any more. With more than one year the press asks which, the newest first; with one it
  prints at once as before.
- How late one is from an hour on is said on Bugün as Günün akışı says it, "6 sa 29 dk geçti" and not "389 dakika
  geçti".

### Added

- `board.books`: the years each organ's book has a resolution of.

## [1.0.7] - 2026-12-28

### Fixed

- The choice above a flat's account asks "Malik ya da kiracı", and a flat nobody holds says that debts and payments show
  once an owner or a tenant is added: both said "hesabı", a word the screens keep for accounts of money.

## [1.0.6] - 2026-12-28

### Added

- "Dairelere aidat başlat" has a tick for every flat, all of them in at first: dues start in the ticked ones alone. The
  same window opens from a flat's page and from a resident's ("Aidat başlat") with their own flat ticked.
- `hasFlatDues`: whether dues are flats' alone (flats, and no group to enrol anyone in).
- "Yaklaşan bakım", a tab of Arıza ve bakım: the plans whose reminder day has come (`due`).
- The day's flow opens the day's log where the menu has no item for it (a study centre's homework), and prints today's
  boarding sheet of every service route at once.
- A flat's page has its people and its account as tabs ("Sakinler", "Hesap"): with an owner and a tenant one chooses whose
  account; what is owed is collected from its next step. Its "Borcu yoktur yazısı" looks at everyone who holds the flat
  and is refused with what each owes.
- A choice above the list: a building's flats by block, a club's people by branch (a person is of every branch they have
  a group in).
- The term `lateFee`: what a program calls the compensation of a late debt.

### Changed

- The budget is a tab of Kasa ve giderler, no longer behind "Diğer işlemler".
- A study centre's home page counts who did not come beside who is late; its missing papers stand in what waits. A
  club's and a gym's counts who is inside, today's lessons, the memberships about to end, late debts and missing papers.
- A phone, a day with its hour and an amount stay on one line in every table.
- The home page's main action is the program's own: "Giriş ekranı" where the program starts at the door, "Tahsil et"
  where dues are flats', "Varış al" where children come and no roll is taken, a new person where there is a door, else a
  new enrolment.
- A building's home page counts the month's collection, late debts, open faults and maintenance that is due. The month's
  collection is what is paid of the debts written this month, rounded down; "–" when none was.
- A nursery's home page counts who came, who did not, the classes whose log is not written and late debts; those who are
  late and the papers that are missing stand in what waits.
- `slots.homeTiles`: a sector's box gives how its count is read (`countOf`) and the screen it opens (`route`), and stands
  before the box of late debts.
- The box of faults counts the open ones, as the tab it opens does.

### Fixed

- A person renamed is called so wherever they live on: the staff's card (a trainer, a driver, who sees to a fault),
  the account of their family and of their flat, the legal file, the leads' report and the handover report. A merge of
  two cards and its taking back do the same, and so does a flat or a block renamed. Money still held is given back to
  the name of today, and an invoice not cut yet takes the name, the address, the tax number and office, the phone and
  the e-mail of the card that stays or of a card corrected; a value written on the draft by hand stays. An account
  named by hand keeps its name; what was cut or printed keeps the name of its day.
- An invoice at the rate 0 can be cut: it was refused for an exemption code no screen asked for. A service sold without
  VAT keeps its code ("KDV istisna kodu", shown while its rate is 0) and gives it to its lines; the lines that have none
  are asked for once, in the window that cuts the invoice or on the draft's page, where one line may also have a code of
  its own (`billing.invoice.exemption`). A return keeps the codes of its invoice.
- A flat or a room whose name is taken is refused at its name, and a block with flats in it says so in plain words.
- The choices above the budget and a flat's account end where the page does.

### Removed

- A building opens no enrolment screen and prints no enrolment form: its dues start in flats.

## [1.0.5] - 2026-12-28

### Fixed

- A group's place is called by the program's word for a place (`unit`) in the list, the form, the card and the files,
  not by a kind of place ("Derslik" beside a club's "Tesisler").
- Headings, notices, hints, refusals, reports and earnings texts that named a group, a lesson, a period, a level, one
  of the staff, a lead or a place in the engine's words say the program's ("Takıma ekle", "Sınıfı değiştir"). What is
  said before the kind of business is chosen (an undone step's name, a ready message, a printed heading) names none.
- The letter of who is enrolled is "Kayıt belgesi"; the ready texts of a cancelled lesson and of an enrolment that
  ends are "İptal bildirimi" and "Süre bitişi". A text the user wrote stays as it is.
- A person's card is printed only where people are marked at a desk or at the door (`hasCards`: the menu has the roll or
  the gate): "Kart bas", "Kaydedince kartını bas", the help and the output itself. A nursery and a building print none.
- A program that gives no certificates (`certificateKinds: []`) has no report of them and no word of them in its help
  either.

### Changed

- A sector that renames `group` also gives `group.dat` and `group.abl` ("sınıfa", "sınıftan"); the start stops without
  them.
- A sector without a word of its own for `unit` reads "Yer" at a group's place: one whose groups have classrooms gives
  `unit: 'Derslik'` with its forms (the nursery).
- A record's labels, hints and choices may hold a term: `{term:lesson} başına`.
- `REPORT_GROUPS` is `reportGroups(term)`: a heading of the reports is the program's word.

## [1.0.4] - 2026-12-27

### Fixed

- Every tab of the people (Aktif, Borçlu, Belgesi eksik, Ayrılan, Tümü) counts the same people: the business's own.
  Who is only a guardian and one of the staff are in none of them; the search and the page of whose they are open
  their cards. The boxes of Bugün count with the tab they open (`peopleOf`, `ownRoles`).
- A guardian or one of the staff who enrols or joins a group becomes one of the business's own people.
- In an Excel file of people and their parents, a row marked only "Veli" is a parent only.
- A person or an account that cannot be removed, and a number written on another card, are told in the program's own
  words (`PARTY_WORDS`).

## [1.0.3] - 2026-12-27

### Fixed

- "Sil" and an import's "Geri al" ask the same: who names the record. One of the staff with a group, a lesson, an
  absence, earnings, an entry of their account, a school service, a fault or a lead stays, and is told to be marked
  as left; so do a group with lessons, enrolments, people in line, matches or marks, a person with a lesson, a lead,
  a place in line, a log or a flat, and a place with lessons, meter readings or a seat in a meeting. What a removed
  record left behind holds nobody.
- The person's card behind one of the staff is not removed from the people's list.
- An enrolment removed, or taken back with its import, takes the place in the group and the rights it brought, and
  leaves the place the person had before it. One with an event, a refund, a level move or a certificate stays.
- In a file where one of the staff was removed before: the month's earnings are worked out and name them, lessons
  are planned for their group, and a card whose person was removed gets the name and phone back when it is saved.

## [1.0.2] - 2026-12-27

### Fixed

- No form writes what it has not read (app-kit 8.27.0, `reads`): saving waits for the reading the form is drawn
  from, and a reading that failed is said with "Yeniden dene" instead of looking like an empty list.
- What was read for the last choice is gone as soon as another is made: sizes in "Malzeme ver", the refund in "Kaydı
  iptal et", the price and the free places in "Yeni kayıt", stops, meters, lessons, invoices to collect, marks, the
  day's log and the columns of a bank or exam file. A confirmation given for one person or day is not another's.
- The person is found in "Malzeme ver", "Yolcu ekle", "Varış al", "Kurul üyesi ekle" and the squad's "Başka birini
  ekle": the lists were asked with a filter the record does not have, and always said "Bulunamadı.".
- "Yeni kayıt" asks whether the child is a staff member's only where the discount rule for it exists
  (`catalog.price.preview` answers `isTight`).

## [1.0.1] - 2026-12-27

### Fixed

- A report is listed only where its rows can be written: debts by flat, shared expenses and funds in a program
  of flats, rights left and freezes where lessons or entries are counted, entries and busy hours where a gate is kept.
- A program of flats has no lesson rights and no freezing: their tabs, columns, menu lines, fields of the service
  form, import and export columns, lines of Bugün and help are gone there.
- Meal words are said only where meals are logged; elsewhere the same money is "Devamsızlık iadesi" and "Günlük ücret".
- A club's reports say "antrenman" where the others say "ders".
- One badge in "Güncel borç" for an account that is partly late (app-kit 8.24.2).
- An account's statement on the screen opens with what was owed before its days, as the printed one does (app-kit 8.25.0).
- A day gone by reads as it did when it was over: an enrolment keeps what its last day, person, group and freezes
  were before each change (`past_json`), so "Aktif kayıt sayısı" and "Yeni kayıt ve ayrılan" no longer change when
  the journal is packed away, a flat's earlier owner keeps their own name, and a freeze taken back or a discount
  changed later is of its own day.
- An evaluation put right later stays in the days it was first given in.
- A month's earnings are shown at once in a big school: the lessons of the month are read together instead of each
  one's whole list (5.000 enrolments: from 50 seconds to a tenth of one).
- "Faturalar" with many invoices: its tabs, filters and orders are answered from the file instead of every
  invoice read one by one (domain-commercial-document 2.27.0).
- "Giderler" reads the expenses alone, not every movement of the till; the card total of "Gün sonu" reads no day
  before the last close.
- "Gün sonu" of a till that was never closed adds its years up once: the card total was read twice, and closing
  added the whole day up once more only to learn that it is closed.
- "İşlem günlüğü" also tells the entries packed out of the journal's table; days older than 90 were missing.
- "Geri al" after "Geldi" takes back all the arrival wrote, or none of it: the person is where they were (waited for,
  or "Gelmedi"), the lesson's mark goes with the right and the half day it took (domain-scheduling 1.7.0). A mark
  changed since, or a closed roll call, stays, and the message says so. A corrected hour is taken back the same way.
- "Geri al" after "Kayıp" puts a lead back on the stage it was on, and "Görüşüldü" taken back
  takes its talk with it (domain-opportunity 1.1.1).
- `/testing`: `read` keeps one connection open; a merge and its take-back are compared in half a second, not five.
- A button that writes or prints at once ("Geldi", "Binenleri kaydet", "Dökümü yazdır", "Makbuzu yazdır") says it is at work
  until the answer is here and takes no second press; so do the lines of the "…" menus, an account's statement, the
  earnings and a row of "Gün sonları" (app-kit 8.25.2, ui 4.26.1, domain-commission 1.6.2).

### Added

- "İndirim (%)" of a flat's dues: typed in "Dairelere aidat başlat" and changed in place on the flat's
  enrolment; 100 is "Muaf", for which nothing is written and the month's dues say so. What was charged stays.

### Changed

- "Ayın hakedişini hesapla" (domain-commission 1.6.1) and "Gün sonu" (domain-treasury 3.18.2) are one screen each.
- A flat's dues follow the price of their service from the next dues on, less the flat's own discount.
- `membershipReports` takes the program's `face` instead of its `term`; `hasFlats` is part of the main entry.

## [1.0.0] - 2026-12-26

### Added

- The engine's frame: its entries, the settings table, the shared operations (settings, first
  start, search, transfer, sample, reports, outputs), the program shell and the host.
- The cards and accounts of domain-party; a merge of two cards moves every row that names the one
  that goes, and a test proves it over the file's own tables (`auditPartyMerge`).
- People with their roles, guardians and siblings; family and flat accounts with the debt brought from before;
  staff, services, discounts, late rules; units with their owners and tenants over time; groups, levels and
  periods; papers, letters and message texts; import, export and reports of these.
- The kind of business chosen at the first start (`setup`), its words, menu and ready lists.
- The rules of price, payment plan, distribution, lateness, rights, freezing, refund, clash and gate as pure
  functions of the main entry.
- "Geri al" in the done message (`core.undo`), which reads the open screen again wherever the user is by then. It is offered for the file's last change alone,
  and not where a ledger row was written (a meter reading, a fault's step): every scenario ends by taking back what it offers. A closed period's groups change by no way.
- Enrolment: the wizard with its discounts and payment plan, the contract kept as it was printed, right packs,
  freezing, cancelling with the refund the law asks and its reversal.
- Lessons and their marks, makeups, the printed sheet and its return; leads with a trial lesson and the queue.
- The month's dues seen before they are written and taken back whole, late charges, payments with their
  receipts, invoices with their e-invoice file; the till, the day's end, expenses, deposits, the bank's file.
- Instructors' earnings; the gate with its visitors; the day's flow, logs and school service; report cards, levels and
  certificates; mock exams with their analysis; equipment, matches and squads; assemblies with their roll and book.
- Faults and maintenance, contracts of sponsors and firms, shares of an expense with its meters, the budget and funds;
  the closing of a period; late debts pursued at law; the report a manager hands over.
- "e-Fatura mükellefi" among an account's invoice details; a field no window writes is read-only or gone from its record
  (an account's phone and e-mail; an invoice's day, due day and note).
- A paper's number and first day are written on the person's Belgeler tab.
- What ran out by today ends before the first screen counts it, and with the sample.
- A sample record the business uses (its till, a group its own student joined) stays when the sample goes; balances
  are worked out again.
- With the sample goes what a night wrote for its people, and what is derived from it.
- A service's or a group's code, a period's name and a level's order that another record has are refused in a sentence.
- The paper of the receipt and the day end's report is chosen in Ayarlar › Cihazlar: a page or an 80 mm roll.
- A debt's own day stands beside it in the account's statement, which tells what is to be paid by today from the
  instalments of later days; Tahsil et offers what is due or near, not the whole plan.
- A sector's own pages in the sidebar (`slots.pages`), its tours and its help articles.
- A column of the day log read from the sector's own records (`LogKind.isReadOnly`, `hooks.logSources`).
- A sector's own operations (`channels`, their writes guarded by the license) and outputs (`outputNames`); its tables'
  rows follow a merged card and go with the sample.
- `hasConsentRecords`: the card has no plain "Fotoğraf izni var" where the sector keeps consents as records.
- What a sector's sample rows are whole with (`sampleParts`): a sample record the business uses stays with them.
- A sector's part under the day's log (`slots.logbook`), and the tab of the card a waiting line opens (`Waiting.tab`).
- Borçlar ve tahsilat names those an account pays for beside the payer, and finds the account by them; so does
  "Kimden" of a payment.
- `useDocuments`, `useSaid`, `useSave`, `saveCell`, `DayField` and `RecordChoice` for a sector's own screens.
- Guided tours of the program and of each main task.
- Seven kinds of records come in from a CSV or an Excel file and are taken back whole; imported expenses are
  reversed, for written money is never removed.
- A maintenance plan whose removal or change is taken back has its next day again, in the list and in the handover report.
- An invoice's printed line adds up: its unit price is without VAT, as its amount is.
- The people, the accounts, those who owe, the enrolments, the leads and the staff are found by a telephone however it is typed and
  by its last four digits; a flat by who owns it or lives in it today, their telephone too.
- Small lists and rules stand on the pages they belong to; Ayarlar is app-kit's closed list.
- At the door the keyboard walks past the page's last button without being brought back to the card's field.
- A paper looked at follows its record; a contract, a certificate, a meeting's minutes and a sharing's sheet are kept as
  they are once printed or saved as a PDF, a receipt, an invoice and a day's end when they are written.
- A large file says that the day is being prepared as soon as the window has its frame.
- Ayarlar › Belge seçenekleri: the logo, the phone, the signature boxes and a note, for what is issued from then on. A paper
  a customer signs, a letter, a meeting's papers and a receipt keep their signature boxes.
- What is typed by hand is changed in its table's cell, checked and saved as the record's form does; a computed value, an
  issued paper and written money say why they are not. What a row is called opens its page.
- A mock test already entered is changed in its cells (`exams.quickTest.save` with `id` and `version`), and the row of a
  school run and of the guidance list has the telephone its card keeps.
- The lines of an invoice are chosen without a VAT column; the total says what is without VAT and the VAT, as the issued
  invoice computes them (`InvoiceableLine.vat`).
- Nobody types a VAT rate to work: a service's is optional and stands under "Diğer bilgiler", then its revenue item's,
  then the company's in Ayarlar › Firma, which comes with
  the program's own (`vatPct2`, 20% by default). 0 is a rate of its own, for what is sold without VAT
  (`RevenueItemSeed.vatPct2`); the lists show no rate.
- The enrolment that brought a person to a group goes on with them to the next one: a cancellation ends that stay too,
  and a lesson there takes its right from it. Taking the cancellation back brings the stays as they were, the move
  still to come with them.
- A field that names one of the staff offers those who work here, in a form and in a cell; one who left keeps their name.
- The door shows the photo of who came: the last one kept under "Vesikalık fotoğraf" on their card.
- Days away of the staff (İzinler): the whole day or some hours. The lesson plan says who is away, and the lessons that
  leaves are given to someone else at once (`schedule.absence.*`).
- A lesson is said in the program's own word (Antrenman) in the refusals, the earnings and the help; a program without a
  page of lessons is not shown the texts about them.
- An invoice's total says the VAT rate by rate when its lines have several.
- A mock test of one topic is typed in its table: "Mini deneme ekle" opens an empty row, which is saved when it is left.
- The meals not eaten in somebody's last month are a credit on the account and its half days come a debt, once: written with
  the cancellation, or by the start of the day after the enrolment ran out. What stands written of an enrolment that ended
  never changes: a mark corrected later, or a cancellation that counts fewer days, writes the difference as a line of its
  own, and a cancellation taken back leaves the account as it was before it. A dues run settles the month before also for who
  is frozen all month, was charged ahead or pays by a plan.
- An invoice given by mistake is cancelled (`billing.invoice.cancel`): it stays listed, debts and payments stay as they
  are, and its charges can be invoiced again.
- The VAT rate stands in the closed part of a service's and a revenue item's form, with the rate an empty one takes.
- An expense sharing has no limit of 500: more are written as several runs together (`runs` in `allocation.run.post` and
  `allocation.run.reverse`), and the page says how many.
- A new enrolment is one screen: who, the group or service and the instalments, with the fee in sight; the T.C. no, the end,
  the first day of payment and the card wait in the closed "Diğer bilgiler".
- Tahsil et without an account open is one window: what is owed is filled in as soon as somebody is chosen.
  When all of it is on one other account (the family's) the window goes to that account and names it.
- Closing a roll writes whoever has no mark as come (`attendance.close` answers `came`); only who is away is marked. A
  lesson whose day has not come is not closed.
- A charge by hand without a description goes by its item's name.
- Two people excused from one lesson each get a makeup of their own; the second mark was refused.
- A paper whose file is not there yet is written down with its number and days. A kind of document says whether that is
  enough ("Numara ve tarih yeter", `ValueSeed.withoutFile`: a health report): both must
  be written, and the one left empty is named on Bugün, the person's page and the squad. A signed one is missing until
  its file is added.
- The "Belgesi eksik" tile of Bugün counts who its list shows; a paper that is only ending waits under Bekleyenler.
- A merge of two cards can be taken back ("Birleştirmeyi geri al" under Diğer işlemler of the card that stayed;
  `party.duplicates.merged`, `party.duplicates.unmerge`): the family accounts, enrolments, marks, rights, refunds and the
  sector's own rows go back to the card they came from. It is refused, with the reason, once the user, or the night's
  settling of missed days (money), wrote something new for the card that stayed. `mergeAndTakeBack` of the testing entry proves it over a program's own file.
- While the program is read-only no way opens a page that is a form (a day's end, a new enrolment, the month's dues, a
  late charge, a share, a fund's request, a sheet, a roll, a period's closing, an import): a help article's "Bu ekrana
  git" did. Why is said and the open screen stays.
- A report asked for a day or a period that is over says what it said then: who was enrolled, who joined and left,
  cancellations, discounts, entries at the door and the year's budget. What was cancelled, taken back, extended or
  revised since does not change it; what is written for an earlier day counts from that day.
- A day is the company's, not UTC's, where it is read from an instant: how long a lead waits, the day it was last
  talked to, the day a price was set and the day a meeting's call was sent. In the first three hours of a day it was
  the day before.
- Borçlular ve yaşlandırma says who owes today and asks for no day.
- A debt or a credit taken back or changed later, the debt brought from before too, is taken off on the day that happens and keeps its own day and due day: the
  charges and payments, the income and expense and the shared expenses of a month gone by say what they said.
  The account's statement shows both rows, the later one as "Geri alındı" with what it was.
- A payment or an expense taken back on a later day is seen on both: it came in on its own day and went out on that one, in
  the payments, the charges and payments, the income and expense and what came of the budget. One put right on the day it
  was written is on neither.
- A row whose cell was changed stays in the open tab, even when it belongs to another now ("Çalışıyor" unticked under
  Çalışan): a slip is put right where it was made. It is gone once the tab is left.
- `qa-screens.json` comes with the package: what the engine's own window tested in full, which `qaScopes` of @handijitcom/qa
  reads in its programs. The window types in every field, too.
- The enrolments on a person's page open by the service's name, and say that their rights and fee change on their page.
- What a till or a bank refuses is said without "hesap" (`TREASURY_WORDS`): that word is what a member owes.
- Requires @handijitcom/ui ^4.25.0, @handijitcom/app-kit ^8.22.3, @handijitcom/engine-kit ^2.28.0, @handijitcom/data ^2.20.0, @handijitcom/doc-template ^1.8.0, @handijitcom/document-theme ^1.9.0, @handijitcom/print ^1.6.0, @handijitcom/domain-party ^1.23.3, @handijitcom/domain-treasury ^3.16.0, @handijitcom/domain-asset ^1.4.0, @handijitcom/domain-commercial-document ^2.26.0, @handijitcom/domain-billing-schedule ^1.6.0, @handijitcom/domain-attachment ^2.0.0, @handijitcom/domain-product ^4.0.1, @handijitcom/domain-stock ^2.8.1, @handijitcom/domain-commission ^1.5.4, @handijitcom/domain-employee ^1.8.0, @handijitcom/domain-case-file ^1.1.1.

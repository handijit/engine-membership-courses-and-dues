import type { SampleScript } from "@handijitcom/engine-kit/sqlite";

type Row = { readonly id: string; readonly version: number };

/** `day` moved by whole days. */
const daysFrom = (day: string, count: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000)
    .toISOString()
    .slice(0, 10);
const kurus = (lira: number): number => lira * 100;

/** The host's sample: a small course and a building, so that no screen opens empty. */
export const SAMPLE: SampleScript = (call, { today }) => {
  const add = (channel: string, values: Record<string, unknown>): Row =>
    call<{ row: Row }>(`${channel}:save`, values).row;
  const income = call<{ rows: (Row & { name: string })[] }>(
    "catalog.revenue-item:list",
    { limit: 50 }
  ).rows.find(({ name }) => name === "Aidat") as Row;
  const settings = call<Record<string, { value: unknown }>>(
    "core.settings.get",
    { keys: ["setup.kind"] }
  );
  const isSite = settings["setup.kind"]?.value === "site";

  const person = (
    name: string,
    phone: string | null,
    role: string,
    more: Record<string, unknown> = {}
  ): Row =>
    add("party.contact", {
      name,
      ...(phone === null ? {} : { phone }),
      role_student: role === "student",
      [`role_${role}`]: true,
      ...more,
    });
  const bond = (
    contact: Row,
    related: Row,
    kind: string,
    isPrimary = false
  ): void => {
    call("party.link", {
      contact: contact.id,
      related: related.id,
      kind,
      isPrimary,
    });
  };
  const ownAccount = (contact: Row): string =>
    (
      call<{ id: string }[]>("party.accounts", { contact: contact.id })[0] as {
        id: string;
      }
    ).id;
  const owes = (account: string, lira: number, days: number): void => {
    call("party.openingDebt", {
      account,
      amount: kurus(lira),
      on: daysFrom(today, days),
    });
  };

  const rule = add("catalog.late-rule", {
    name: "Aylık %5",
    rate_pct2: 500,
    grace_days: 3,
  });
  add("catalog.revenue-item", {
    name: "Malzeme",
    vat_pct2: 2_000,
    late_rule: rule.id,
  });
  const service = (name: string, lira: number, more = {}): Row =>
    add("catalog.service", {
      name,
      kind: "dues",
      price: kurus(lira),
      vat_pct2: 1_000,
      revenue_item: income.id,
      billing_period: "monthly",
      ...more,
    });

  // The building: both kinds of business have it.
  const block = add("units.unit", { name: "A Blok", kind: "block" });
  const flat = (name: string, share: number, people = 3): Row =>
    add("units.unit", {
      name,
      kind: "apartment",
      parent: block.id,
      land_share: share,
      gross_m2: 1_100_000,
      people_count: people,
    });
  const [first, second] = [flat("1", 40), flat("2", 40)];
  const third = flat("3", 55, 0);
  const orhan = person("Orhan Çelik", "0532 700 10 01", "owner");
  const nermin = person("Nermin Aydın", "0533 700 10 02", "owner");
  const tolga = person("Tolga Er", "0535 700 10 03", "tenant");
  const hold = (
    unit: Row,
    role: string,
    contact: Row,
    days: number
  ): readonly { account: string; contact: string }[] =>
    call("units.owner.change", {
      unit: unit.id,
      role,
      contact: contact.id,
      on: daysFrom(today, days),
    });
  const [owner] = hold(first, "owner", orhan, -900);
  const ownerAccount = owner?.account;
  hold(second, "owner", nermin, -700);

  // The board met last month, one of its decisions still to be done; the next one is on its way.
  const meet = (values: Record<string, unknown>): Row =>
    add("board.meeting", {
      kind: "ordinary",
      time: "19:30",
      place: "Toplantı odası",
      agenda: [
        { item: "Açılış" },
        { item: "Bakım teklifleri" },
        { item: "Dilekler ve kapanış" },
      ],
      ...values,
    });
  const met = meet({ body: "board", date: daysFrom(today, -30) });
  for (const { id: contact } of [orhan, nermin])
    call("board.member.add", { meeting: met.id, contact });
  call("board.attendance", {
    meeting: met.id,
    marks: [orhan, nermin].map(({ id: key }) => ({ key, present: true })),
    isDone: true,
  });
  call("board.resolution.add", {
    meeting: met.id,
    text: "Yıllık bakım için üç firmadan teklif alınmasına karar verildi.",
    votesFor: 2,
    followUpOn: daysFrom(today, -2),
  });
  meet({ body: "general_assembly", date: daysFrom(today, 20) });

  // What broke: one waits, one is with a firm, one is done; and what is looked after on time.
  const kinds = call<{ rows: { id: string; label: string }[] }>(
    "facility.kind:list",
    { limit: 50 }
  ).rows;
  const fault = (unit: Row, kind: string, detail: string, reporter: Row): Row =>
    add("facility.request", {
      unit: unit.id,
      fault_kind: kinds.find(({ label }) => label === kind)?.id,
      detail,
      reporter: reporter.id,
    });
  fault(block, "Kapı ve otomatik", "Giriş kapısının kilidi takılıyor.", nermin);
  const called = fault(
    block,
    "Asansör",
    "Asansör iki kat arasında durdu.",
    orhan
  );
  call("facility.assign", { fault: called.id, vendor: "Yükseliş Asansör" });
  const mended = fault(
    second,
    "Su ve tesisat",
    "Mutfak gideri tıkalı.",
    nermin
  );
  call("facility.close", {
    fault: mended.id,
    workDone: "Gider borusu açıldı.",
  });
  if (isSite)
    add("contracts.contract", {
      partner: "Yükseliş Asansör",
      subject: "Asansör bakımı",
      starts_on: daysFrom(today, -345),
      ends_on: daysFrom(today, 20),
      amount: kurus(18_000),
      scope: "Ayda bir bakım\nArıza çağrısına iki saat içinde gelme",
    });
  add("facility.plan", {
    name: "Asansör bakımı",
    unit: block.id,
    months: 1,
    starts_on: daysFrom(today, -40),
  });
  const holders = hold(second, "tenant", tolga, -200);
  const tenancy = holders.find(({ contact }) => contact === tolga.id);
  if (!isSite && tenancy !== undefined) owes(tenancy.account, 2_400, -40);
  add("staff.employee", { name: "Hasan Koç", title: "Görevli" });

  // The money of both: what is paid out of the till and kept in the bank. Asking for the day opens
  // the first till (a payment needs one).
  call("treasury.session.read", {});
  const categories = call<{ rows: { id: string; name: string }[] }>(
    "treasury.category:list",
    { filters: { kind: ["expense"] }, limit: 50 }
  ).rows;
  const bank = add("treasury.account", {
    name: "Ziraat Bankası",
    kind: "bank",
    opening_balance: kurus(42_000),
  });
  const spend = (
    category: string,
    lira: number,
    days: number,
    of: string
  ): Row =>
    add("treasury.expense", {
      category: categories.find(({ name }) => name === category)?.id,
      account: bank.id,
      amount: kurus(lira),
      date: daysFrom(today, days),
      description: of,
    });

  if (isSite) {
    // Flats pay late compensation (KMK md. 20); a course asks for none.
    // An item of the sample's own: the business's ready-made ones stay as they were.
    const flatDues = add("catalog.revenue-item", {
      name: "Site aidatı",
      late_rule: rule.id,
    });
    const dues = service("Aylık aidat", 1_200, { revenue_item: flatDues.id });
    // Two months are written: the owner paid them, the tenant did not.
    const past = today.slice(0, 7);
    const before = daysFrom(`${past}-01`, -1).slice(0, 7);
    call("enrollment.units.enroll", {
      service: dues.id,
      startsOn: `${before}-01`,
    });
    for (const month of [before, past]) {
      const { token } = call<{ token: string }>("billing.run.preview", {
        month,
      });
      call("billing.run.post", { month, token, dueOn: `${month}-05` });
    }
    call("billing.collect", {
      account: ownerAccount,
      amount: kurus(2_400),
      method: "wire_transfer",
    });
    // The tenant's oldest late month is pursued at law.
    const late = call<{
      debts: { movement: string; isOverdue: boolean }[];
    }>("party.account.state", { account: tenancy?.account }).debts.find(
      ({ isOverdue }) => isOverdue
    );
    if (late !== undefined)
      call("billing.legal.open", {
        account: tenancy?.account,
        movements: [late.movement],
        reference: "2026/415",
        note: "Av. Ece Kaya, 0532 410 11 22",
      });
    // The third flat was sold not long ago: its dues begin with the next month.
    hold(third, "owner", person("Sevgi Arslan", null, "owner"), -10);

    // Expenses the dues do not cover: one is shared, one waits; the meters were read twice.
    const keys = call<{ rows: { id: string; name: string }[] }>(
      "allocation.key:list",
      { limit: 50 }
    ).rows;
    const keyOf = (name: string): string | undefined =>
      keys.find((key) => key.name === name)?.id;
    const flats = [first, second, third];
    for (const [days, values] of [
      [-33, [412, 388, 97]],
      [-3, [421, 402, 104]],
    ] as const)
      call("allocation.meter.enter", {
        kind: "water",
        on: daysFrom(today, days),
        rows: values.map((value, index) => ({
          unit: flats[index]?.id,
          value: value * 1000,
        })),
      });
    const shared = spend(
      "Elektrik, su, doğal gaz",
      2_700,
      -8,
      "Ortak elektrik"
    );
    const how = {
      expenses: [shared.id],
      key: keyOf("Arsa payına göre"),
      payer: "owner",
    };
    call("allocation.run.post", {
      ...how,
      token: call<{ token: string }>("allocation.run.preview", how).token,
      dueOn: daysFrom(today, 10),
    });
    spend("Elektrik, su, doğal gaz", 960, -2, "Su faturası");
    spend("Temizlik", 450, -3, "Merdiven temizliği");

    // A fund for the roof: asked of the owners in three months, one of them paid his first part.
    const roof = add("treasury.category", { name: "Çatı işleri" });
    const fund = add("fund.fund", {
      name: "Çatı yenileme",
      target: kurus(60_000),
      expense_items: [roof.id],
    });
    const levy = {
      fund: fund.id,
      amount: kurus(27_000),
      key: keyOf("Arsa payına göre"),
      payer: "owner",
    };
    call("fund.levy.post", {
      ...levy,
      token: call<{ token: string }>("fund.levy.preview", levy).token,
      dueOn: daysFrom(today, 5),
      months: 3,
    });
    call("allocation.budget.save", {
      year: today.slice(0, 4),
      items: [
        ["Elektrik, su, doğal gaz", 36_000],
        ["Temizlik", 9_600],
        ["Bakım ve onarım", 18_000],
      ].map(([name, lira]) => ({
        id: categories.find((each) => each.name === name)?.id,
        amount: kurus(lira as number),
      })),
    });
    const courier = add("gate.visitor", {
      name: "Serkan Uçar",
      unit: second.id,
      plate: "34 KRY 052",
      relation: "Kurye",
    });
    call("gate.visitor.leave", { visitor: courier.id });
    add("gate.visitor", {
      name: "Gül Çelik",
      unit: first.id,
      contact: orhan.id,
      relation: "Misafir",
    });
    return;
  }

  // The course: two periods, three levels, groups with their people.
  const branch = add("staff.skill", { name: "İngilizce" });
  const teacher = add("staff.employee", {
    name: "Elif Demir",
    title: "Eğitmen",
    phone: "0532 410 22 31",
    skills: [branch.id],
  });
  const room = add("units.unit", {
    name: "Derslik 1",
    kind: "classroom",
    capacity: 12,
  });
  const year = add("program.period", {
    name: "Güz dönemi",
    kind: "term",
    starts_on: daysFrom(today, -90),
    ends_on: daysFrom(today, 60),
  });
  const [a1, a2] = ["Başlangıç", "Orta"].map((name, index) =>
    add("program.level", {
      track: "İngilizce",
      order_no: index + 1,
      name,
      pass_score: 60,
    })
  ) as [Row, Row];
  const course = service("Hafta sonu İngilizce", 17_500, {
    kind: "term_course",
    billing_period: "installments",
    duration_days: 150,
    refund_regime: "meb",
  });
  const lessonPack = service("10 derslik birebir", 9_000, {
    kind: "entitlement_pack",
    billing_period: "once",
    entitlement_unit: "session",
    entitlement_amount: 10,
    expires_after_days: 120,
    windows: [
      { weekday: "6", starts_at: "09:00", ends_at: "18:00" },
      { weekday: "7", starts_at: "10:00", ends_at: "16:00" },
    ],
  });
  const trialPack = service("2 derslik tanışma", 1_200, {
    kind: "entitlement_pack",
    billing_period: "once",
    entitlement_unit: "session",
    entitlement_amount: 2,
  });
  const club = service("Konuşma kulübü", 900, {
    kind: "membership",
    duration_days: 30,
  });
  add("catalog.discount", {
    name: "Kardeş indirimi",
    rate_pct2: 1_000,
    when: "sibling",
  });
  const group = (name: string, level: Row, capacity: number): Row =>
    add("program.group", {
      name,
      period: year.id,
      service: course.id,
      skill: branch.id,
      level: level.id,
      instructor: teacher.id,
      room: room.id,
      capacity,
    });
  const saturday = group("Cumartesi sabah", a1, 3);
  const sunday = group("Pazar öğleden sonra", a2, 8);
  add("program.group", { name: "Yaz kampı", status: "planned", capacity: 20 });

  const fatma = person("Fatma Şahin", "0542 318 90 12", "guardian");
  const ada = person("Ada Şahin", null, "student", {
    person_no: "101",
    birth_date: "2015-04-12",
    school: "Atatürk İlkokulu",
    allergies: "Fıstık",
    photo_consent: true,
  });
  const can = person("Can Şahin", null, "student", {
    person_no: "102",
    birth_date: "2013-09-30",
  });
  const selin = person("Selin Arslan", "0536 902 11 74", "student", {
    person_no: "103",
    tax_number: "10000000146",
    address: "Moda Cad. No: 14 D: 3",
    district: "Kadıköy",
    city: "İstanbul",
    card_no: "100234",
  });
  // The same person written twice: the merge has a pair to show.
  person("Selin Arslan", "0312 902 11 74", "student");
  person("Mert Kılıç", "0544 611 20 20", "student", { status: "passive" });
  bond(ada, fatma, "guardian", true);
  bond(can, fatma, "guardian", true);
  const family = add("party.account", {
    name: "Şahin Ailesi",
    contact: fatma.id,
    members: [ada.id, can.id],
  });
  owes(family.id, 3_500, -25);
  owes(ownAccount(selin), 1_750, 0);
  const enroll = (member: Row, given: Record<string, unknown>): string =>
    call<{ enrollment: string }>("enrollment.wizard.submit", {
      person: { id: member.id },
      isSure: true,
      ...given,
    }).enrollment;
  for (const [member, to, days] of [
    [ada, saturday, -60],
    [can, sunday, -60],
    [selin, saturday, -30],
  ] as const)
    enroll(member, {
      service: course.id,
      group: to.id,
      startsOn: daysFrom(today, days),
      endsOn: daysFrom(today, 60),
      installments: 5,
    });
  // A pack of two lessons, and a stay that ends this week: both are to be asked to go on.
  const deniz = person("Deniz Aksoy", "0532 555 14 20", "student", {
    person_no: "104",
  });
  bond(
    deniz,
    person("Hülya Aksoy", "0532 555 14 21", "guardian"),
    "guardian",
    true
  );
  enroll(deniz, { service: lessonPack.id, startsOn: daysFrom(today, -20) });
  enroll(selin, { service: trialPack.id, startsOn: daysFrom(today, -5) });
  enroll(deniz, {
    service: club.id,
    startsOn: daysFrom(today, -26),
    endsOn: daysFrom(today, 4),
  });

  // A summer term that is over and waits to be closed.
  const summer = add("program.period", {
    name: "Yaz dönemi",
    kind: "term",
    starts_on: daysFrom(today, -190),
    ends_on: daysFrom(today, -100),
  });
  const evening = add("program.group", {
    name: "Başlangıç akşam",
    period: summer.id,
    skill: branch.id,
    level: a1.id,
    instructor: teacher.id,
    capacity: 10,
  });
  for (const { id } of [can, deniz])
    call("program.member.move", {
      contact: id,
      to: evening.id,
      on: daysFrom(today, -180),
    });

  // The lessons: past ones closed but the last, one today, the rest ahead.
  for (const [of, weekday, startsAt] of [
    [saturday, 6, "10:00"],
    [sunday, 7, "14:00"],
  ] as const)
    call("schedule.series.create", {
      group: of.id,
      slots: [{ weekday, startsAt, duration: 90 }],
      from: daysFrom(today, -21),
      until: daysFrom(today, 42),
    });
  call("schedule.session.save", {
    group: saturday.id,
    startsAt: `${today}T17:00`,
    duration: 60,
    reason: "Ek ders",
  });
  const held = call<{ rows: { id: string }[] }>("attendance.sessions", {
    view: "unclosed",
    limit: 50,
  }).rows;
  for (const [index, { id }] of held.entries()) {
    if (index === 0) continue;
    const [one] = call<{ people: { contact: string }[] }>("attendance.list", {
      session: id,
    }).people;
    if (index === 1 && one !== undefined)
      call("attendance.mark", {
        session: id,
        contact: one.contact,
        status: "excused",
      });
    call("attendance.markAll", { session: id });
    call("attendance.close", { session: id });
  }

  // The teacher is paid by the lesson; the month is counted, not approved.
  add("commission.rule", {
    name: "Ders ücreti",
    method: "per_session",
    amount: kurus(900),
  });
  const month = today.slice(0, 7);
  call("commission.period.compute", {
    startsOn: `${month}-01`,
    endsOn: daysFrom(`${daysFrom(`${month}-01`, 31).slice(0, 7)}-01`, -1),
  });

  // Those who asked, and one who waits for a place in the full group.
  const asks = (name: string, phone: string, source: string): Row =>
    add("leads.opportunity", { name, phone, source, service: course.id });
  asks("Burak Yıldız", "0533 222 41 10", "walk_in");
  const zeynep = asks("Zeynep Acar", "0541 333 52 20", "referral");
  call("leads.advance", { lead: zeynep.id, stage: "contacted" });
  const gone = asks("Kerem Tunç", "0505 444 63 30", "social");
  call("leads.advance", {
    lead: gone.id,
    stage: "lost",
    lostReason: "price",
  });
  add("leads.queue", {
    contact: deniz.id,
    group: saturday.id,
    requested_on: today,
    priority: 0,
  });

  // The end of the level: three criteria, one marked and given their paper.
  const card = add("assessment.template", {
    name: "Kur sonu karnesi",
    criteria: [
      { label: "Okuma ve anlama", section: "Dil becerileri", weight: 2 },
      { label: "Yazma", section: "Dil becerileri", weight: 1 },
      { label: "Konuşma", section: "Dil becerileri", weight: 1 },
      { label: "Derse katılım", section: "Tutum", weight: 1 },
    ],
    pass_pct2: 6000,
    levels: [
      { from: 0, label: "Geliştirilmeli" },
      { from: 60, label: "İyi" },
      { from: 85, label: "Çok iyi" },
    ],
  });
  call("assessment.enter", {
    template: card.id,
    group: saturday.id,
    period: year.id,
    rows: [
      {
        contact: ada.id,
        scores: { k1: 85, k2: 70, k3: 90, k4: 95 },
        comment: "Konuşurken çekinmiyor; yazarken acele ediyor.",
      },
      { contact: selin.id, scores: { k1: 60, k2: 45, k3: 55, k4: 70 } },
    ],
  });

  // Two mock exams of one publisher: a gap in one topic, and one whose net fell.
  const mocks = [
    { name: "TYT Deneme 1", held_on: daysFrom(today, -21) },
    { name: "TYT Deneme 2", held_on: daysFrom(today, -3) },
  ].map((mock) =>
    add("exams.exam", {
      ...mock,
      exam_type: "TYT",
      publisher: "Deniz Yayınları",
      wrong_per_right: 4,
      choice_count: 5,
      sections: [
        { label: "Türkçe", question_count: 10 },
        { label: "Matematik", question_count: 10 },
      ],
      booklets: [{ code: "A", key: "ABCDEABCDEEDCBAEDCBA", order: null }],
    })
  );
  const marks = [
    ["ABCDEABCDEEDCBAEDCBA", "ABCDEABC  EDCB   CBA"],
    ["ABCDEABCDAEDCBAED   ", "ABCDEABCDEEDCBAEDC  "],
    ["ABCDEABCDEEDCBA     ", "ABCDEAB   EDC       "],
    ["ABCDEABCDEEDABAEACBA", "ABCDEABCDEEDCAAEACBA"],
  ] as const;
  mocks.forEach((mock, at) => {
    call("exams.questions.save", {
      exam: mock.id,
      version: mock.version,
      changes: [
        ...[0, 1, 2, 3].map((index) => ({ index, topic: "Paragraf" })),
        ...[10, 11, 12, 13].map((index) => ({ index, topic: "Sayılar" })),
        ...[15, 16, 17].map((index) => ({ index, topic: "Problemler" })),
        ...[18, 19].map((index) => ({ index, topic: "Olasılık" })),
      ],
    });
    call("exams.import", {
      exam: mock.id,
      rows: [
        ["Öğrenci No", "Adı Soyadı", "Kitapçık", "Cevaplar"],
        ...marks.map((row, place) => [
          String(101 + place),
          "",
          "A",
          row[at] as string,
        ]),
      ],
    });
  });

  // After-school care: one is here, one was fetched, two are waited for on a weekday.
  const care = add("program.group", {
    name: "Etüt",
    kind: "study",
    arrives_at: "13:30",
  });
  for (const child of [ada, can, selin, deniz])
    call("program.member.move", {
      contact: child.id,
      from: null,
      to: care.id,
      on: daysFrom(today, -30),
      reason: "Etüt kaydı",
      isSure: true,
    });
  for (const child of [ada, can])
    call("handover.arrive", { contact: child.id });
  call("handover.pickup", { contact: can.id, by: fatma.id });

  call("logbook.enterForGroup", {
    group: care.id,
    day: today,
    entries: [
      { contact: ada.id, kind: "meal", text: "hepsini yedi" },
      { contact: ada.id, kind: "homework", text: "matematik bitti" },
      { contact: can.id, kind: "homework", text: "okuma yarım kaldı" },
    ],
  });

  // The school service: one gets off on the way back, one is fetched today.
  const driver = add("staff.employee", {
    name: "Hasan Kaya",
    title: "Şoför",
    phone: "0533 111 22 33",
  });
  const van = add("routes.route", {
    name: "Moda servisi",
    vehicle: "34 HD 2026",
    driver: driver.id,
    capacity: 16,
    stops: [
      { name: "Moda İskelesi", outbound: "07:40", return: "18:30" },
      { name: "Kadıköy Rıhtım", outbound: "07:55", return: "18:15" },
      { name: "Kurs", outbound: "08:20", return: "18:00" },
    ],
  });
  const [pier, quay] = call<{ id: string }[]>("routes.stops", {
    route: van.id,
  }) as [{ id: string }, { id: string }];
  for (const [child, stop] of [
    [ada, pier],
    [can, pier],
    [selin, quay],
  ] as const)
    call("routes.passenger.set", {
      route: van.id,
      contact: child.id,
      outbound: stop.id,
      return: stop.id,
      days: [1, 2, 3, 4, 5, 6, 7],
    });
  if (
    call<{ closed: string | null }>("routes.day", { route: van.id, day: today })
      .closed === null
  )
    call("routes.change", {
      contact: can.id,
      day: today,
      run: "return",
      kind: "parent_pickup",
    });

  // The cards of two at the door: one is in, the other has no membership.
  person("Emre Uslu", "0530 218 44 09", "student", { card_no: "100235" });
  for (const code of ["100234", "100235"]) call("gate.enter", { code });

  // Two sponsors: one pays in months, the other's contract is ending.
  const shirts = add("contracts.contract", {
    partner: "Marmara Un",
    subject: "Forma sponsorluğu",
    starts_on: daysFrom(today, -30),
    ends_on: daysFrom(today, 335),
    amount: kurus(60_000),
    scope: "Forma göğsünde logo\nSahada iki pankart\nBroşürde tam sayfa",
  });
  call("contracts.accrue", {
    contract: shirts.id,
    amount: kurus(60_000),
    dueOn: daysFrom(today, 10),
    months: 4,
  });
  add("contracts.contract", {
    partner: "Deniz Kırtasiye",
    subject: "Turnuva desteği",
    starts_on: daysFrom(today, -350),
    ends_on: daysFrom(today, 15),
    amount: kurus(12_000),
  });

  // A match away next week: its squad, two answers and the bus; one played last week.
  const match = add("match.match", {
    opponent: "Yıldız Spor",
    group: care.id,
    date: daysFrom(today, 5),
    time: "14:00",
    venue: "Kartal Spor Salonu",
    away: true,
    budget: kurus(6_000),
    status: "planned",
  });
  add("match.match", {
    opponent: "Sahil Gençlik",
    group: care.id,
    date: daysFrom(today, -8),
    time: "11:00",
    venue: "Moda Spor Salonu",
    away: false,
    status: "played",
    result: "2-1",
  });
  call("match.squad.save", {
    match: match.id,
    players: [
      { contact: ada.id },
      { contact: can.id, role: "reserve" },
      { contact: deniz.id },
    ],
  });
  call("match.answer", { match: match.id, contact: ada.id, answer: "yes" });
  call("match.answer", { match: match.id, contact: can.id, answer: "maybe" });

  // The shirts by size, two handed out; one is with a child who holds a bag too.
  const shirt = add("equipment.item", {
    name: "Forma",
    sizes: [
      { size: "S", stock: 6 },
      { size: "M", stock: 4 },
      { size: "L", stock: 2 },
    ],
  });
  const bag = add("equipment.item", {
    name: "Çanta",
    sizes: [{ size: "Tek beden", stock: 5 }],
  });
  const [small, medium] = call<{ id: string }[]>("equipment.sizes", {
    item: shirt.id,
  }) as [{ id: string }, { id: string }];
  const [only] = call<{ id: string }[]>("equipment.sizes", {
    item: bag.id,
  }) as [{ id: string }];
  call("equipment.issue", {
    day: daysFrom(today, -20),
    rows: [
      { contact: ada.id, variant: small.id, qty: 2 },
      { contact: can.id, variant: medium.id },
      { contact: ada.id, variant: only.id },
    ],
  });

  // A payment and a deposit in the till, two expenses from the bank.
  call("billing.collect", {
    account: ownAccount(deniz),
    amount: kurus(4_000),
    method: "cash",
  });
  call("treasury.deposit.receive", {
    account: ownAccount(selin),
    amount: kurus(500),
    method: "cash",
    note: "Kitap seti",
  });
  spend("Kırtasiye ve malzeme", 850, 0, "Kırtasiye");
  spend("Temizlik", 320, -2, "Temizlik malzemesi");
  call("messaging.task.add", {
    title: "Deneme sınavı sonucunu konuş",
    dueDate: today,
    contact: ada.id,
  });
};

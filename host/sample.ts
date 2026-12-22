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
  const income = call<{ rows: { id: string; name: string }[] }>(
    "catalog.revenue-item:list",
    { limit: 50 }
  ).rows.find(({ name }) => name === "Aidat") as { id: string };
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
  const flat = (name: string, share: number): Row =>
    add("units.unit", {
      name,
      kind: "apartment",
      parent: block.id,
      land_share: share,
      gross_m2: 1_100_000,
      people_count: 3,
    });
  const [first, second] = [flat("1", 40), flat("2", 40)];
  flat("3", 55);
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
  hold(first, "owner", orhan, -900);
  hold(second, "owner", nermin, -700);
  const holders = hold(second, "tenant", tolga, -200);
  const tenancy = holders.find(({ contact }) => contact === tolga.id);
  if (tenancy !== undefined) owes(tenancy.account, 2_400, -40);
  add("staff.employee", { name: "Hasan Koç", title: "Görevli" });

  if (isSite) {
    service("Aylık aidat", 1_200);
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
  const course = service("Hafta sonu İngilizce", 3_500, {
    kind: "term_course",
    duration_days: 150,
    refund_regime: "meb",
  });
  service("10 derslik birebir", 9_000, {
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
    birth_date: "2015-04-12",
    school: "Atatürk İlkokulu",
    allergies: "Fıstık",
    photo_consent: true,
  });
  const can = person("Can Şahin", null, "student", {
    birth_date: "2013-09-30",
  });
  const selin = person("Selin Arslan", "0536 902 11 74", "student");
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
  for (const [member, to, days] of [
    [ada, saturday, -60],
    [can, sunday, -60],
    [selin, saturday, -30],
  ] as const)
    call("program.member.move", {
      contact: member.id,
      to: to.id,
      on: daysFrom(today, days),
      isSure: true,
    });
  call("messaging.task.add", {
    title: "Deneme sınavı sonucunu konuş",
    dueDate: today,
    contact: ada.id,
  });
};

import { expect, it } from "vitest";

import { openClub, TODAY } from "../support/club";
import type { Club, Row } from "../support/club";

type Tiles = {
  readonly waiting: readonly {
    id: string;
    text: string;
    enrollments?: string;
  }[];
};

const pack = (club: Club, values: Record<string, unknown> = {}): Row =>
  club.add("catalog.service", {
    name: "10 giriş",
    kind: "entitlement_pack",
    price: 100_000,
    revenue_item: club.page("catalog.revenue-item").rows[0]?.id,
    billing_period: "once",
    entitlement_unit: "entry",
    entitlement_amount: 10,
    duration_days: 30,
    ...values,
  });
const enrol = (
  club: Club,
  name: string,
  service: string,
  startsOn = TODAY
): { enrollment: string; contact: string } =>
  club.call("enrollment.wizard.submit", {
    person: { name },
    service,
    startsOn,
  });
const names = (club: Club, filter: string): unknown[] =>
  club
    .page("enrollment.enrollment", { filters: { [filter]: true } })
    .rows.map((row) => row["contact_name"]);
const waiting = (club: Club) =>
  club
    .call<Tiles>("dashboard.tiles")
    .waiting.map(({ text, enrollments }) => [text, enrollments]);

it("asks to renew who ends within the week or has few rights left, until they are renewed", () => {
  const club = openClub();
  const monthly = pack(club);
  const few = pack(club, { name: "2 giriş", entitlement_amount: 2 });
  // Thirty days from 27 November end on 26 December, four days from now.
  const old = enrol(club, "Ada", String(monthly.id), "2026-11-27");
  enrol(club, "Can", String(monthly.id));
  enrol(club, "Ece", String(few.id));
  expect(names(club, "ending")).toEqual(["Ada"]);
  expect(names(club, "low")).toEqual(["Ece"]);
  expect(waiting(club)).toEqual([
    ["1 kaydın bitmesine bir haftadan az kaldı", "ending"],
    ["1 kaydın hakkı azaldı", "low"],
  ]);
  club.call("enrollment.renew", {
    enrollments: [old.enrollment],
    startsOn: "2026-12-27",
  });
  expect(names(club, "ending")).toEqual([]);
});

it("ends at night what is over: rights left burn once, a freeze past its day closes", () => {
  let now = Date.parse(`${TODAY}T09:00:00Z`);
  const club = openClub({ now: () => now });
  const service = pack(club, { freeze_allowance_days: 10 });
  const { enrollment } = enrol(club, "Ada", String(service.id));
  club.call("enrollment.freeze", {
    enrollment,
    startsOn: TODAY,
    endsOn: "2026-12-24",
    reason: "Tatil",
  });
  expect(club.call("enrollment.expire")).toMatchObject({
    freezes: 0,
    rights: 0,
  });
  now = Date.parse("2026-12-26T09:00:00Z");
  expect(club.call("enrollment.expire")).toMatchObject({
    freezes: 1,
    rights: 0,
  });
  now = Date.parse("2027-03-01T09:00:00Z");
  expect(club.call("enrollment.expire")).toMatchObject({
    freezes: 0,
    rights: 1,
  });
  expect(club.call("enrollment.expire")).toMatchObject({
    freezes: 0,
    rights: 0,
  });
});

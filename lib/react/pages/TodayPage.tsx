import { formatDay } from "@handijitcom/app-kit";
import {
  loadTiles,
  useLoad,
  useSeen,
} from "@handijitcom/app-kit/program-react";
import { HomePage, StartChecklist } from "@handijitcom/app-kit/react";
import type { HomeListItem } from "@handijitcom/app-kit/react";
import { COMPANY_CHANNELS } from "@handijitcom/engine-kit";
import { activePeople } from "@handijitcom/engine-membership-courses-and-dues";
import { formatMoney } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { NewPersonDialog } from "../dialogs/person";
import {
  attempt,
  today,
  useEngine,
  useSaid,
  useScreenNavigation,
} from "../kit";
import type { Page } from "../kit";
import type { Route } from "../routes";
import { useSlots } from "../slots";

/** `dashboard.tiles`. */
type Tiles = {
  readonly day: string;
  readonly people: number;
  readonly groups: number;
  readonly receivables: {
    readonly amount: number;
    readonly count: number;
    readonly overdue: { readonly amount: number; readonly count: number };
  };
  readonly tasks: number;
  readonly waiting: readonly {
    readonly id: string;
    readonly text: string;
    readonly detail: string;
    readonly contact: string | null;
    readonly tab?: string;
    readonly lesson?: string;
    readonly lead?: string;
    readonly queue?: string;
    readonly isLate?: true;
    readonly enrollments?: "ending" | "low";
    readonly isResolution?: true;
    readonly isMaintenance?: true;
    readonly contract?: string;
    readonly period?: string;
  }[];
};
type Debtor = {
  readonly id: string;
  readonly accountId: string;
  readonly contactId: string;
  readonly name: string;
  readonly balance: number;
  readonly overdueDays: number;
};
type Lacking = {
  readonly contact: string;
  readonly name: string;
  readonly missing: readonly string[];
  readonly ending: readonly {
    readonly label: string;
    readonly expiresOn: string;
    readonly isOver: boolean;
  }[];
};
type Task = {
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly dueDate: string | null;
  readonly target: { readonly id: string } | null;
  readonly person: string | null;
};

/** What a waiting line opens. */
const routeOf = (row: Tiles["waiting"][number]): Route =>
  row.lesson !== undefined
    ? { view: "lesson", id: row.lesson }
    : row.lead !== undefined
      ? { view: "leads" }
      : row.queue !== undefined
        ? { view: "leads", tab: "queue" }
        : row.isLate === true
          ? { view: "flow", tab: "late" }
          : row.enrollments !== undefined
            ? { view: "enrollments", tab: row.enrollments }
            : row.isResolution === true
              ? { view: "meetings", tab: "resolutions" }
              : row.isMaintenance === true
                ? { view: "facility", tab: "plans" }
                : row.contract !== undefined
                  ? { view: "contract", id: row.contract }
                  : row.period !== undefined
                    ? { view: "term", period: row.period }
                    : row.contact !== null
                      ? {
                          view: "person",
                          id: row.contact,
                          ...(row.tab === undefined ? {} : { tab: row.tab }),
                        }
                      : { view: "bank" };

/** How many of each kind stand in the waiting list. */
const WAITING = 4;

const lackText = ({ missing, ending }: Lacking): string =>
  [
    ...missing.map((label) => `${label} yok`),
    ...ending.map(({ label, expiresOn, isOver }) =>
      isOver
        ? `${label} süresi ${formatDay(expiresOn)} günü bitti`
        : `${label} ${formatDay(expiresOn)} günü bitiyor`
    ),
  ].join(" · ");

/** Bugün: what is to be done today, whose papers and payments wait, and the one main action. */
const TodayPage = (): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const said = useSaid();
  const navigation = useScreenNavigation();
  const slots = useSlots();
  // Six boxes stand side by side: of those that say who is here, one is drawn.
  const hasFlow = profile.menu.includes("flow");
  const hasRoll = profile.menu.includes("attendance");
  const hasLog = profile.menu.includes("logbook") && !hasRoll;
  const hasFaults = profile.menu.includes("requests");
  const hasGate = profile.menu.includes("gate") && !hasFlow;
  const checklistSeen = useSeen("checklist");
  const [isAdding, setAdding] = useState(false);
  const load = useLoad(
    () =>
      loadTiles({
        tiles: () => call<Tiles>("dashboard.tiles"),
        tasks: () =>
          call<{ items: readonly Task[] }>("messaging.task.list", {
            dueBefore: tomorrow(),
            limit: WAITING,
          }),
        lacking: () =>
          call<Page<Lacking>>("attachments.missing", { limit: WAITING }),
        // The tile counts what its list shows; a paper that is only ending waits below.
        missing: () =>
          call<Page>("party.contact:list", {
            filters: { missing: true, status: ["active"] },
            limit: 1,
          }),
        late: () =>
          call<Page<Debtor>>("party.account.debtors", {
            overdue: true,
            limit: WAITING,
          }),
        lessons: () =>
          hasRoll
            ? call<Page>("attendance.sessions", { view: "today", limit: 1 })
            : Promise.resolve(null),
        unclosed: () =>
          hasRoll
            ? call<Page>("attendance.sessions", { view: "unclosed", limit: 1 })
            : Promise.resolve(null),
        logs: () =>
          hasLog
            ? call<readonly { people: number; written: number }[]>(
                "logbook.groups",
                { day: today() }
              )
            : Promise.resolve(null),
        arrived: () =>
          hasFlow
            ? call<Page>("handover.day", { view: "arrived", limit: 1 })
            : Promise.resolve(null),
        delayed: () =>
          hasFlow
            ? call<Page>("handover.day", { view: "late", limit: 1 })
            : Promise.resolve(null),
        inside: () =>
          hasGate
            ? call<readonly unknown[]>("gate.inside")
            : Promise.resolve(null),
        faults: () =>
          hasFaults
            ? call<Page>("facility.request:list", {
                filters: { status: ["open", "assigned"] },
                limit: 1,
              })
            : Promise.resolve(null),
        services: () => call<Page>("catalog.service:list", { limit: 1 }),
        staff: () => call<Page>("staff.employee:list", { limit: 1 }),
        everyone: () =>
          call<Page>("party.contact:list", {
            filters: activePeople(profile.roles),
            limit: 1,
          }),
        company: () =>
          call<{ address: string | null; phone: string | null }>(
            COMPANY_CHANNELS.get
          ),
      }),
    []
  );
  const data = load.data;
  const tiles = data?.tiles ?? null;
  const toPerson = (id: string, tab?: string) => (): void =>
    navigation.navigate({
      view: "person",
      id,
      ...(tab === undefined ? {} : { tab }),
    });
  const waiting: HomeListItem[] = [
    ...(data?.tasks?.items ?? []).map((task): HomeListItem => {
      const target = task.target;
      return {
        id: task.id,
        title: task.title,
        meta: [
          task.person,
          task.dueDate === null ? null : formatDay(task.dueDate),
        ]
          .filter(Boolean)
          .join(" · "),
        status: { label: "Hatırlatma", tone: "info" },
        onOpen: target === null ? () => undefined : toPerson(target.id),
        action: {
          label: "Yapıldı",
          isWrite: true,
          onClick: () =>
            void attempt(async () => {
              await call("messaging.task.complete", {
                id: task.id,
                version: task.version,
              });
              load.reload();
              await said("Hatırlatma kapatıldı.", load.reload);
            }),
        },
      };
    }),
    ...(data?.late?.rows ?? []).map((row): HomeListItem => ({
      id: row.accountId,
      title: row.name,
      meta: `${formatMoney(row.balance)} borç · ${String(row.overdueDays)} gün gecikti`,
      status: { label: "Gecikmiş", tone: "danger" },
      onOpen: toPerson(row.contactId, "account"),
    })),
    ...(data?.lacking?.rows ?? []).map((row): HomeListItem => ({
      id: `${row.contact} documents`,
      title: row.name,
      meta: lackText(row),
      status: { label: "Belge", tone: "warning" },
      onOpen: toPerson(row.contact, "documents"),
    })),
    ...(tiles?.waiting ?? []).map((row): HomeListItem => ({
      id: row.id,
      title: row.text,
      meta: row.detail,
      onOpen: () => navigation.navigate(routeOf(row)),
    })),
  ];
  const checklist = [
    {
      id: "company",
      label: `${term("company")} bilgilerini girin`,
      hint: "Yazılarda ve belgelerde adınız, adresiniz yazar.",
      isDone: data?.company?.address != null || data?.company?.phone != null,
      onSelect: () =>
        navigation.navigate({ view: "settings", section: "company" }),
    },
    {
      id: "services",
      label: `${term("service")} ve fiyat ekleyin`,
      hint: `Menüde ${term("service.plural")}.`,
      isDone: (data?.services?.total ?? 0) > 0,
      onSelect: () => navigation.navigate({ view: "services" }),
    },
    {
      id: "staff",
      label: `${term("staff")} ekleyin`,
      hint: `Menüde ${term("staff.plural")}.`,
      isDone: (data?.staff?.total ?? 0) > 0,
      onSelect: () => navigation.navigate({ view: "staff" }),
    },
    {
      id: "people",
      label: `İlk ${lower("person.acc")} ekleyin`,
      hint: "Excel listeniz varsa Ayarlar › İçe ve dışa aktarma'dan alın.",
      isDone: (data?.everyone?.total ?? 0) > 0,
      onSelect: () => setAdding(true),
    },
  ];
  const isStarting =
    data !== null &&
    checklistSeen.isSeen === false &&
    checklist.some((item) => !item.isDone);
  return (
    <>
      <HomePage
        {...(tiles === null ? {} : { subtitle: formatDay(tiles.day) })}
        primaryAction={{
          label: `Yeni ${lower("enrollment")}`,
          isWrite: true,
          onClick: () => navigation.navigate({ view: "enroll" }),
        }}
        tiles={[
          {
            id: "people",
            label: `Aktif ${lower("person")}`,
            count: tiles?.people ?? 0,
            tone: "info",
            onOpen: () =>
              navigation.navigate({ view: "people", tab: "active" }),
          },
          ...(hasGate
            ? [
                {
                  id: "inside",
                  label: `İçerideki ${lower("person")}`,
                  count: data?.inside?.length ?? 0,
                  tone: "info" as const,
                  onOpen: () => navigation.navigate({ view: "gate" }),
                },
              ]
            : []),
          ...(hasFlow
            ? [
                ...(hasRoll
                  ? []
                  : [
                      {
                        id: "arrived",
                        label: "Gelen",
                        count: data?.arrived?.total ?? 0,
                        tone: "info" as const,
                        onOpen: () =>
                          navigation.navigate({ view: "flow", tab: "arrived" }),
                      },
                    ]),
                {
                  id: "delayed",
                  label: "Geç kalan",
                  count: data?.delayed?.total ?? 0,
                  tone: "danger" as const,
                  onOpen: () =>
                    navigation.navigate({ view: "flow", tab: "late" }),
                },
              ]
            : []),
          ...(hasRoll
            ? [
                {
                  id: "lessons",
                  label: `Bugünkü ${lower("lesson")}`,
                  count: data?.lessons?.total ?? 0,
                  tone: "info" as const,
                  onOpen: () => navigation.navigate({ view: "attendance" }),
                },
                {
                  id: "unclosed",
                  label: "Kapanmamış yoklama",
                  count: data?.unclosed?.total ?? 0,
                  tone: "warning" as const,
                  onOpen: () =>
                    navigation.navigate({
                      view: "attendance",
                      tab: "unclosed",
                    }),
                },
              ]
            : []),
          ...(hasLog
            ? [
                {
                  id: "unwritten",
                  label: `Günlüğü eksik ${lower("group")}`,
                  count: (data?.logs ?? []).filter(
                    ({ people, written }) => written < people
                  ).length,
                  tone: "warning" as const,
                  onOpen: () => navigation.navigate({ view: "logbook" }),
                },
              ]
            : []),
          {
            id: "late",
            label: "Gecikmiş borç",
            count: tiles?.receivables.overdue.count ?? 0,
            tone: "danger",
            onOpen: () => navigation.navigate({ view: "dues", tab: "overdue" }),
          },
          {
            id: "missing",
            label: "Belgesi eksik",
            count: data?.missing?.total ?? 0,
            tone: "warning",
            onOpen: () =>
              navigation.navigate({ view: "people", tab: "missing" }),
          },
          ...(hasFaults
            ? [
                {
                  id: "faults",
                  label: `Kapanmamış ${lower("fault")}`,
                  count: data?.faults?.total ?? 0,
                  tone: "warning" as const,
                  onOpen: () => navigation.navigate({ view: "facility" }),
                },
              ]
            : []),
          ...(slots.homeTiles ?? []),
        ]}
        nextUp={waiting}
        nextUpTitle="Bekleyenler"
        emptyNextUp={{
          text: "Bekleyen iş yok.",
          tip: "Hatırlatmalar, gecikmiş borçlar ve süresi biten belgeler burada görünür.",
        }}
        {...(isStarting
          ? {
              checklist: (
                <StartChecklist
                  items={checklist}
                  onDismiss={() => void checklistSeen.markSeen()}
                />
              ),
            }
          : {})}
        isLoading={load.isLoading && data === null}
        error={load.error}
        onRetry={load.reload}
        testId="today"
      />
      {isAdding && <NewPersonDialog onClose={() => setAdding(false)} />}
    </>
  );
};

/** The day after today: what is due before it is today's work. */
const tomorrow = (): string =>
  new Date(Date.parse(`${today()}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);

export { TodayPage };

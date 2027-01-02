import { readAll } from "@handijitcom/app-kit/program-react";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton } from "../buttons";
import { badge, count, day, long, money, name, phone, text } from "../columns";
import { RenewDialog, UnitsDialog } from "../dialogs/enrollment";
import {
  attempt,
  textOf,
  today,
  useEngine,
  useOption,
  useScreenNavigation,
} from "../kit";
import type { Filters, Row } from "../kit";
import { dayAfter } from "../lesson";
import { ListScreen, listTab, rulesTab } from "../list";
import { useHasFlatDues } from "./UnitsPage";
import type { EnrollmentsTab } from "../routes";
import { useRebate } from "../rebate";
import { NumberRules } from "../rules";
import type { StatusTone } from "@handijitcom/ui";

const ENROLLMENT_TONES: Readonly<Record<string, StatusTone>> = {
  waiting: "warning",
  active: "info",
  frozen: "neutral",
  ended: "neutral",
  cancelled: "neutral",
};

/** The day a renewed enrolment starts: after the old one's last, or today when that is behind. */
const renewalDay = (row: Row): string => {
  const ends = textOf(row, "ends_on");
  const next = ends === null ? today() : dayAfter(ends, 1);
  return next < today() ? today() : next;
};

type Renewing = {
  readonly enrollments: readonly string[];
  readonly startsOn: string;
  readonly title: string;
};

/** Kayıtlar, üyelikler: who takes what until when, and those to be asked to go on. */
const EnrollmentsPage = ({
  tab = "active",
}: {
  readonly tab?: EnrollmentsTab;
}): ReactElement => {
  const { call, has, lower, profile, term } = useEngine();
  const { hasRights } = profile;
  const navigation = useScreenNavigation();
  const optionOf = useOption();
  const [revision, setRevision] = useState(0);
  const [renewing, setRenewing] = useState<Renewing | null>(null);
  const [isStarting, setStarting] = useState(false);
  const again = (): void => setRevision((round) => round + 1);
  const isOfFlats = useHasFlatDues();
  const rebate = useRebate(again);
  const renewAll = (): Promise<void> =>
    attempt(async () => {
      const rows = await readAll<Row>(call, "enrollment.enrollment:list", {
        filters: { ending: true },
      });
      // One day for all: after the last of them is over.
      const last = rows.map(renewalDay).sort().at(-1);
      if (last !== undefined)
        setRenewing({
          enrollments: rows.map(({ id }) => id),
          startsOn: last,
          title: `Bitmek üzere olan ${String(rows.length)} kaydı yenile`,
        });
    });
  const list = (
    id: EnrollmentsTab,
    label: string,
    filters: Filters,
    empty: string,
    canRenew = false
  ) =>
    listTab({
      id,
      label,
      filters,
      empty,
      source: "enrollment.enrollment",
      // Days and rights change on its page, where the debts and the rights follow.
      closed: "page",
      placeholder: "Ad, telefon ya da kayıt no",
      onOpen: (row: Row) =>
        navigation.navigate({ view: "enrollment", id: row.id }),
      add: isOfFlats
        ? { label: "Dairelere aidat başlat", onClick: () => setStarting(true) }
        : {
            label: `Yeni ${lower("enrollment")}`,
            onClick: () => navigation.navigate({ view: "enroll" }),
          },
      ...(id === "ending"
        ? {
            moreActions: [
              {
                id: "renew-all",
                label: "Hepsini yenile",
                isWrite: true,
                onSelect: renewAll,
              },
            ],
          }
        : {}),
      columns: [
        long(name(term("person"), "contact_name")),
        ...(isOfFlats ? [text("unit_name", term("unit"))] : []),
        long(text("service_name", term("service"))),
        ...(isOfFlats ? [] : [rebate.column]),
        money("net_amount", "Ücret"),
        money("paid", "Ödenen"),
        money("owed", "Kalan borç"),
        // After the amounts: three names before them leave no room for the debt at 1280 pixels.
        ...(has("program") ? [long(text("group_name", term("group")))] : []),
        ...(hasRights ? [count("remaining", "Kalan hak")] : []),
        badge("state", "Durum", ENROLLMENT_TONES, (state) =>
          optionOf("enrollment", "state", state)
        ),
        phone(),
        day("starts_on", "Başlangıç"),
        day("ends_on", "Bitiş"),
        text("number", "Kayıt no"),
        ...(canRenew
          ? [
              {
                key: "act",
                srLabel: "İşlemler",
                align: "end" as const,
                render: (row: Row) => (
                  <RowButton
                    label="Yenile"
                    onClick={() =>
                      setRenewing({
                        enrollments: [row.id],
                        startsOn: renewalDay(row),
                        title: `Yenile · ${textOf(row, "contact_name") ?? ""}`,
                      })
                    }
                  />
                ),
              },
            ]
          : []),
      ],
    });
  return (
    <>
      {rebate.dialog}
      <ListScreen
        title={term("enrollment.plural")}
        activeId={tab}
        routeOf={(id) => ({ view: "enrollments", tab: id as EnrollmentsTab })}
        revision={revision}
        testId="enrollments"
        tabs={[
          list(
            "active",
            "Sürüyor",
            { state: ["active", "waiting"] },
            "Süren kayıt yok."
          ),
          list(
            "ending",
            "Bitmek üzere",
            { ending: true },
            "Bu hafta biten kayıt yok.",
            true
          ),
          ...(hasRights
            ? [
                list(
                  "low",
                  "Hakkı azalan",
                  { low: true },
                  "Hakkı azalan kayıt yok.",
                  true
                ),
                list(
                  "frozen",
                  "Dondurulmuş",
                  { state: ["frozen"] },
                  "Dondurulmuş kayıt yok."
                ),
              ]
            : []),
          list(
            "over",
            "Bitti",
            { state: ["ended", "cancelled"] },
            "Biten kayıt yok."
          ),
          list("all", "Tümü", {}, "Henüz kayıt yok."),
          ...(hasRights
            ? [
                rulesTab(
                  <NumberRules
                    label="Bitmek üzere olanlar"
                    testId="enrollment-rules"
                    rules={[
                      {
                        key: "entitlement.low_threshold",
                        label: "Kaç hak kalınca haber verilsin",
                        hint: "Kalan hakkı bu sayıya inen kayıt Hakkı azalan sekmesinde ve Bugün'de görünür.",
                        min: 0,
                        max: 1000,
                      },
                    ]}
                  />
                ),
              ]
            : []),
        ]}
      />
      {renewing !== null && (
        <RenewDialog
          {...renewing}
          onClose={() => setRenewing(null)}
          onRenewed={again}
        />
      )}
      {isStarting && (
        <UnitsDialog onClose={() => setStarting(false)} onSaved={again} />
      )}
    </>
  );
};

export { ENROLLMENT_TONES, EnrollmentsPage, renewalDay };

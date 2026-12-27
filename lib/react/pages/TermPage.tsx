import { formatDay, formatPct } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { Wizard } from "@handijitcom/app-kit/react";
import { addDays } from "@handijitcom/date";
import {
  Alert,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  Select,
  StatusBadge,
  toast,
} from "@handijitcom/ui";
import { checkCell, selectCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  capital,
  DayField,
  LIST_LIMIT,
  textOf,
  today,
  useEngine,
  useScreenNavigation,
} from "../kit";
import type { Page, Row } from "../kit";

type Person = {
  readonly stay: string;
  readonly name: string;
  readonly isUp: boolean;
  readonly target: string | null;
  readonly score: number | null;
  readonly attendancePct2: number | null;
  readonly why: string | null;
  readonly isMoved: boolean;
  readonly isPlaced: boolean;
  readonly kind: "renew" | "stay" | "join";
  readonly service: string | null;
  readonly amount: number;
  readonly isPeriodic: boolean;
};
type Group = {
  readonly id: string;
  readonly name: string;
  readonly level: string | null;
  readonly next: string | null;
  /** Where those who stay at the level and those who go up go on. */
  readonly same: string | null;
  readonly up: string | null;
  readonly people: readonly Person[];
};
/** A period's end as it would be (`term.close.preview`). */
type Plan = {
  readonly unrolled: number;
  readonly groups: readonly Group[];
  readonly targets: readonly {
    readonly key: string;
    readonly name: string;
    readonly capacity: number | null;
    readonly members: number;
    readonly isNew: boolean;
  }[];
};
type Choice = { readonly isUp: boolean; readonly target: string | null };

const NEW = "new";
const NOBODY = "nobody";
/** "Devam etmiyor" among the groups. */
const LEAVES = "";

/** Dönemi kapat: who goes up a level, who goes on to which group, and what it asks of them. */
const TermPage = ({
  period: asked,
}: {
  readonly period?: string;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useScreenNavigation();
  const load = useLoad(
    () => call<Page>("program.period:list", { limit: LIST_LIMIT }),
    []
  );
  const all = load.data?.rows ?? [];
  const day = (row: Row, field: string): string => String(row[field]);
  const over = all.filter(
    (row) => row["state"] !== "closed" && day(row, "ends_on") <= today()
  );
  const [pickedPeriod, setPeriod] = useState<string | null>(asked ?? null);
  const period = over.find(({ id }) => id === pickedPeriod) ?? over.at(-1);
  const later =
    period === undefined
      ? []
      : all.filter(
          (row) =>
            row["state"] !== "closed" &&
            day(row, "starts_on") > day(period, "ends_on")
        );
  const [pickedNext, setNext] = useState<string | null>(null);
  // The list is the newest first: the one that follows is its last.
  const next = pickedNext ?? later.at(-1)?.id ?? NEW;
  const [name, setName] = useState("");
  const firstDay =
    period === undefined ? "" : addDays(day(period, "ends_on"), 1);
  const [pickedStart, setStart] = useState<string | null>(null);
  const startsOn = pickedStart ?? firstDay;
  const [endsOn, setEnd] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [choices, setChoices] = useState<ReadonlyMap<string, Choice>>(
    new Map()
  );
  const [pickedGroup, setGroup] = useState<string | null>(null);

  const groups = (plan?.groups ?? []).filter(({ people }) => people.length > 0);
  const group = groups.find(({ id }) => id === pickedGroup) ?? groups[0];
  const people = (plan?.groups ?? []).flatMap((each) => each.people);
  const choiceOf = (person: Person): Choice =>
    choices.get(person.stay) ?? person;
  const goes = (person: Person): boolean => choiceOf(person).target !== null;
  const change = (person: Person, choice: Partial<Choice>): void =>
    setChoices((before) =>
      new Map(before).set(person.stay, {
        ...(before.get(person.stay) ?? person),
        ...choice,
      })
    );
  const targetsOf = ({ isPlaced }: Person) => [
    ...(plan?.targets ?? []).map(({ key, name }) => ({
      value: key,
      label: name,
    })),
    { value: LEAVES, label: isPlaced ? "Yeri zaten var" : "Devam etmiyor" },
  ];
  const ask = {
    period: period?.id,
    next:
      next === NOBODY
        ? null
        : next === NEW
          ? { name, startsOn, endsOn }
          : { id: next },
  };
  const rows = people.map((person) => ({
    stay: person.stay,
    isUp: choiceOf(person).isUp,
    target: choiceOf(person).target,
  }));
  const going = people.filter(goes);
  const newer = going.filter(({ kind }) => kind === "renew");
  const sumOf = (isPeriodic: boolean): number =>
    newer
      .filter((person) => person.isPeriodic === isPeriodic)
      .reduce((sum, { amount }) => sum + amount, 0);
  const risen = people.filter(
    (person) => choiceOf(person).isUp && !person.isMoved
  ).length;
  // Left as they are, for they have a place already: they are not among those who stop.
  const placed = people.filter(
    (person) => person.isPlaced && !going.includes(person)
  ).length;
  const summary: readonly (readonly [string, string])[] = [
    ...(risen > 0
      ? [[`${term("level")} geçen`, `${String(risen)} kişi`] as const]
      : []),
    ["Yeni kaydı yapılacak", `${String(newer.length)} kişi`],
    ...(sumOf(false) > 0
      ? [["Yazılacak borç", formatMoney(sumOf(false))] as const]
      : []),
    ...(sumOf(true) > 0
      ? [
          [
            "Her ödeme döneminde istenecek aidat",
            formatMoney(sumOf(true)),
          ] as const,
        ]
      : []),
    ...(going.length > newer.length
      ? [
          [
            `Yalnız ${lower("group")} değişecek`,
            `${String(going.length - newer.length)} kişi`,
          ] as const,
        ]
      : []),
    ...(placed > 0
      ? [["Yeri zaten var", `${String(placed)} kişi`] as const]
      : []),
    ["Devam etmeyen", `${String(people.length - going.length - placed)} kişi`],
  ];
  const leave = (): void =>
    navigation.navigate({ view: "groups", tab: "periods" });
  return (
    <Wizard
      title={`${term("period")} kapatma`}
      finishLabel={`${capital(lower("period.acc"))} kapat`}
      onCancel={leave}
      isDirty={plan !== null || name !== ""}
      isLoading={load.isLoading && load.data === null}
      error={load.error}
      onRetry={load.reload}
      testId="term"
      steps={[
        {
          id: "period",
          reads: [load],
          label: term("period"),
          render: () =>
            period === undefined ? (
              <Alert tone="info" title={`Biten ${lower("period")} yok`}>
                {`Bir ${lower("period")}, son günü geldiğinde kapatılır. Günlerini ${term("group.plural")} › ${term("period.plural")} sekmesinden görebilirsiniz.`}
              </Alert>
            ) : (
              <FormGrid>
                <FormGridItem span={6}>
                  <Field label={`Kapanacak ${lower("period")}`} isRequired>
                    {(props) => (
                      <Select<string>
                        {...props}
                        label={`Kapanacak ${lower("period")}`}
                        options={over.map((row) => ({
                          value: row.id,
                          label: `${textOf(row, "name") ?? ""} · ${formatDay(day(row, "ends_on"))} günü bitti`,
                        }))}
                        value={period.id}
                        onChange={(id) => {
                          setPeriod(id);
                          setNext(null);
                          setStart(null);
                          setChoices(new Map());
                        }}
                      />
                    )}
                  </Field>
                </FormGridItem>
                <FormGridItem span={6}>
                  <Field label="Devam edenler nereye geçsin">
                    {(props) => (
                      <Select<string>
                        {...props}
                        label="Devam edenler nereye geçsin"
                        options={[
                          ...later.map((row) => ({
                            value: row.id,
                            label: textOf(row, "name") ?? "",
                          })),
                          { value: NEW, label: `Yeni ${lower("period")} aç` },
                          { value: NOBODY, label: "Kimse aktarılmasın" },
                        ]}
                        value={next}
                        onChange={(id) => {
                          setNext(id);
                          setChoices(new Map());
                        }}
                      />
                    )}
                  </Field>
                </FormGridItem>
                {next === NEW && (
                  <>
                    <FormGridItem span={12}>
                      <Field
                        label={`Yeni ${lower("period.gen")} adı`}
                        isRequired
                      >
                        {(props) => (
                          <Input
                            {...props}
                            maxLength={80}
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                          />
                        )}
                      </Field>
                    </FormGridItem>
                    <FormGridItem span={6}>
                      <DayField
                        label="Başlangıç"
                        value={startsOn}
                        onChange={setStart}
                      />
                    </FormGridItem>
                    <FormGridItem span={6}>
                      <DayField
                        label="Bitiş"
                        value={endsOn}
                        onChange={setEnd}
                      />
                    </FormGridItem>
                  </>
                )}
              </FormGrid>
            ),
          validate: async () => {
            if (period === undefined)
              return `Biten bir ${lower("period")} olmadan devam edilmez.`;
            if (next === NEW) {
              if (name.trim() === "")
                return `Yeni ${lower("period.gen")} adını yazın.`;
              if (endsOn === "") return "Bitiş gününü seçin.";
            }
            const seen = await call<Plan>("term.close.preview", ask);
            if (seen.unrolled > 0)
              return `${String(seen.unrolled)} ${lower("lesson.gen")} yoklaması alınmadı. Yoklamalarını alın ya da iptal edin.`;
            setPlan(seen);
            return null;
          },
        },
        {
          id: "people",
          label: term("person.plural"),
          render: () =>
            group === undefined ? (
              <p className="hd-membership-note">
                {`Bu ${lower("period")} içinde kimse yok; doğrudan kapatabilirsiniz.`}
              </p>
            ) : (
              <div className="hd-membership-stack">
                {groups.length > 1 && (
                  <Field label={term("group")}>
                    {(props) => (
                      <Select<string>
                        {...props}
                        label={term("group")}
                        options={groups.map((each) => ({
                          value: each.id,
                          label: `${each.name} · ${String(each.people.length)} kişiden ${String(each.people.filter(goes).length)} kişi devam ediyor`,
                        }))}
                        value={group.id}
                        onChange={setGroup}
                      />
                    )}
                  </Field>
                )}
                <DataTable<Person>
                  label={group.name}
                  rows={group.people}
                  getRowKey={({ stay }) => stay}
                  emptyMessage="Kimse yok."
                  columns={[
                    {
                      key: "name",
                      readOnly: "computed" as const,
                      label: term("person"),
                      isAlwaysVisible: true,
                      render: (person) => person.name,
                    },
                    ...(group.level === null
                      ? []
                      : [
                          {
                            key: "score",
                            readOnly: "computed" as const,
                            label: "Not",
                            isNumeric: true,
                            render: ({ score }: Person) => score ?? "–",
                          },
                          {
                            key: "attendance",
                            readOnly: "computed" as const,
                            label: "Devam",
                            isNumeric: true,
                            render: ({ attendancePct2 }: Person) =>
                              attendancePct2 === null
                                ? "–"
                                : formatPct(attendancePct2 as never),
                          },
                          {
                            key: "why",
                            readOnly: "computed" as const,
                            label: "Durum",
                            render: ({ isMoved, why }: Person) => (
                              <StatusBadge
                                tone={
                                  isMoved || why === null
                                    ? "success"
                                    : "warning"
                                }
                              >
                                {isMoved ? "Geçti" : (why ?? "Geçebilir")}
                              </StatusBadge>
                            ),
                          },
                        ]),
                    ...(group.next === null
                      ? []
                      : [
                          {
                            key: "up",
                            label: `${group.next} için geçer`,
                            edit: checkCell<Person>({
                              canEdit: ({ isMoved }) => !isMoved,
                              value: (person) => choiceOf(person).isUp,
                              onSave: (person, isUp) => {
                                change(person, {
                                  isUp,
                                  ...(goes(person)
                                    ? { target: isUp ? group.up : group.same }
                                    : {}),
                                });
                              },
                            }),
                            render: (person: Person) =>
                              choiceOf(person).isUp ? "Evet" : "Hayır",
                          },
                        ]),
                    ...(next === NOBODY
                      ? []
                      : [
                          {
                            key: "target",
                            label: `Yeni ${lower("group")}`,
                            isAlwaysVisible: true,
                            edit: selectCell<Person, string>({
                              options: targetsOf,
                              value: (person) =>
                                choiceOf(person).target ?? LEAVES,
                              onSave: (person, target) => {
                                change(person, {
                                  target: target === LEAVES ? null : target,
                                });
                              },
                            }),
                            render: (person: Person) =>
                              targetsOf(person).find(
                                ({ value }) =>
                                  value === (choiceOf(person).target ?? LEAVES)
                              )?.label,
                          },
                        ]),
                  ]}
                />
              </div>
            ),
          validate: async () => {
            setPlan(await call<Plan>("term.close.preview", { ...ask, rows }));
            return null;
          },
        },
        {
          id: "summary",
          label: "Özet",
          render: () => (
            <div className="hd-membership-stack">
              <DataTable<readonly [string, string]>
                label="Özet"
                rows={summary}
                getRowKey={([label]) => label}
                emptyMessage="Kimse yok."
                columns={[
                  {
                    key: "what",
                    readOnly: "computed" as const,
                    label: "Ne olacak",
                    isAlwaysVisible: true,
                    render: ([label]) => label,
                  },
                  {
                    key: "value",
                    readOnly: "computed" as const,
                    label: "Sayı ve tutar",
                    isNumeric: true,
                    render: ([, value]) => value,
                  },
                ]}
              />
              {going.length > 0 && (
                <DataTable<Plan["targets"][number]>
                  label={`Yeni ${lower("group.plural")}`}
                  rows={(plan?.targets ?? []).filter(({ key }) =>
                    going.some((person) => choiceOf(person).target === key)
                  )}
                  getRowKey={({ key }) => key}
                  emptyMessage="Kimse yok."
                  columns={[
                    {
                      key: "name",
                      readOnly: "computed" as const,
                      label: `Yeni ${lower("group")}`,
                      isAlwaysVisible: true,
                      render: (target) => target.name,
                    },
                    {
                      key: "fill",
                      readOnly: "computed" as const,
                      label: "Doluluk",
                      render: ({ capacity, key, members }) => {
                        const count =
                          members +
                          going.filter(
                            (person) => choiceOf(person).target === key
                          ).length;
                        return capacity !== null && count > capacity ? (
                          <StatusBadge tone="warning">
                            {`${String(count)} / ${String(capacity)} · yer yetmiyor`}
                          </StatusBadge>
                        ) : (
                          `${String(count)}${capacity === null ? "" : ` / ${String(capacity)}`}`
                        );
                      },
                    },
                  ]}
                />
              )}
              <Alert
                tone="warning"
                title={`Kapatılan ${lower("period")} yeniden açılmaz`}
              >
                {`${term("group.plural")}, yoklama ve notlar olduğu gibi kalır, değiştirilemez. Borçlar ve tahsilat etkilenmez.${going.some((person) => choiceOf(person).target !== null) ? ` Yeni ${lower("group.plural")} için haftalık programı ayrıca girin.` : ""}`}
              </Alert>
            </div>
          ),
        },
      ]}
      onFinish={async () => {
        const { carried, up } = await call<{ carried: number; up: number }>(
          "term.close.run",
          { ...ask, rows }
        );
        navigation.navigate({ view: "groups", tab: "open" });
        toast.success(
          `${textOf(period as Row, "name") ?? ""} kapatıldı. ${String(carried)} kişi devam ediyor${up > 0 ? `, ${String(up)} kişi ${lower("level")} geçti` : ""}.`
        );
      }}
    />
  );
};

export { TermPage };

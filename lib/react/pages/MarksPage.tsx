import {
  LeaveQuestion,
  Page as Screen,
  PatternState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { scoreOutcome } from "@handijitcom/domain-assessment";
import type { Rubric } from "@handijitcom/domain-assessment";
import { EVALUATION_RESULTS } from "@handijitcom/engine-membership-courses-and-dues";
import { Alert, Button, Field, Select, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { WriteGrid } from "../grid";
import { ResultBadge } from "../cards";
import type { Result } from "../cards";
import { LevelsDialog } from "../dialogs/assessment";
import {
  attempt,
  useEngine,
  useFresh,
  useSaid,
  useScreenNavigation,
} from "../kit";
import type { Named } from "../kit";
import type { Route } from "../routes";

type Person = {
  readonly contact: string;
  readonly name: string;
  readonly version: number | null;
  readonly evaluation: string | null;
  readonly rubric: number;
  readonly scores: Readonly<Record<string, number>>;
  readonly result: Result | null;
  readonly comment: string;
};
/** A group's marks in a period (`assessment.sheet`). */
type Sheet = {
  readonly templates: readonly Named[];
  readonly groups: readonly (Named & { readonly hasLevel: boolean })[];
  readonly periods: readonly (Named & { readonly isClosed: boolean })[];
  readonly template: string | null;
  readonly group: string | null;
  readonly period: string | null;
  readonly rubrics: readonly Rubric[];
  readonly people: readonly Person[];
};
/** What was typed of a person and is not saved yet. */
type Draft = {
  readonly scores?: Readonly<Record<string, number | null>>;
  readonly result?: Result | null;
  readonly comment?: string;
};

const RESULT = ":result";
const COMMENT = ":comment";

/** "ge", "kaldı", "girmedi": enough of the word to know it. */
const readResult = (
  typed: string
): { readonly value: Result | null } | { readonly error: string } => {
  const word = typed.trim().toLocaleLowerCase("tr");
  if (word === "") return { value: null };
  const found = EVALUATION_RESULTS.filter(({ label }) =>
    label.toLocaleLowerCase("tr").startsWith(word)
  );
  return found.length === 1 && found[0] !== undefined
    ? { value: found[0].value }
    : {
        error:
          "Geçti, kaldı ya da girmedi yazın; boş bırakırsanız puandan gelir.",
      };
};

/** Not gir: a group's marks in one grid; the average and the result follow as they are typed. */
const MarksPage = (asked: {
  readonly template?: string;
  readonly group?: string;
  readonly period?: string;
}): ReactElement => {
  const { call, lower, printMerged, term } = useEngine();
  const navigation = useScreenNavigation();
  const said = useSaid();
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(new Map());
  const [isSaving, setSaving] = useState(false);
  const [isMoving, setMoving] = useState(false);
  const load = useFresh(
    () => call<Sheet>("assessment.sheet", asked),
    [asked.template, asked.group, asked.period]
  );
  const isTyped = drafts.size > 0;
  const sheet = load.data;
  // Until its sheet is here the place is what was asked for; the lists to pick from are the last ones.
  const lists = load.last;
  const place = {
    template: (sheet ?? asked).template ?? "",
    group: (sheet ?? asked).group ?? "",
    period: (sheet ?? asked).period ?? "",
  };
  const goTo = (label: string, route: Route): ReactElement => (
    <Button
      type="button"
      variant={UIVariant.PRIMARY}
      onClick={() => navigation.navigate(route)}
    >
      {label}
    </Button>
  );
  const missing =
    sheet === null
      ? null
      : sheet.template === null
        ? {
            title: "Henüz karne şablonu yok.",
            description: "Önce neye not vereceğinizi yazın.",
            action: goTo("Şablonlara git", {
              view: "assessment",
              tab: "templates",
            }),
          }
        : sheet.group === null
          ? { title: `Açık ${term("group").toLocaleLowerCase("tr")} yok.` }
          : sheet.period === null
            ? {
                title: `Henüz ${lower("period")} yok.`,
                description: `Her not bir ${lower("period")} için girilir.`,
                action: goTo(`${term("period.plural")} sekmesini aç`, {
                  view: "groups",
                  tab: "periods",
                }),
              }
            : sheet.people.length === 0
              ? {
                  title: `Bu ${lower("period")} için bu ${lower("group")} boş.`,
                }
              : null;
  const isClosed =
    sheet?.periods.find(({ id }) => id === sheet.period)?.isClosed === true;
  const rubricOf = (row: Person): Rubric =>
    sheet?.rubrics[row.rubric] as Rubric;
  const now = (row: Person) => {
    const draft = drafts.get(row.contact);
    const result = draft?.result === undefined ? row.result : draft.result;
    const scores =
      result === "absent"
        ? {}
        : (Object.fromEntries(
            Object.entries({ ...row.scores, ...draft?.scores }).filter(
              ([, score]) => score !== null
            )
          ) as Record<string, number>);
    return { scores, result, comment: draft?.comment ?? row.comment };
  };
  const outcomeOf = (row: Person) => {
    const { result, scores } = now(row);
    return scoreOutcome(rubricOf(row), scores, result);
  };
  // Those scored before the template moved keep their criteria: every one in use has a column.
  const criteria = new Map(
    [...new Set((sheet?.people ?? []).map(({ rubric }) => rubric))]
      .sort((a, b) => b - a)
      .flatMap((place) => sheet?.rubrics[place]?.criteria ?? [])
      .map((criterion) => [criterion.code, criterion.label])
  );
  const save = (): Promise<void> =>
    attempt(async () => {
      setSaving(true);
      try {
        await call("assessment.enter", {
          ...place,
          rows: [...drafts].map(([contact, draft]) => ({
            contact,
            version:
              sheet?.people.find((each) => each.contact === contact)?.version ??
              null,
            ...draft,
          })),
        });
        setDrafts(new Map());
        load.reload();
        await said("Notlar kaydedildi.", load.reload);
      } finally {
        setSaving(false);
      }
    });
  const evaluated = (sheet?.people ?? []).flatMap(({ evaluation }) =>
    evaluation === null ? [] : [evaluation]
  );
  const pick = (
    key: "template" | "group" | "period",
    label: string,
    options: readonly Named[]
  ): ReactElement => (
    <Field key={key} label={label}>
      {(props) => (
        <Select<string>
          {...props}
          label={label}
          isDisabled={isTyped || options.length === 0}
          options={options.map(({ id, name }) => ({ value: id, label: name }))}
          value={place[key]}
          onChange={(id) => {
            // Another group is asked for with its own period.
            const { period, ...rest } = place;
            navigation.replace({
              view: "marks",
              ...rest,
              ...(key === "group" ? {} : { period }),
              [key]: id,
            });
          }}
        />
      )}
    </Field>
  );
  return (
    <Screen
      title="Not gir"
      testId="marks"
      layout="scroll"
      toolbar={
        lists !== null && (
          <div className="hd-membership-pickers">
            {pick("group", term("group"), lists.groups)}
            {pick("period", term("period"), lists.periods)}
            {pick("template", term("reportTemplate"), lists.templates)}
          </div>
        )
      }
      actions={
        <>
          {sheet?.groups.find(({ id }) => id === sheet.group)?.hasLevel ===
            true && (
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              disabled={isTyped || missing !== null || isClosed}
              onClick={() => setMoving(true)}
            >
              {`${term("level")} geçişi`}
            </WriteButton>
          )}
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            // It only prints: it stays open while the program is read-only.
            isWrite={false}
            disabled={isTyped || evaluated.length === 0}
            onClick={() =>
              attempt(() =>
                printMerged(
                  evaluated.map((record) => ({
                    output: "report-card",
                    record,
                    layout: "A4",
                  }))
                )
              )
            }
          >
            Hepsini yazdır
          </WriteButton>
          <WriteButton
            type="button"
            variant={UIVariant.PRIMARY}
            disabled={!isTyped}
            isLoading={isSaving}
            reads={[load]}
            onClick={() => save()}
          >
            Kaydet
          </WriteButton>
        </>
      }
    >
      <LeaveQuestion isDirty={isTyped} />
      <PatternState
        isLoading={load.isLoading && sheet === null}
        error={load.error}
        onRetry={load.reload}
        isEmpty={missing !== null}
        empty={missing ?? { title: "" }}
      >
        {isClosed && (
          <Alert tone="info" title={`Bu ${lower("period")} kapatıldı`}>
            Notlar okunur ve yazdırılır; değişmez.
          </Alert>
        )}
        <WriteGrid<Person>
          label="Notlar"
          rows={sheet?.people ?? []}
          rowKey={({ contact }) => contact}
          isRowMuted={(row) => now(row).result === "absent"}
          isReadOnly={isClosed}
          columns={[
            {
              key: "name",
              label: term("person"),
              width: "minmax(180px, 1.2fr)",
              isRowHeader: true,
              render: ({ name }) => name,
            },
            ...[...criteria].map(([code, label]) => ({
              key: code,
              label,
              width: "minmax(88px, 1fr)",
              align: "end" as const,
              render: (row: Person) => now(row).scores[code] ?? "·",
              edit: {
                text: (row: Person) => String(now(row).scores[code] ?? ""),
                isDisabled: (row: Person) =>
                  now(row).result === "absent" ||
                  !rubricOf(row).criteria.some((each) => each.code === code),
                parse: (typed: string, row: Person) => {
                  const { max, min } = rubricOf(row).scale;
                  const score = Number(typed.trim());
                  if (typed.trim() === "") return { value: null };
                  return Number.isInteger(score) && score >= min && score <= max
                    ? { value: score }
                    : {
                        error: `${String(min)} ile ${String(max)} arasında bir tam sayı yazın.`,
                      };
                },
              },
            })),
            {
              key: "average",
              label: "Ortalama",
              width: "96px",
              align: "end",
              render: (row) => {
                const { percent } = outcomeOf(row);
                return percent === null
                  ? "–"
                  : `%${String(Math.round(percent / 100))}`;
              },
            },
            {
              key: RESULT,
              label: "Sonuç",
              width: "112px",
              render: (row) => <ResultBadge result={outcomeOf(row).result} />,
              edit: {
                text: (row) =>
                  EVALUATION_RESULTS.find(
                    ({ value }) => value === now(row).result
                  )?.label ?? "",
                parse: readResult,
              },
            },
            {
              key: COMMENT,
              label: "Görüş",
              width: "minmax(180px, 2fr)",
              render: (row) => now(row).comment || "·",
              edit: {
                text: (row) => now(row).comment,
                parse: (typed) => ({ value: typed.trim().slice(0, 2000) }),
              },
            },
          ]}
          onChange={(changes) =>
            setDrafts((before) => {
              const next = new Map(before);
              for (const { columnKey, row, value } of changes) {
                const draft = next.get(row.contact) ?? {};
                next.set(
                  row.contact,
                  columnKey === RESULT
                    ? value === "absent"
                      ? { ...draft, scores: {}, result: "absent" }
                      : { ...draft, result: value as Result | null }
                    : columnKey === COMMENT
                      ? { ...draft, comment: value as string }
                      : {
                          ...draft,
                          scores: {
                            ...draft.scores,
                            [columnKey]: value as number | null,
                          },
                        }
                );
              }
              return next;
            })
          }
          testId="marks-grid"
        />
        <p className="hd-membership-note hd-membership-strip">
          Yazmaya başlayın; Enter alta, Tab yana geçer. Sonuç puanlardan gelir;
          değerlendirmeye girmeyen için Sonuç sütununa girmedi yazın.
        </p>
      </PatternState>
      {isMoving && (
        <LevelsDialog
          group={place.group}
          period={place.period}
          onClose={() => setMoving(false)}
          onMoved={(moves, level) => {
            setMoving(false);
            void said(
              `${String(moves.length)} kişi geçti: ${level}.`,
              load.reload,
              () => call("assessment.levels.reverse", { moves })
            );
          }}
        />
      )}
    </Screen>
  );
};

export { MarksPage };

import { formatDay, parseDecimal } from "@handijitcom/app-kit";
import {
  LeaveQuestion,
  Page as Screen,
  PatternState,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { METER_KINDS } from "@handijitcom/engine-membership-courses-and-dues";
import type { MeterKind } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Field,
  FormGrid,
  FormGridItem,
  Input,
  Select,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { WriteGrid } from "../grid";
import {
  attempt,
  DayField,
  today,
  useEngine,
  useFresh,
  useSaid,
  useSave,
} from "../kit";

/** A flat's meter (`allocation.meter.sheet`); a value is in thousandths. */
type MeterRow = {
  readonly unit: string;
  readonly name: string;
  readonly last: { readonly on: string; readonly value: number } | null;
};

const shown = (thousandths: number): string =>
  (thousandths / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 3 });
/** "1250,5" in thousandths; null when it is no reading. */
const readValue = (typed: string): number | null => {
  const value = parseDecimal(typed.trim(), 3);
  return value === null || value < 0 ? null : value;
};
const kindOptions = METER_KINDS.map((option) => ({ ...option }));

/** Sayaç değişti: the old meter's last value and the new one's first. */
const ReplaceDialog = ({
  kind,
  flats,
  onClose,
  onSaved,
}: {
  readonly kind: MeterKind;
  readonly flats: readonly MeterRow[];
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const [unit, setUnit] = useState(flats[0]?.unit ?? "");
  const [on, setOn] = useState(today);
  const [last, setLast] = useState("");
  const [first, setFirst] = useState("0");
  const save = useSave(["on", "last", "first"]);
  const field = (
    name: "last" | "first",
    label: string,
    value: string,
    onChange: (typed: string) => void
  ): ReactElement => (
    <FormGridItem span={6}>
      <Field label={label} isRequired error={save.fieldError(name)}>
        {(props) => (
          <Input
            {...props}
            inputMode="decimal"
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </Field>
    </FormGridItem>
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Sayaç değişti"
      description="Eski sayacın son değeriyle yenisinin ilk değerini yazın; kullanım ikisinin toplamından hesaplanır."
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={last !== ""}
      error={save.error}
      onSubmit={async () => {
        const values = { last: readValue(last), first: readValue(first) };
        const isDone = await save.run(
          () => call("allocation.meter.replace", { kind, unit, on, ...values }),
          {
            last: values.last === null && "Eski sayacın son değerini yazın.",
            first: values.first === null && "Yeni sayacın ilk değerini yazın.",
          }
        );
        if (!isDone) return;
        onClose();
        onSaved();
      }}
      size="compact"
      testId="replace-meter"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <Field label={term("apartment")} isRequired>
            {(props) => (
              <Select<string>
                {...props}
                label={term("apartment")}
                options={flats.map((row) => ({
                  value: row.unit,
                  label: row.name,
                }))}
                value={unit}
                onChange={setUnit}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="Değiştiği gün"
            value={on}
            onChange={setOn}
            max={today()}
            error={save.fieldError("on")}
          />
        </FormGridItem>
        {field("last", "Eski sayacın son değeri", last, setLast)}
        {field("first", "Yeni sayacın ilk değeri", first, setFirst)}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Sayaç okuma: every flat's meter in one grid, the use beside it as it is typed. */
const MetersPage = (): ReactElement => {
  const { call, term } = useEngine();
  const said = useSaid();
  const [kind, setKind] = useState<MeterKind>("water");
  const [on, setOn] = useState(today);
  const [drafts, setDrafts] = useState<ReadonlyMap<string, number>>(new Map());
  const [isSaving, setSaving] = useState(false);
  const [isReplacing, setReplacing] = useState(false);
  const load = useFresh(
    () => call<readonly MeterRow[]>("allocation.meter.sheet", { kind }),
    [kind]
  );
  const rows = load.data ?? [];
  const isTyped = drafts.size > 0;
  const save = (): Promise<void> =>
    attempt(async () => {
      setSaving(true);
      try {
        await call("allocation.meter.enter", {
          kind,
          on,
          rows: [...drafts].map(([unit, value]) => ({ unit, value })),
        });
        const count = drafts.size;
        setDrafts(new Map());
        load.reload();
        await said(`${String(count)} okuma kaydedildi.`, load.reload);
      } finally {
        setSaving(false);
      }
    });
  return (
    <>
      <Screen
        title="Sayaç okuma"
        testId="meters"
        layout="scroll"
        toolbar={
          <div className="hd-membership-pickers">
            <Field label="Sayaç">
              {(props) => (
                <Select<MeterKind>
                  {...props}
                  label="Sayaç"
                  isDisabled={isTyped}
                  options={kindOptions}
                  value={kind}
                  onChange={setKind}
                />
              )}
            </Field>
            <DayField
              label="Okuma günü"
              value={on}
              onChange={setOn}
              max={today()}
            />
          </div>
        }
        actions={
          <>
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              disabled={isTyped || rows.every(({ last }) => last === null)}
              reads={[load]}
              onClick={() => setReplacing(true)}
            >
              Sayaç değişti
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
          isLoading={load.isLoading && load.data === null}
          error={load.error}
          onRetry={load.reload}
          isEmpty={load.data !== null && rows.length === 0}
          empty={{
            title: `Henüz ${term("apartment").toLocaleLowerCase("tr")} yok.`,
          }}
        >
          <WriteGrid<MeterRow>
            label="Sayaçlar"
            rows={rows}
            rowKey={({ unit }) => unit}
            columns={[
              {
                key: "name",
                label: term("apartment"),
                width: "minmax(180px, 1.5fr)",
                isRowHeader: true,
                render: ({ name }) => name,
              },
              {
                key: "last",
                label: "Önceki okuma",
                width: "minmax(160px, 1fr)",
                align: "end",
                render: ({ last }) =>
                  last === null
                    ? "–"
                    : `${shown(last.value)} (${formatDay(last.on)})`,
              },
              {
                key: "value",
                label: "Yeni okuma",
                width: "minmax(140px, 1fr)",
                align: "end",
                render: ({ unit }) => {
                  const value = drafts.get(unit);
                  return value === undefined ? "·" : shown(value);
                },
                edit: {
                  text: ({ unit }) => {
                    const value = drafts.get(unit);
                    return value === undefined ? "" : shown(value);
                  },
                  parse: (typed) => {
                    if (typed.trim() === "") return { value: null };
                    const value = readValue(typed);
                    return value === null
                      ? { error: "Sayacın gösterdiği sayıyı yazın." }
                      : { value };
                  },
                },
              },
              {
                key: "used",
                label: "Kullanım",
                width: "minmax(120px, 1fr)",
                align: "end",
                render: ({ last, unit }) => {
                  const value = drafts.get(unit);
                  if (value === undefined || last === null) return "–";
                  return value < last.value
                    ? "Öncekinden düşük"
                    : shown(value - last.value);
                },
              },
            ]}
            onChange={(changes) =>
              setDrafts((before) => {
                const next = new Map(before);
                for (const { row, value } of changes)
                  if (value === null) next.delete(row.unit);
                  else next.set(row.unit, value as number);
                return next;
              })
            }
            testId="meters-grid"
          />
          <p className="hd-membership-note hd-membership-strip">
            Enter alta geçer; Excel&apos;den kopyaladığınız sütunu
            yapıştırabilirsiniz. Sonradan okuduğunuz daireyi de ötekilerle aynı
            günle yazın.
          </p>
        </PatternState>
      </Screen>
      {isReplacing && (
        <ReplaceDialog
          kind={kind}
          flats={rows.filter(({ last }) => last !== null)}
          onClose={() => setReplacing(false)}
          onSaved={() => {
            load.reload();
            void said("Yeni sayaç kaydedildi.", load.reload);
          }}
        />
      )}
    </>
  );
};

export { MetersPage };

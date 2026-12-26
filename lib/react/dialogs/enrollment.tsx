import { formatDay, formatPct } from "@handijitcom/app-kit";
import {
  LIST_ROWS,
  ListCount,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { REFUND_PAYOUTS } from "@handijitcom/engine-membership-courses-and-dues";
import type {
  RefundPayout,
  RefundRegime,
} from "@handijitcom/engine-membership-courses-and-dues";
import {
  Alert,
  Checkbox,
  ChipGroup,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  SearchField,
  toast,
  TotalsList,
} from "@handijitcom/ui";
import type { DataTableCellEdit } from "@handijitcom/ui";
import { numberCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  DayField,
  NumberField,
  RecordChoice,
  today,
  useDrawn,
  useEngine,
  useSaid,
  useSave,
} from "../kit";
import type { Named } from "../kit";
import { dayAfter } from "../lesson";
import { MoneyField } from "./collect";

type DialogProps = {
  readonly enrollment: Named;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

const WhyField = ({
  value,
  onChange,
  error,
}: {
  readonly value: string;
  readonly onChange: (reason: string) => void;
  readonly error: string | undefined;
}): ReactElement => (
  <Field label="Neden" isRequired error={error}>
    {(props) => (
      <Input
        {...props}
        maxLength={300}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    )}
  </Field>
);

/** Dondur: the days do not count; what ends is put off by them, dues are lowered. */
const FreezeDialog = ({
  enrollment,
  onClose,
  onSaved,
}: DialogProps): ReactElement => {
  const { call } = useEngine();
  const said = useSaid();
  const [startsOn, setStartsOn] = useState(today);
  const [endsOn, setEndsOn] = useState(() => dayAfter(today(), 14));
  const [reason, setReason] = useState("");
  const [isSure, setSure] = useState(false);
  const save = useSave(["startsOn", "endsOn", "reason"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Dondur · ${enrollment.name}`}
      submitLabel="Dondur"
      isSubmitting={save.isSaving}
      isDirty={reason !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("enrollment.freeze", {
              enrollment: enrollment.id,
              startsOn,
              endsOn,
              reason: reason.trim(),
              isSure,
            }),
          { reason: reason.trim() === "" && "Nedenini yazın." }
        );
        if (!isDone) return;
        onClose();
        onSaved();
        await said(
          `${formatDay(startsOn)} – ${formatDay(endsOn)} arası donduruldu.`,
          onSaved,
          async () => {
            const { freezes } = await call<{
              freezes: readonly { id: string; startsOn: string }[];
            }>("enrollment.detail", { enrollment: enrollment.id });
            await call("enrollment.freeze.cancel", {
              enrollment: enrollment.id,
              freeze: freezes.find((each) => each.startsOn === startsOn)?.id,
              reason: "Geri alındı",
            });
          }
        );
      }}
      size="compact"
      testId="freeze-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <DayField
            label="İlk gün"
            value={startsOn}
            onChange={setStartsOn}
            error={save.fieldError("startsOn")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="Son gün"
            value={endsOn}
            onChange={setEndsOn}
            error={save.fieldError("endsOn")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <WhyField
            value={reason}
            onChange={setReason}
            error={save.fieldError("reason")}
          />
        </FormGridItem>
        {(isSure || (save.error !== null && save.code !== "INVALID")) && (
          <FormGridItem span={12}>
            <Checkbox
              label="Dondurma sınırını aşsa da dondur"
              checked={isSure}
              onChange={(event) => setSure(event.target.checked)}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Erken bitir: the person is back before the frozen days are over. */
const EndFreezeDialog = ({
  enrollment,
  freeze,
  startsOn,
  onClose,
  onSaved,
}: DialogProps & {
  readonly freeze: string;
  readonly startsOn: string;
}): ReactElement => {
  const { call } = useEngine();
  const [endsOn, setEndsOn] = useState(today);
  const save = useSave(["endsOn"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Dondurmayı bitir · ${enrollment.name}`}
      submitLabel="Bitir"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("enrollment.freeze.end", {
            enrollment: enrollment.id,
            freeze,
            endsOn,
          })
        );
        if (!isDone) return;
        onClose();
        onSaved();
        toast.success("Dondurma bitti.");
      }}
      size="compact"
      testId="end-freeze-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <DayField
            label="Son dondurulmuş gün"
            value={endsOn}
            onChange={setEndsOn}
            min={startsOn}
            error={save.fieldError("endsOn")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Uzat: the last day is put off, charged or free; Hak ekle: more lessons or entries. */
const ExtraDialog = ({
  kind,
  enrollment,
  onClose,
  onSaved,
}: DialogProps & { readonly kind: "extend" | "rights" }): ReactElement => {
  const { call } = useEngine();
  const said = useSaid();
  const isExtend = kind === "extend";
  const [count, setCount] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const save = useSave(["days", "units", "amount", "reason"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${isExtend ? "Uzat" : "Hak ekle"} · ${enrollment.name}`}
      submitLabel={isExtend ? "Uzat" : "Ekle"}
      isSubmitting={save.isSaving}
      isDirty={count !== "" || reason !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            isExtend
              ? call("enrollment.extend", {
                  enrollment: enrollment.id,
                  days: Number(count),
                  amount: amount ?? 0,
                  reason: reason.trim(),
                })
              : call("enrollment.addEntitlement", {
                  enrollment: enrollment.id,
                  units: Number(count),
                  amount: amount ?? 0,
                }),
          {
            [isExtend ? "days" : "units"]:
              Number(count) < 1 && "Kaç olduğunu yazın.",
            reason: isExtend && reason.trim() === "" && "Nedenini yazın.",
          }
        );
        if (!isDone) return;
        onClose();
        onSaved();
        await said(
          isExtend ? `${count} gün uzatıldı.` : `${count} hak eklendi.`,
          onSaved,
          async () => {
            const { events } = await call<{
              events: readonly { id: string; kind: string }[];
            }>("enrollment.detail", { enrollment: enrollment.id });
            await call("enrollment.extra.reverse", {
              event: events.find(
                (each) => each.kind === (isExtend ? "extend" : "add_rights")
              )?.id,
              reason: "Geri alındı",
            });
          }
        );
      }}
      size="compact"
      testId="extra-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <NumberField
            label={isExtend ? "Kaç gün" : "Kaç hak"}
            value={count}
            onChange={setCount}
            error={save.fieldError(isExtend ? "days" : "units")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <MoneyField
            label="Ücreti"
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
            hint="Boşsa ücretsizdir."
            isRequired={false}
          />
        </FormGridItem>
        {isExtend && (
          <FormGridItem span={12}>
            <WhyField
              value={reason}
              onChange={setReason}
              error={save.fieldError("reason")}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** What leaving on a day comes to (`enrollment.cancel.preview`). */
type RefundPreview = {
  readonly regime: RefundRegime;
  /** What the used part is measured in. */
  readonly basis: "rights" | "lesson_minutes" | "days";
  readonly used: number;
  readonly total: number;
  readonly contract: number;
  readonly paid: number;
  readonly nonRefundable: number;
  readonly earned: number;
  readonly deduction: number;
  readonly kept: number;
  readonly refund: number;
  readonly owed: number;
  /** The meals not eaten: a credit on the account beside the refund. */
  readonly absence: { readonly units: number; readonly amount: number };
  readonly halfDay: { readonly units: number; readonly amount: number };
  /** The last day the money may be given back. */
  readonly payBy: string | null;
};

/** Why the sum is what it is: the rule and its article (YASAL.md). */
const REGIME_TEXTS: Readonly<Record<RefundRegime, string>> = {
  meb: "MEB kurumlarında ücretin %10'u ve görülen kısım kesilir; başka kesinti yapılamaz (Özel Öğretim Yönetmeliği md. 56).",
  creche:
    "Kreşte ayrılıştan sonraki günlerin ücreti kesintisiz iade edilir (Kreş Yönetmeliği md. 49).",
  subscription:
    "Üyelikte kullanılmayan kısım kesintisiz iade edilir (6502 sayılı Kanun md. 52).",
};

/** "12 / 40 ders saati": how much of what was bought was used. */
const usedText = ({
  basis,
  used,
  total,
}: Pick<RefundPreview, "basis" | "used" | "total">): string => {
  if (basis === "rights") return `${String(used)} / ${String(total)} hak`;
  if (basis === "days") return `${String(used)} / ${String(total)} gün`;
  const hours = (minutes: number): string =>
    (minutes / 60).toLocaleString("tr-TR", { maximumFractionDigits: 1 });
  return `${hours(used)} / ${hours(total)} saat ders`;
};

/** İptal ve iade: what the law lets the business keep, before anything is written. */
const CancelDialog = ({
  enrollment,
  onClose,
  onSaved,
}: DialogProps): ReactElement => {
  const { call } = useEngine();
  const said = useSaid();
  const [on, setOn] = useState(today);
  const [reason, setReason] = useState("");
  const [payout, setPayout] = useState<RefundPayout>("cash");
  const save = useSave(["on", "reason", "payout"]);
  const seen = useLoad(
    () =>
      call<RefundPreview>("enrollment.cancel.preview", {
        enrollment: enrollment.id,
        on,
      }),
    [on]
  );
  const sum = seen.data;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`İptal ve iade · ${enrollment.name}`}
      submitLabel={
        sum !== null && sum.refund > 0 ? "İptal et ve iade yaz" : "İptal et"
      }
      isSubmitting={save.isSaving}
      isSubmitDisabled={sum === null}
      submitDisabledReason="Tutarlar çıkmadan iptal edilmez."
      isDirty={reason !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("enrollment.cancel", {
              enrollment: enrollment.id,
              on,
              reason: reason.trim(),
              payout,
            }),
          { reason: reason.trim() === "" && "Nedenini yazın." }
        );
        if (!isDone) return;
        onClose();
        onSaved();
        await said("Kayıt iptal edildi.", onSaved, () =>
          call("enrollment.cancel.reverse", {
            enrollment: enrollment.id,
            reason: "Geri alındı",
          })
        );
      }}
      size="standard"
      testId="cancel-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <DayField
            label="Ayrıldığı gün"
            value={on}
            onChange={setOn}
            error={save.fieldError("on")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <WhyField
            value={reason}
            onChange={setReason}
            error={save.fieldError("reason")}
          />
        </FormGridItem>
        {seen.error !== null && (
          <FormGridItem span={12}>
            <Alert tone="warning">{seen.error}</Alert>
          </FormGridItem>
        )}
        {sum !== null && (
          <>
            <FormGridItem span={12}>
              <TotalsList
                items={[
                  {
                    term: "Sözleşme ücreti",
                    description: formatMoney(sum.contract),
                  },
                  { term: "Ödenen", description: formatMoney(sum.paid) },
                  {
                    term: `Kullanılan (${usedText(sum)})`,
                    description: formatMoney(sum.earned),
                  },
                  ...(sum.nonRefundable > 0
                    ? [
                        {
                          term: "Kurumda kalan %10",
                          description: formatMoney(sum.nonRefundable),
                        },
                      ]
                    : []),
                  ...(sum.deduction > 0
                    ? [
                        {
                          term: "Geri alınan taahhüt indirimi",
                          description: formatMoney(sum.deduction),
                        },
                      ]
                    : []),
                  ...(sum.absence.amount > 0
                    ? [
                        {
                          term: `Gelinmeyen ${String(sum.absence.units)} günün iadesi (hesabına alacak)`,
                          description: formatMoney(sum.absence.amount),
                        },
                      ]
                    : []),
                  ...(sum.halfDay.amount > 0
                    ? [
                        {
                          term: `Gelinen ${String(sum.halfDay.units)} günün ek ücreti (hesabına borç)`,
                          description: formatMoney(sum.halfDay.amount),
                        },
                      ]
                    : []),
                  sum.owed > 0
                    ? {
                        term: "Kalan borcu",
                        description: formatMoney(sum.owed),
                        isTotal: true,
                      }
                    : {
                        term: "İade edilecek",
                        description: formatMoney(sum.refund),
                        isTotal: true,
                      },
                ]}
              />
              <p className="hd-membership-note">
                {REGIME_TEXTS[sum.regime]}
                {sum.deduction > 0 &&
                  " Taahhütlü üyelikte yararlanılan indirim geri alınır (Abonelik Yönetmeliği md. 16)."}
                {sum.payBy !== null &&
                  sum.refund > 0 &&
                  ` En geç ${formatDay(sum.payBy)} günü ödenir.`}
              </p>
            </FormGridItem>
            {sum.refund > 0 && (
              <FormGridItem span={12}>
                <Field label="Nasıl ödenecek">
                  {(props) => (
                    <ChipGroup<RefundPayout>
                      {...props}
                      label="Nasıl ödenecek"
                      options={[...REFUND_PAYOUTS]}
                      value={payout}
                      onChange={(next) => setPayout(next ?? payout)}
                    />
                  )}
                </Field>
              </FormGridItem>
            )}
          </>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Yenile: the same service again at today's price, from the day the old one is over. */
const RenewDialog = ({
  enrollments,
  startsOn: first,
  title,
  onClose,
  onRenewed,
}: {
  readonly enrollments: readonly string[];
  readonly startsOn: string;
  readonly title: string;
  readonly onClose: () => void;
  /** The new enrolments' ids. */
  readonly onRenewed: (made: readonly string[]) => void;
}): ReactElement => {
  const { call } = useEngine();
  const said = useSaid();
  const [startsOn, setStartsOn] = useState(first);
  const save = useSave(["startsOn"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={title}
      description="Aynı hizmet, bugünkü fiyatı ve aynı taksit sayısıyla yeniden yazılır."
      submitLabel="Yenile"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        let made: readonly { enrollment: string }[] = [];
        const isDone = await save.run(async () => {
          made = await call("enrollment.renew", { enrollments, startsOn });
        });
        if (!isDone) return;
        const ids = made.map(({ enrollment }) => enrollment);
        onClose();
        onRenewed(ids);
        await said(
          `${String(ids.length)} kayıt yenilendi.`,
          () => onRenewed([]),
          () => call("enrollment.takeBack", { enrollments: ids })
        );
      }}
      size="compact"
      testId="renew-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <DayField
            label="Yeni sürenin ilk günü"
            value={startsOn}
            onChange={setStartsOn}
            error={save.fieldError("startsOn")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** A flat the dues would start in (`enrollment.units.without`). */
type FlatWithout = {
  readonly unit: string;
  readonly name: string;
  readonly payer: string;
};
type Discounted = { readonly pct2: number | null };
/** What a flat's own discount is called: the whole of it is an exemption. */
const discountText = (pct2: number | null): string =>
  pct2 === null ? "–" : pct2 === 10_000 ? "Muaf" : formatPct(pct2 as never);
/** The cell a flat's discount is typed in: 1 to 100, empty for none. */
const discountCell = <Item,>(options: {
  readonly value: (row: Item) => number | null;
  readonly onSave: (
    row: Item,
    pct2: number | null
  ) => Promise<string | null> | string | null;
  readonly canEdit?: (row: Item) => boolean;
}): DataTableCellEdit<Item> =>
  numberCell<Item>({
    ...options,
    onSave: (row, typed) => options.onSave(row, typed === 0 ? null : typed),
    scaleDigits: 2,
    min: 0,
    max: 10_000,
    prefix: "%",
  });

/** The flats that would start, each with the discount it is to have. */
const FlatDiscounts = ({
  flats,
  discounts,
  onChange,
}: {
  readonly flats: readonly FlatWithout[];
  readonly discounts: ReadonlyMap<string, number>;
  readonly onChange: (discounts: ReadonlyMap<string, number>) => void;
}): ReactElement => {
  const { term } = useEngine();
  const [search, setSearch] = useState("");
  const { drawn, more } = useDrawn(search);
  const wanted = search.toLocaleLowerCase("tr");
  const found = flats.filter(({ name, payer }) =>
    `${name} ${payer}`.toLocaleLowerCase("tr").includes(wanted)
  );
  // A cell drops what was typed once its row carries it.
  const seen = found
    .slice(0, drawn)
    .map((flat) => ({ ...flat, pct2: discounts.get(flat.unit) ?? null }));
  return (
    <div className="hd-membership-stack">
      {flats.length > 20 && (
        <SearchField
          label={`${term("apartment")} ya da ad ara`}
          placeholder={`${term("apartment")} ya da ad`}
          query={search}
          onQueryChange={setSearch}
        />
      )}
      <DataTable<FlatWithout & Discounted>
        label="Aidatı başlayacak daireler"
        rows={seen}
        getRowKey={({ unit }) => unit}
        emptyMessage="Bu aidatı olmayan daire yok."
        columns={[
          {
            key: "name",
            readOnly: "computed",
            label: term("apartment"),
            isAlwaysVisible: true,
            render: ({ name }) => name,
          },
          {
            key: "payer",
            readOnly: "computed",
            label: "Ödeyen",
            render: ({ payer }) => payer,
          },
          {
            key: "discount",
            label: "İndirim (%)",
            isNumeric: true,
            isAlwaysVisible: true,
            edit: discountCell<FlatWithout & Discounted>({
              value: ({ pct2 }) => pct2,
              onSave: ({ unit }, pct2) => {
                const next = new Map(discounts);
                if (pct2 === null) next.delete(unit);
                else next.set(unit, pct2);
                onChange(next);
                return null;
              },
            }),
            render: ({ pct2 }) => discountText(pct2),
          },
        ]}
      />
      {found.length > LIST_ROWS && (
        <ListCount
          list={{
            data: { rows: seen, total: found.length },
            ...(seen.length < found.length ? { more } : {}),
          }}
        />
      )}
    </div>
  );
};

/** Dairelere aidat başlat: every flat that has none takes the dues from a day on. */
const UnitsDialog = ({
  onClose,
  onSaved,
}: {
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const said = useSaid();
  const [service, setService] = useState<Named | null>(null);
  const [startsOn, setStartsOn] = useState(today);
  const [discounts, setDiscounts] = useState<ReadonlyMap<string, number>>(
    new Map()
  );
  const chosen = service?.id ?? null;
  const flats = useLoad(
    () =>
      chosen === null || startsOn === ""
        ? Promise.resolve([])
        : call<readonly FlatWithout[]>("enrollment.units.without", {
            service: chosen,
            startsOn,
          }),
    [chosen, startsOn]
  );
  const save = useSave(["service", "startsOn"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Dairelere aidat başlat"
      description="Bu aidatı olmayan bütün dairelere, o gün oturan kiracı ya da malik adına yazılır. Az ödeyen ya da muaf daireye indirimini yazın; ötekileri boş bırakın."
      submitLabel="Aidatı başlat"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        let added: readonly string[] = [];
        const isDone = await save.run(
          async () => {
            ({ added } = await call<{ added: readonly string[] }>(
              "enrollment.units.enroll",
              {
                service: service?.id,
                startsOn,
                // One typed for a flat the day or the service has since left out is of no use.
                discounts: (flats.data ?? []).flatMap(({ unit }) => {
                  const pct2 = discounts.get(unit);
                  return pct2 === undefined ? [] : [{ unit, pct2 }];
                }),
              }
            ));
          },
          { service: service === null && `${term("service")} seçin.` }
        );
        if (!isDone) return;
        onClose();
        onSaved();
        await said(
          `${String(added.length)} daireye yazıldı.`,
          onSaved,
          ...(added.length === 0
            ? []
            : [() => call("enrollment.takeBack", { enrollments: added })])
        );
      }}
      isDirty={discounts.size > 0}
      testId="units-dues-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="catalog.service"
            label={term("service")}
            value={service}
            onChange={setService}
            filters={{ active: true }}
            placeholder="Ad"
            error={save.fieldError("service")}
            hint={`Aidat türündeki ${lower("service")}`}
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <DayField
            label="İlk gün"
            value={startsOn}
            onChange={setStartsOn}
            error={save.fieldError("startsOn")}
          />
        </FormGridItem>
        {service !== null && (
          <FormGridItem span={12}>
            {flats.error !== null && <Alert tone="danger">{flats.error}</Alert>}
            {flats.data !== null && (
              <FlatDiscounts
                flats={flats.data}
                discounts={discounts}
                onChange={setDiscounts}
              />
            )}
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export {
  CancelDialog,
  discountCell,
  discountText,
  EndFreezeDialog,
  ExtraDialog,
  FreezeDialog,
  RenewDialog,
  UnitsDialog,
};

import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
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
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  toast,
  TotalsList,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  DayField,
  NumberField,
  RecordChoice,
  today,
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
                          term: `Gelinmeyen ${String(sum.absence.units)} günün yemeği (hesabına alacak)`,
                          description: formatMoney(sum.absence.amount),
                        },
                      ]
                    : []),
                  ...(sum.halfDay.amount > 0
                    ? [
                        {
                          term: `Gelinen ${String(sum.halfDay.units)} ek yarım günün ücreti (hesabına borç)`,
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
  const save = useSave(["service", "startsOn"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Dairelere aidat başlat"
      description="Bu aidatı olmayan bütün dairelere, o gün oturan kiracı ya da malik adına yazılır."
      submitLabel="Aidatı başlat"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        let added: readonly string[] = [];
        const isDone = await save.run(
          async () => {
            ({ added } = await call<{ added: readonly string[] }>(
              "enrollment.units.enroll",
              { service: service?.id, startsOn }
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
      size="compact"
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
      </FormGrid>
    </WriteFormDialog>
  );
};

export {
  CancelDialog,
  EndFreezeDialog,
  ExtraDialog,
  FreezeDialog,
  RenewDialog,
  UnitsDialog,
};

import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { Wizard, WriteButton } from "@handijitcom/app-kit/react";
import {
  Alert,
  Button,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ReasonDialog } from "../dialogs/reason";
import {
  capital,
  DayField,
  today,
  useEngine,
  useSaid,
  useScreenNavigation,
} from "../kit";
import { PickTable } from "../pick";

type RunLine = {
  readonly enrollment: string;
  readonly name: string;
  readonly payer: string;
  readonly unit: string | null;
  readonly role: "owner" | "tenant" | null;
  readonly service: string;
  readonly isLeft: boolean;
  readonly isGroupless: boolean;
  readonly amount: number;
  readonly usedDays: number;
  readonly periodDays: number;
  readonly frozenDays: number;
  readonly before: number | null;
  readonly usage: readonly {
    readonly kind: "refund" | "charge";
    readonly units: number;
  }[];
  readonly total: number;
};
/** How many times last month's dues are worth a look before they are written. */
const LEAP = 3;
type Preview = {
  readonly token: string;
  readonly lines: readonly RunLine[];
  readonly charged: number;
  readonly frozen: readonly { readonly name: string }[];
  readonly skipped: readonly { readonly name: string }[];
  readonly exempt: readonly { readonly name: string; readonly unit: string }[];
  readonly unset: readonly string[];
};
type Posted = {
  readonly month: string;
  readonly on: string;
  readonly count: number;
  readonly total: number;
  readonly open: number;
};

/** The month after this one: what is written ahead. */
const nextMonth = (): string => {
  const [year, month] = today().split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7);
};
/** The fifth of the month; of one gone by, today: a debt is not born late. */
const dueDayOf = (month: string): string =>
  `${month}-05` < today() ? today() : `${month}-05`;
const goneOf = ({ lines }: Preview): ReadonlySet<string> =>
  new Set(
    lines.flatMap(({ enrollment, isLeft }) => (isLeft ? [enrollment] : []))
  );
const monthName = (month: string): string =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

const ROLES = { owner: "malik", tenant: "kiracı" };

/** How a line was reckoned: the plain price, or by days not yet joined, frozen, meals not eaten. */
const whyOf = (
  line: RunLine,
  lower: (key: string) => string,
  noGroup: string
): string =>
  [
    line.isLeft ? "Ayrıldı" : null,
    line.isGroupless ? noGroup : null,
    line.amount === 0 ? "Bu ay aidat yok" : null,
    line.amount > 0 && line.usedDays < line.periodDays
      ? `${String(line.usedDays)}/${String(line.periodDays)} gün`
      : null,
    line.amount > 0 && line.frozenDays > 0
      ? `${String(line.frozenDays)} gün dondurulmuş`
      : null,
    ...line.usage.map(({ kind, units }) =>
      kind === "refund"
        ? `${String(units)} gün ${lower("dayRefund")}`
        : `${String(units)} ${lower("dayCharge")}`
    ),
  ]
    .filter(Boolean)
    .join(" · ") || "Sabit tutar";

/** Toplu aidat: a month's dues seen line by line before they are written, or taken back whole. */
const DuesRunPage = (): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useScreenNavigation();
  const said = useSaid();
  const [month, setMonth] = useState(nextMonth);
  const [dueOn, setDueOn] = useState(() => dueDayOf(nextMonth()));
  const [read, setRead] = useState<Preview | null>(null);
  const [step, setStep] = useState<number | null>(null);
  // Next month is what is written nearly always: its lines are read before anything is asked.
  const first = useLoad(
    () => call<Preview>("billing.run.preview", { month: nextMonth() }),
    []
  );
  const preview = read ?? first.data;
  // Null: untouched, all but those who are gone.
  const [picked, setLeft] = useState<ReadonlySet<string> | null>(null);
  const gone = preview === null ? new Set<string>() : goneOf(preview);
  const left = picked ?? gone;
  const [reversing, setReversing] = useState<Posted | null>(null);
  const posted = useLoad(() => call<readonly Posted[]>("billing.run.list"), []);
  const lines = (preview?.lines ?? []).filter(
    ({ enrollment }) => !left.has(enrollment)
  );
  const leaps = lines.filter(
    ({ amount, before }) => before !== null && amount >= before * LEAP
  );
  const hasUnits = (preview?.lines ?? []).some(({ unit }) => unit !== null);
  const total = lines.reduce((sum, line) => sum + line.total, 0);
  const toDues = (): void => navigation.navigate({ view: "dues", tab: "due" });
  return (
    <>
      <Wizard
        title="Toplu aidat"
        finishLabel={`${String(lines.length)} aidatı yaz`}
        onCancel={toDues}
        isDirty={read !== null || picked !== null}
        isLoading={first.isLoading && first.data === null}
        error={first.error}
        onRetry={first.reload}
        stepIndex={step ?? ((first.data?.lines.length ?? 0) > 0 ? 1 : 0)}
        onStepChange={setStep}
        testId="dues-run"
        steps={[
          {
            id: "month",
            reads: [posted],
            label: "Ay",
            render: () => (
              <div className="hd-membership-stack">
                <FormGrid>
                  <FormGridItem span={6}>
                    <Field label="Hangi ayın aidatı" isRequired>
                      {(props) => (
                        <Input
                          {...props}
                          type="month"
                          value={month}
                          onChange={(event) => {
                            const next = event.target.value;
                            setMonth(next);
                            if (next !== "") setDueOn(dueDayOf(next));
                          }}
                        />
                      )}
                    </Field>
                  </FormGridItem>
                  <FormGridItem span={6}>
                    <DayField
                      label="Son ödeme günü"
                      value={dueOn}
                      onChange={setDueOn}
                      min={today()}
                    />
                  </FormGridItem>
                </FormGrid>
                {(posted.data ?? []).length > 0 && (
                  <DataTable<Posted>
                    label="Yazılmış aidatlar"
                    rows={posted.data ?? []}
                    getRowKey={(row) => `${row.month} ${row.on}`}
                    columns={[
                      {
                        key: "month",
                        readOnly: "final" as const,
                        label: "Yazılmış aylar",
                        isAlwaysVisible: true,
                        render: (row) => monthName(row.month),
                      },
                      {
                        key: "on",
                        readOnly: "final" as const,
                        label: "Yazıldığı gün",
                        render: (row) => formatDay(row.on),
                      },
                      {
                        key: "count",
                        readOnly: "final" as const,
                        label: "Kişi",
                        isNumeric: true,
                        render: (row) => row.count,
                      },
                      {
                        key: "total",
                        readOnly: "computed" as const,
                        label: "Tutar",
                        isMoney: true,
                        render: (row) => formatMoney(row.total),
                      },
                      {
                        key: "open",
                        readOnly: "computed" as const,
                        label: "Ödenmeyen",
                        isMoney: true,
                        render: (row) => formatMoney(row.open),
                      },
                      {
                        key: "back",
                        srLabel: "Geri al",
                        align: "end",
                        render: (row) => (
                          <WriteButton
                            type="button"
                            variant={UIVariant.SECONDARY}
                            size={UISize.SMALL}
                            onClick={() => setReversing(row)}
                          >
                            Geri al
                          </WriteButton>
                        ),
                      },
                    ]}
                  />
                )}
              </div>
            ),
            validate: async () => {
              if (month === "") return "Ayı seçin.";
              const next = await call<Preview>("billing.run.preview", {
                month,
              });
              setRead(next);
              setLeft(null);
              return next.lines.length === 0
                ? next.charged > 0
                  ? `${monthName(month)} aidatı zaten yazılmış.`
                  : "Bu ay aidat yazılacak kimse yok."
                : null;
            },
          },
          {
            id: "lines",
            reads: [first],
            label: "Kontrol",
            render: () => (
              <div className="hd-membership-stack">
                <p className="hd-membership-note">
                  {`${monthName(month)} · ${String(lines.length)} kişi · toplam ${formatMoney(total)} · son ödeme ${formatDay(dueOn)}`}
                </p>
                {(preview?.charged ?? 0) > 0 && (
                  <Alert tone="info">
                    {`${String(preview?.charged)} kişinin bu ayki aidatı daha önce yazılmış; aidat yeniden yazılmaz.`}
                  </Alert>
                )}
                {(preview?.frozen.length ?? 0) > 0 && (
                  <Alert tone="info">
                    {`Ay boyunca dondurulmuş, aidat yazılmaz: ${(preview?.frozen ?? []).map(({ name }) => name).join(", ")}`}
                  </Alert>
                )}
                {(preview?.skipped.length ?? 0) > 0 && (
                  <Alert tone="info">
                    {`İlk ayı yazılmasın denmiş, aidat yazılmaz: ${(preview?.skipped ?? []).map(({ name }) => name).join(", ")}`}
                  </Alert>
                )}
                {(preview?.exempt.length ?? 0) > 0 && (
                  <Alert tone="info">
                    {`Muaf, aidat yazılmaz: ${(preview?.exempt ?? []).map(({ name, unit }) => `${unit} ${name}`).join(", ")}`}
                  </Alert>
                )}
                {(preview?.unset.length ?? 0) > 0 && (
                  <Alert
                    tone="warning"
                    action={
                      <Button
                        type="button"
                        onClick={() =>
                          navigation.navigate({ view: "enrollments" })
                        }
                      >
                        Aidat başlat
                      </Button>
                    }
                  >
                    {`Aidatı başlamamış ${lower("apartment")}: ${(preview?.unset ?? []).join(", ")}`}
                  </Alert>
                )}
                {leaps.length > 0 && (
                  <Alert tone="warning">
                    {`Geçen aydan çok yüksek, fiyatını denetleyin: ${leaps.map(({ name, before, amount }) => `${name} (${formatMoney(before ?? 0)} yerine ${formatMoney(amount)})`).join(", ")}`}
                  </Alert>
                )}
                {gone.size > 0 && (
                  <Alert tone="warning">
                    {`Ayrılmış ama kaydı süren, seçili gelmeyenler: ${(
                      preview?.lines ?? []
                    )
                      .filter(({ isLeft }) => isLeft)
                      .map(({ name }) => name)
                      .join(", ")}. Aidatı durdurmak için kaydını iptal edin.`}
                  </Alert>
                )}
                <PickTable<RunLine>
                  label="Yazılacak aidatlar"
                  rows={preview?.lines ?? []}
                  keyOf={(row) => row.enrollment}
                  nameOf={(row) =>
                    row.unit === null ? row.name : `${row.unit} ${row.name}`
                  }
                  {...(hasUnits
                    ? { searchLabel: `${term("apartment")} ya da ad` }
                    : {})}
                  left={left}
                  onChange={setLeft}
                  emptyMessage="Yazılacak aidat yok."
                  columns={[
                    ...(hasUnits
                      ? [
                          {
                            key: "unit",
                            readOnly: "computed" as const,
                            label: term("apartment"),
                            isAlwaysVisible: true,
                            render: (row: RunLine) => row.unit ?? "–",
                          },
                        ]
                      : []),
                    {
                      key: "name",
                      readOnly: "computed" as const,
                      label: term("person"),
                      isAlwaysVisible: true,
                      render: (row) => row.name,
                    },
                    {
                      key: "payer",
                      readOnly: "computed" as const,
                      label: "Ödeyen",
                      render: (row) =>
                        row.role === null
                          ? row.payer
                          : `${row.payer} (${ROLES[row.role]})`,
                    },
                    {
                      key: "service",
                      readOnly: "computed" as const,
                      label: term("service"),
                      render: (row) => row.service,
                    },
                    {
                      key: "why",
                      readOnly: "computed" as const,
                      label: "Nasıl hesaplandı",
                      render: (row) =>
                        whyOf(row, lower, `${capital(lower("group.acc"))} yok`),
                    },
                    {
                      key: "total",
                      readOnly: "computed" as const,
                      label: "Tutar",
                      isMoney: true,
                      render: (row) => formatMoney(row.total),
                    },
                  ]}
                />
              </div>
            ),
            validate: () =>
              lines.length === 0 ? "En az bir satır seçin." : null,
          },
        ]}
        onFinish={async () => {
          const { count } = await call<{ count: number }>("billing.run.post", {
            month,
            token: preview?.token,
            dueOn,
            exclude: [...left],
          });
          toDues();
          await said(
            `${String(count)} kişiye ${monthName(month)} aidatı yazıldı.`,
            toDues,
            () =>
              call("billing.run.reverse", {
                month,
                on: today(),
                reason: "Geri alındı",
              })
          );
        }}
      />
      {reversing !== null && (
        <ReasonDialog
          title={`${monthName(reversing.month)} aidatını geri al`}
          description="Ödemesi alınmış satırlar yerinde kalır, ötekiler ters kayıtla kapanır."
          submitLabel="Geri al"
          onClose={() => setReversing(null)}
          onSubmit={async (reason) => {
            const { reversed, kept } = await call<{
              reversed: number;
              kept: number;
            }>("billing.run.reverse", {
              month: reversing.month,
              on: reversing.on,
              reason,
            });
            toast.success(`${String(reversed)} aidat geri alındı.`, {
              ...(kept === 0
                ? {}
                : {
                    description: `Ödemesi alınmış ${String(kept)} satır yerinde kaldı.`,
                  }),
            });
            posted.reload();
          }}
        />
      )}
    </>
  );
};

export { DuesRunPage, monthName };

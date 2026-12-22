import { formatDay } from "@handijitcom/app-kit";
import type { ProgramSheets } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  Wizard,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  Alert,
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Select,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ReasonDialog } from "../dialogs/reason";
import { attempt, LIST_LIMIT, RecordChoice, useEngine, useSave } from "../kit";
import type { Named, Page } from "../kit";
import { ListScreen, listTab } from "../list";
import { PickTable } from "../pick";
import type { BankTab } from "../routes";

type Line = {
  readonly id: string;
  readonly version: number;
  readonly date: string;
  readonly amount: number;
  readonly remaining: number;
  readonly description: string;
  readonly status: "waiting" | "partial" | "matched" | "ignored";
  readonly sender: string | null;
  readonly suggested: {
    readonly account: string;
    readonly name: string;
    readonly isSure: boolean;
  } | null;
};
type Mapping = Readonly<Record<string, number | null>>;
type Read = {
  readonly headers: readonly string[];
  readonly fields: readonly {
    readonly key: string;
    readonly label: string;
    readonly isRequired: boolean;
  }[];
  readonly mapping: Mapping;
  readonly isRemembered: boolean;
  readonly count: number;
  readonly known: number;
  readonly from: string | null;
  readonly to: string | null;
  readonly issues: readonly {
    readonly row: number;
    readonly message: string;
  }[];
};
type BankFile = {
  readonly name: string;
  readonly rows: ProgramSheets["sheets"][number]["rows"];
};
type Added = {
  readonly id: string | null;
  readonly added: number;
  readonly known: number;
};

const STATUS: Readonly<
  Record<Line["status"], { readonly label: string; readonly tone: StatusTone }>
> = {
  waiting: { label: "Bekliyor", tone: "warning" },
  partial: { label: "Kısmen eşleşti", tone: "warning" },
  matched: { label: "Eşleşti", tone: "info" },
  ignored: { label: "Dışarıda", tone: "neutral" },
};
const TABS: readonly {
  readonly id: BankTab;
  readonly label: string;
  readonly statuses?: readonly Line["status"][];
  readonly empty: string;
}[] = [
  {
    id: "waiting",
    label: "Bekleyen",
    statuses: ["waiting", "partial"],
    empty: "Eşleşmeyi bekleyen satır yok.",
  },
  {
    id: "matched",
    label: "Eşleşen",
    statuses: ["matched"],
    empty: "Eşleşen satır yok.",
  },
  {
    id: "ignored",
    label: "Dışarıda bırakılan",
    statuses: ["ignored"],
    empty: "Dışarıda bırakılan satır yok.",
  },
  { id: "all", label: "Tümü", empty: "Henüz ekstre yüklenmedi." },
];

/** Whose payment a line is, or what was paid with it. */
const MatchDialog = ({
  line,
  onClose,
  onDone,
}: {
  readonly line: Line;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const isIn = line.amount > 0;
  const [picked, setPicked] = useState<Named | null>(
    line.suggested === null
      ? null
      : { id: line.suggested.account, name: line.suggested.name }
  );
  const save = useSave(["picked"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={isIn ? "Kimin ödemesi" : "Ne için ödendi"}
      description={`${formatDay(line.date)} · ${formatMoney(Math.abs(line.remaining))} · ${line.description}`}
      submitLabel={isIn ? "Tahsilat yaz" : "Gider yaz"}
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("treasury.statement.match", {
              decisions: [
                {
                  line: line.id,
                  ...(isIn
                    ? { account: picked?.id }
                    : { category: picked?.id }),
                },
              ],
            }),
          {
            picked:
              picked === null &&
              (isIn ? "Kimin ödediğini seçin." : "Kalemi seçin."),
          }
        );
        if (!isDone) return;
        toast.success(isIn ? "Tahsilat yazıldı." : "Gider yazıldı.");
        onDone();
      }}
      size="compact"
      testId="match-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel={isIn ? "party.account" : "treasury.category"}
            label={isIn ? "Ödeyen" : term("cashCategory")}
            placeholder={isIn ? "Ad ya da telefon" : "Ad"}
            {...(isIn ? {} : { filters: { kind: ["expense"] } })}
            value={picked}
            onChange={setPicked}
            error={save.fieldError("picked")}
            isRequired
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** The payments the program is sure of, all taken in at first; written with one press. */
const SureDialog = ({
  lines,
  onClose,
  onDone,
}: {
  readonly lines: readonly Line[];
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const save = useSave();
  const taken = lines.filter(({ id }) => !left.has(id));
  const total = taken.reduce((sum, { remaining }) => sum + remaining, 0);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Kesin eşleşenler"
      description={`${String(taken.length)} satır · toplam ${formatMoney(total)}. Ötekiler Bekleyen sekmesinde kalır.`}
      submitLabel="Tahsilatları yaz"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("treasury.statement.match", {
              decisions: taken.map(({ id, suggested }) => ({
                line: id,
                account: suggested?.account,
              })),
            }),
          { lines: taken.length === 0 && "En az bir satır seçin." }
        );
        if (!isDone) return;
        toast.success(`${String(taken.length)} tahsilat yazıldı.`);
        onDone();
      }}
      size="standard"
      testId="sure-dialog"
    >
      <PickTable<Line>
        label="Kesin eşleşenler"
        rows={lines}
        keyOf={({ id }) => id}
        nameOf={({ suggested }) => suggested?.name ?? ""}
        left={left}
        onChange={setLeft}
        emptyMessage="Kesin eşleşen satır yok."
        columns={[
          { key: "date", label: "Tarih", render: (row) => formatDay(row.date) },
          {
            key: "name",
            label: "Ödeyen",
            isAlwaysVisible: true,
            render: (row) => row.suggested?.name,
          },
          {
            key: "description",
            label: "Açıklama",
            render: (row) => row.description,
          },
          {
            key: "amount",
            label: "Tutar",
            isMoney: true,
            render: (row) => formatMoney(row.remaining),
          },
        ]}
      />
    </WriteFormDialog>
  );
};

/** Banka ekstresi: the lines a bank brought, each matched to its payer or its kind of expense. */
const BankPage = ({
  tab = "waiting",
}: {
  readonly tab?: BankTab;
}): ReactElement => {
  const { call, client } = useEngine();
  const [revision, setRevision] = useState(0);
  const [file, setFile] = useState<
    (BankFile & { readonly banks: readonly Named[] }) | null
  >(null);
  const [sure, setSure] = useState<readonly Line[] | null>(null);
  const [act, setAct] = useState<{
    readonly kind: "match" | "ignore" | "unmatch";
    readonly line: Line;
  } | null>(null);
  const again = (): void => {
    setAct(null);
    setRevision((round) => round + 1);
  };
  const lines = (query: object): Promise<Page<Line>> =>
    call<Page<Line>>("treasury.statement.lines", query);
  const small = (label: string, onClick: () => void): ReactElement => (
    <WriteButton
      type="button"
      variant={UIVariant.SECONDARY}
      size={UISize.SMALL}
      onClick={onClick}
    >
      {label}
    </WriteButton>
  );
  /** Shows the lines the program is sure of; answers whether there is any. */
  const showSure = async (statement?: string): Promise<boolean> => {
    const { rows } = await lines({
      statuses: ["waiting", "partial"],
      ...(statement === undefined ? {} : { statement }),
      limit: 500,
    });
    const found = rows.filter(({ suggested }) => suggested?.isSure === true);
    setSure(found.length === 0 ? null : found);
    return found.length > 0;
  };
  const matchSure = (): Promise<void> =>
    attempt(async () => {
      if (!(await showSure()))
        toast.info(
          "Kesin önerisi olan satır yok; satırları tek tek eşleştirin."
        );
    });
  const added = async ({ id, added: count, known }: Added): Promise<void> => {
    setFile(null);
    again();
    toast.success(`${String(count)} satır alındı.`, {
      ...(known === 0
        ? {}
        : { description: `${String(known)} satır daha önce alınmıştı.` }),
    });
    if (id !== null) await showSure(id);
  };
  // The file is asked at once; a bank whose columns are known has nothing else to be asked.
  const upload = (): Promise<void> =>
    attempt(async () => {
      const { rows } = await call<Page>("treasury.account:list", {
        limit: LIST_LIMIT,
      });
      const banks = rows
        .filter((row) => row["kind"] !== "cash")
        .map((row) => ({ id: row.id, name: String(row["name"]) }));
      const [only, other] = banks;
      if (only === undefined) {
        toast.info(
          "Önce Kasa ve giderler › Kasa ve bankalar sekmesinden banka hesabını ekleyin."
        );
        return;
      }
      const { sheets, fileName } = await client.transfer.readSheet();
      const [sheet] = sheets;
      if (sheet === undefined) return;
      const picked = { name: fileName ?? sheet.name, rows: sheet.rows };
      if (other === undefined) {
        const seen = await call<Read>("treasury.statement.read", {
          account: only.id,
          rows: picked.rows,
        });
        if (seen.isRemembered && seen.count > 0 && seen.issues.length === 0) {
          await added(
            await call<Added>("treasury.statement.add", {
              account: only.id,
              rows: picked.rows,
              fileName: picked.name,
            })
          );
          return;
        }
      }
      setFile({ ...picked, banks });
    });
  if (file !== null)
    return (
      <BankFileWizard
        file={file}
        banks={file.banks}
        onClose={() => setFile(null)}
        onAdded={(answer) => void attempt(() => added(answer))}
      />
    );
  return (
    <>
      <ListScreen
        title="Banka ekstresi"
        activeId={tab}
        routeOf={(id) => ({ view: "bank", tab: id as BankTab })}
        revision={revision}
        testId="bank"
        moreActions={[
          {
            id: "sure",
            label: "Kesin önerileri eşleştir",
            isWrite: true,
            onSelect: () => void matchSure(),
          },
        ]}
        tabs={TABS.map(({ id, label, statuses, empty }) =>
          listTab<Line>({
            id,
            label,
            source: async ({ search, limit }) => {
              const page = await lines({
                ...(statuses === undefined ? {} : { statuses }),
                limit: search === undefined ? limit : 500,
              });
              if (search === undefined) return page;
              const words = search.toLocaleLowerCase("tr");
              const rows = page.rows.filter((row) =>
                `${row.description} ${row.sender ?? ""}`
                  .toLocaleLowerCase("tr")
                  .includes(words)
              );
              return { rows: rows.slice(0, LIST_LIMIT), total: rows.length };
            },
            noun: "satır",
            empty,
            placeholder: "Gönderen ya da açıklama",
            add: {
              label: "Ekstre yükle",
              onClick: () => void upload(),
            },
            columns: [
              {
                key: "date",
                label: "Tarih",
                render: (row) => formatDay(row.date),
              },
              {
                key: "description",
                label: "Açıklama",
                isAlwaysVisible: true,
                render: (row) => row.description,
              },
              {
                key: "sender",
                label: "Gönderen",
                render: (row) => row.sender ?? "–",
              },
              {
                key: "amount",
                label: "Tutar",
                isMoney: true,
                render: (row) => formatMoney(row.amount),
              },
              {
                key: "suggested",
                label: "Öneri",
                render: (row) =>
                  row.suggested === null
                    ? "–"
                    : `${row.suggested.name}${row.suggested.isSure ? "" : " (emin değil)"}`,
              },
              {
                key: "status",
                label: "Durum",
                render: (row) => (
                  <StatusBadge tone={STATUS[row.status].tone}>
                    {STATUS[row.status].label}
                  </StatusBadge>
                ),
              },
              {
                key: "act",
                srLabel: "İşlemler",
                align: "end",
                render: (line) => (
                  <span className="hd-membership-actions">
                    {line.status === "ignored" ? (
                      small(
                        "Geri getir",
                        () =>
                          void attempt(async () => {
                            await call("treasury.statement.restore", {
                              line: line.id,
                              version: line.version,
                            });
                            again();
                          })
                      )
                    ) : line.status === "matched" ? (
                      small("Eşleşmeyi geri al", () =>
                        setAct({ kind: "unmatch", line })
                      )
                    ) : (
                      <>
                        {small("Eşleştir", () =>
                          setAct({ kind: "match", line })
                        )}
                        {small("Dışarıda bırak", () =>
                          setAct({ kind: "ignore", line })
                        )}
                      </>
                    )}
                  </span>
                ),
              },
            ],
          })
        )}
      />
      {sure !== null && (
        <SureDialog
          lines={sure}
          onClose={() => setSure(null)}
          onDone={() => {
            setSure(null);
            again();
          }}
        />
      )}
      {act?.kind === "match" && (
        <MatchDialog
          line={act.line}
          onClose={() => setAct(null)}
          onDone={again}
        />
      )}
      {(act?.kind === "ignore" || act?.kind === "unmatch") && (
        <ReasonDialog
          title={
            act.kind === "ignore"
              ? "Satırı dışarıda bırak"
              : "Eşleşmeyi geri al"
          }
          description={
            act.kind === "ignore"
              ? "Satır hiçbir hesaba yazılmaz; Geri getir ile döner."
              : "Bu satırla yazılan tahsilat ya da gider ters kayıtla geri alınır."
          }
          submitLabel={act.kind === "ignore" ? "Dışarıda bırak" : "Geri al"}
          onClose={() => setAct(null)}
          onSubmit={async (reason) => {
            await (act.kind === "ignore"
              ? call("treasury.statement.ignore", {
                  line: act.line.id,
                  version: act.line.version,
                  reason,
                })
              : call("treasury.statement.unmatch", {
                  line: act.line.id,
                  reason,
                }));
            toast.success(
              act.kind === "ignore"
                ? "Satır dışarıda bırakıldı."
                : "Eşleşme geri alındı."
            );
            again();
          }}
        />
      )}
    </>
  );
};

/**
 * Ekstre yükle, when something is left to ask: whose file it is with several banks, and its columns
 * the first time (remembered by the bank).
 */
const BankFileWizard = ({
  file,
  banks,
  onClose,
  onAdded,
}: {
  readonly file: BankFile;
  readonly banks: readonly Named[];
  readonly onClose: () => void;
  readonly onAdded: (added: Added) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [only] = banks.length === 1 ? banks : [];
  const [bank, setBank] = useState<string | null>(only?.id ?? null);
  const [own, setRead] = useState<Read | null>(null);
  const [step, setStep] = useState(only === undefined ? 0 : 1);
  const readAs = (account: string, mapping?: Mapping): Promise<Read> =>
    call<Read>("treasury.statement.read", {
      account,
      rows: file.rows,
      ...(mapping === undefined ? {} : { mapping }),
    });
  const first = useLoad(
    () => (only === undefined ? Promise.resolve(null) : readAs(only.id)),
    []
  );
  const read = own ?? first.data;
  return (
    <Wizard
      title="Ekstre yükle"
      finishLabel="Satırları al"
      onCancel={onClose}
      isDirty
      isLoading={first.isLoading}
      error={first.error}
      onRetry={first.reload}
      stepIndex={step}
      onStepChange={setStep}
      testId="bank-file"
      steps={[
        {
          id: "bank",
          label: "Banka",
          render: () => (
            <Field label="Hangi bankanın ekstresi" isRequired hint={file.name}>
              {({ id }) => (
                <ChipGroup<string>
                  id={id}
                  label="Hangi bankanın ekstresi"
                  options={banks.map(({ id: value, name }) => ({
                    value,
                    label: name,
                  }))}
                  value={bank}
                  onChange={setBank}
                />
              )}
            </Field>
          ),
          validate: async () => {
            if (bank === null) return "Bankayı seçin.";
            setRead(await readAs(bank));
            return null;
          },
        },
        {
          id: "columns",
          label: "Sütunlar",
          description:
            "Bir kez eşleştirilir; aynı bankanın sonraki dosyasında hatırlanır.",
          render: () =>
            read === null ? null : (
              <div className="hd-membership-stack">
                <FormGrid>
                  {read.fields.map(({ key, label, isRequired }) => (
                    <FormGridItem key={key} span={4}>
                      <Field label={label} isRequired={isRequired}>
                        {(props) => (
                          <Select<string>
                            {...props}
                            label={label}
                            placeholder="Yok"
                            options={[
                              { value: "", label: "Yok" },
                              ...read.headers.map((header, index) => ({
                                value: String(index),
                                label:
                                  header === ""
                                    ? `Sütun ${String(index + 1)}`
                                    : header,
                              })),
                            ]}
                            value={
                              typeof read.mapping[key] === "number"
                                ? String(read.mapping[key])
                                : ""
                            }
                            onChange={(value) =>
                              void attempt(async () => {
                                setRead(
                                  await readAs(String(bank), {
                                    ...read.mapping,
                                    [key]: value === "" ? null : Number(value),
                                  })
                                );
                              })
                            }
                          />
                        )}
                      </Field>
                    </FormGridItem>
                  ))}
                </FormGrid>
                <Alert tone={read.count === 0 ? "warning" : "info"}>
                  {read.count === 0
                    ? "Okunan satır yok; tarih ve tutar sütunlarını seçin."
                    : [
                        `${String(read.count)} satır okundu`,
                        ...(read.from === null || read.to === null
                          ? []
                          : [
                              `${formatDay(read.from)} – ${formatDay(read.to)}`,
                            ]),
                        ...(read.known === 0
                          ? []
                          : [
                              `${String(read.known)} satır daha önce alınmış, yeniden alınmaz`,
                            ]),
                        ...(read.issues.length === 0
                          ? []
                          : [
                              `${String(read.issues.length)} satır okunamadı (ilki ${String(read.issues[0]?.row)}. satır: ${read.issues[0]?.message ?? ""})`,
                            ]),
                      ].join(" · ")}
                </Alert>
              </div>
            ),
          validate: () =>
            (read?.count ?? 0) === 0
              ? "Tarih ve tutar sütunlarını seçin."
              : null,
        },
      ]}
      onFinish={async () => {
        onAdded(
          await call<Added>("treasury.statement.add", {
            account: bank,
            rows: file.rows,
            mapping: read?.mapping,
            fileName: file.name,
          })
        );
      }}
    />
  );
};

export { BankPage };

import { formatDay } from "@handijitcom/app-kit";
import type { ProgramSheets } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  useNavigation,
  Wizard,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  Alert,
  Button,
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
import type { BankTab, Route } from "../routes";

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
  readonly count: number;
  readonly known: number;
  readonly from: string | null;
  readonly to: string | null;
  readonly issues: readonly {
    readonly row: number;
    readonly message: string;
  }[];
};
type Cells = ProgramSheets["sheets"][number]["rows"];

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

/** Banka ekstresi: the lines a bank brought, each matched to its payer or its kind of expense. */
const BankPage = ({
  tab = "waiting",
}: {
  readonly tab?: BankTab;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [revision, setRevision] = useState(0);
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
  const matchSure = (): Promise<void> =>
    attempt(async () => {
      const { rows } = await lines({
        statuses: ["waiting", "partial"],
        limit: 500,
      });
      const sure = rows.flatMap(({ id, suggested }) =>
        suggested?.isSure === true
          ? [{ line: id, account: suggested.account }]
          : []
      );
      if (sure.length === 0) {
        toast.info(
          "Kesin önerisi olan satır yok; satırları tek tek eşleştirin."
        );
        return;
      }
      await call("treasury.statement.match", { decisions: sure });
      toast.success(`${String(sure.length)} satır tahsilat yazıldı.`);
      again();
    });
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
              onClick: () => navigation.navigate({ view: "bank-file" }),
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

/** Ekstre yükle: the bank's file, its columns (remembered by the bank), what is new in it. */
const BankFilePage = (): ReactElement => {
  const { call, client } = useEngine();
  const navigation = useNavigation<Route>();
  const [bank, setBank] = useState<string | null>(null);
  const [file, setFile] = useState<{
    readonly name: string;
    readonly rows: Cells;
  } | null>(null);
  const [read, setRead] = useState<Read | null>(null);
  const banks = useLoad(
    () => call<Page>("treasury.account:list", { limit: LIST_LIMIT }),
    []
  );
  const offered = (banks.data?.rows ?? []).filter(
    (row) => row["kind"] !== "cash"
  );
  const chosen =
    bank ?? (offered.length === 1 ? (offered[0]?.id ?? null) : null);
  const readWith = async (mapping?: Mapping): Promise<Read> => {
    const answer = await call<Read>("treasury.statement.read", {
      account: chosen,
      rows: file?.rows,
      ...(mapping === undefined ? {} : { mapping }),
    });
    setRead(answer);
    return answer;
  };
  const leave = (): void => navigation.navigate({ view: "bank" });
  const pick = (): Promise<void> =>
    attempt(async () => {
      const { sheets, fileName } = await client.transfer.readSheet();
      const [sheet] = sheets;
      if (sheet !== undefined)
        setFile({ name: fileName ?? sheet.name, rows: sheet.rows });
    });
  return (
    <Wizard
      title="Ekstre yükle"
      finishLabel="Satırları al"
      onCancel={leave}
      isDirty={file !== null}
      testId="bank-file"
      steps={[
        {
          id: "file",
          label: "Dosya",
          render: () => (
            <FormGrid>
              <FormGridItem span={12}>
                <Field
                  label="Hangi bankanın ekstresi"
                  isRequired
                  {...(offered.length === 0 && banks.data !== null
                    ? {
                        hint: "Önce Kasa ve giderler › Kasa ve bankalar sekmesinden banka hesabını ekleyin.",
                      }
                    : {})}
                >
                  {({ id }) => (
                    <ChipGroup<string>
                      id={id}
                      label="Hangi bankanın ekstresi"
                      options={offered.map((row) => ({
                        value: row.id,
                        label: String(row["name"]),
                      }))}
                      value={chosen}
                      onChange={setBank}
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={12}>
                <Field
                  label="Ekstre dosyası"
                  isRequired
                  hint="Bankanın sitesinden indirilen Excel ya da CSV dosyası."
                >
                  {({ id }) => (
                    <span className="hd-membership-actions">
                      <Button
                        id={id}
                        type="button"
                        variant={UIVariant.SECONDARY}
                        onClick={() => void pick()}
                      >
                        Dosya seç
                      </Button>
                      {file !== null && (
                        <span className="hd-membership-note">{file.name}</span>
                      )}
                    </span>
                  )}
                </Field>
              </FormGridItem>
            </FormGrid>
          ),
          validate: async () => {
            if (chosen === null) return "Bankayı seçin.";
            if (file === null) return "Dosyayı seçin.";
            await readWith();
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
                                await readWith({
                                  ...read.mapping,
                                  [key]: value === "" ? null : Number(value),
                                });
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
        const { added, known } = await call<{ added: number; known: number }>(
          "treasury.statement.add",
          {
            account: chosen,
            rows: file?.rows,
            mapping: read?.mapping,
            fileName: file?.name,
          }
        );
        toast.success(`${String(added)} satır alındı.`, {
          ...(known === 0
            ? {}
            : { description: `${String(known)} satır daha önce alınmıştı.` }),
        });
        leave();
      }}
    />
  );
};

export { BankFilePage, BankPage };

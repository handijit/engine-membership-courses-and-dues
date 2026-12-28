import { formatDay } from "@handijitcom/app-kit";
import {
  MessageButton,
  MessageDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  LeaveQuestion,
  Page as Screen,
  PatternState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { MESSAGE_TEXTS } from "@handijitcom/engine-membership-courses-and-dues";
import type { LogKind } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Button,
  DataTable,
  DateField,
  Field,
  Modal,
  Select,
  StatusBadge,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { WriteGrid } from "../grid";
import {
  attempt,
  emptyText,
  today,
  useEngine,
  useFresh,
  useScreenNavigation,
} from "../kit";
import { useSlots } from "../slots";

type LogRow = {
  readonly contact: string;
  readonly name: string;
  readonly isAbsent: boolean;
  readonly entries: Readonly<Record<string, string>>;
  readonly summaryAt: string | null;
};
type Sheet = {
  readonly group: string;
  readonly name: string;
  readonly kinds: readonly LogKind[];
  readonly people: readonly LogRow[];
};
type Group = {
  readonly id: string;
  readonly name: string;
  readonly people: number;
  readonly written: number;
};
type Summary = {
  readonly contact: string;
  readonly name: string;
  readonly text: string;
  readonly recipient: { readonly name: string; readonly phone: string | null };
};

/** Veli özeti: what each guardian is told, written to them one by one or printed at once. */
const SummaryDialog = ({
  group,
  day,
  onClose,
}: {
  readonly group: string;
  readonly day: string;
  readonly onClose: () => void;
}): ReactElement => {
  const { call, printMerged, profile, term } = useEngine();
  const load = useLoad(
    () => call<readonly Summary[]>("logbook.summary", { group, day }),
    [group, day]
  );
  const [writing, setWriting] = useState<Summary | null>(null);
  const rows = load.data ?? [];
  const told = (contacts: readonly string[]): Promise<void> =>
    call("logbook.told", { day, contacts });
  return (
    <>
      <Modal
        isOpen
        onClose={onClose}
        title={`Veli özeti · ${formatDay(day)}`}
        size="document"
        footer={
          <>
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={onClose}
            >
              Kapat
            </Button>
            <WriteButton
              type="button"
              variant={UIVariant.PRIMARY}
              disabled={rows.length === 0}
              onClick={() =>
                attempt(async () => {
                  await printMerged(
                    rows.map(({ contact }) => ({
                      output: "day-summary",
                      record: contact,
                      params: { day },
                    }))
                  );
                  await told(rows.map(({ contact }) => contact));
                })
              }
            >
              Hepsini yazdır
            </WriteButton>
          </>
        }
      >
        <DataTable<Summary>
          label="Veli özetleri"
          rows={[...rows]}
          getRowKey={(row) => row.contact}
          emptyMessage={
            load.error ?? emptyText(load, "Bu gün için yazılmış bir şey yok.")
          }
          columns={[
            {
              key: "name",
              label: term("person"),
              isAlwaysVisible: true,
              render: (row) => row.name,
            },
            { key: "text", label: "Özet", render: (row) => row.text },
            {
              key: "act",
              srLabel: "İşlemler",
              align: "end",
              render: (row) => (
                <MessageButton onClick={() => setWriting(row)} />
              ),
            },
          ]}
        />
      </Modal>
      {writing !== null && (
        <MessageDialog
          texts={MESSAGE_TEXTS}
          commonMarks={{ recipient: profile.personMark }}
          recipient={writing.recipient as never}
          asks={[
            {
              kind: "daySummary",
              values: { tarih: formatDay(day), özet: writing.text },
            },
          ]}
          onOpened={() => void attempt(() => told([writing.contact]))}
          onCopied={() => void attempt(() => told([writing.contact]))}
          onClose={() => setWriting(null)}
        />
      )}
    </>
  );
};

/** Günlük kayıt: a class's day in one grid, and the summary its guardians are told. */
const LogbookPage = ({
  group: asked,
  day = today(),
}: {
  readonly group?: string;
  readonly day?: string;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useScreenNavigation();
  const slots = useSlots();
  const [typed, setTyped] = useState<ReadonlyMap<string, string>>(new Map());
  const [isSaving, setSaving] = useState(false);
  const [isTelling, setTelling] = useState(false);
  const load = useFresh(async () => {
    const groups = await call<readonly Group[]>("logbook.groups", { day });
    const group = groups.find(({ id }) => id === asked) ?? groups[0];
    return {
      groups,
      sheet:
        group === undefined
          ? null
          : await call<Sheet>("logbook.sheet", { group: group.id, day }),
    };
  }, [asked, day]);
  const groups = load.last?.groups ?? [];
  const sheet = load.data?.sheet ?? null;
  const chosen = sheet?.group ?? asked;
  const go = (next: { group?: string; day?: string }): void =>
    navigation.replace({
      view: "logbook",
      day,
      ...(chosen === undefined ? {} : { group: chosen }),
      ...next,
    });
  const keyOf = (row: LogRow, kind: string): string => `${row.contact} ${kind}`;
  const shown = (row: LogRow, kind: string): string =>
    typed.get(keyOf(row, kind)) ?? row.entries[kind] ?? "";
  const save = (): Promise<void> =>
    attempt(async () => {
      setSaving(true);
      try {
        await call("logbook.enterForGroup", {
          group: sheet?.group,
          day,
          entries: [...typed].map(([key, text]) => {
            const [contact, kind] = key.split(" ");
            return { contact, kind, text };
          }),
        });
        setTyped(new Map());
        load.reload();
        toast.success("Günlük kaydedildi.");
      } finally {
        setSaving(false);
      }
    });
  const examples = (sheet?.kinds ?? [])
    .flatMap(({ example, label }) =>
      example === undefined ? [] : [`${label}: ${example}`]
    )
    .join(" · ");
  return (
    <Screen
      title={term("logbook")}
      testId="logbook"
      layout="scroll"
      toolbar={
        <div className="hd-membership-pickers">
          <Field label={term("group")}>
            {(props) => (
              <Select<string>
                {...props}
                label={term("group")}
                isDisabled={typed.size > 0}
                options={groups.map(({ id, name, people, written }) => ({
                  value: id,
                  label: `${name} (${String(written)}/${String(people)})`,
                }))}
                value={chosen ?? ""}
                onChange={(group) => go({ group })}
              />
            )}
          </Field>
          <Field label="Gün">
            {(props) => (
              <DateField
                {...props}
                disabled={typed.size > 0}
                max={today()}
                value={day}
                onChange={(event) => {
                  if (event.target.value !== "")
                    go({ day: event.target.value });
                }}
              />
            )}
          </Field>
        </div>
      }
      actions={
        <>
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            disabled={sheet === null || typed.size > 0}
            onClick={() => setTelling(true)}
          >
            Veli özeti
          </Button>
          <WriteButton
            type="button"
            variant={UIVariant.PRIMARY}
            disabled={typed.size === 0}
            isLoading={isSaving}
            reads={[load]}
            onClick={() => save()}
          >
            Kaydet
          </WriteButton>
        </>
      }
    >
      <LeaveQuestion isDirty={typed.size > 0} />
      <PatternState
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
        isEmpty={load.data !== null && sheet === null}
        empty={{
          title: `İçinde ${lower("person")} olan açık ${lower("group")} yok.`,
        }}
      >
        {sheet !== null && (
          <>
            <WriteGrid<LogRow>
              label={`${sheet.name} günlüğü`}
              rows={sheet.people}
              rowKey={(row) => row.contact}
              isRowMuted={(row) => row.isAbsent}
              columns={[
                {
                  key: "name",
                  label: term("person"),
                  width: "minmax(180px, 1fr)",
                  isRowHeader: true,
                  render: (row) => row.name,
                },
                ...sheet.kinds.map(({ isReadOnly, label, value }) => ({
                  key: value,
                  label,
                  width: "minmax(110px, 1fr)",
                  render: (row: LogRow) => shown(row, value) || "·",
                  ...(isReadOnly
                    ? {}
                    : {
                        edit: {
                          text: (row: LogRow) => shown(row, value),
                          parse: (text: string) => ({
                            value: text.trim().slice(0, 200),
                          }),
                        },
                      }),
                })),
                {
                  key: "told",
                  label: "Veliye",
                  width: "104px",
                  render: (row) =>
                    row.isAbsent ? (
                      <StatusBadge tone="neutral">Gelmedi</StatusBadge>
                    ) : row.summaryAt === null ? (
                      "–"
                    ) : (
                      <StatusBadge tone="success">Bildirildi</StatusBadge>
                    ),
                },
              ]}
              onChange={(changes) =>
                setTyped((before) => {
                  const next = new Map(before);
                  for (const { row, columnKey, value } of changes) {
                    const key = keyOf(row, columnKey);
                    if (value === (row.entries[columnKey] ?? ""))
                      next.delete(key);
                    else next.set(key, value as string);
                  }
                  return next;
                })
              }
              testId="logbook-grid"
            />
            <p className="hd-membership-note hd-membership-strip">{`Yazmaya başlayın; Enter alta, Tab yana geçer. ${examples}`}</p>
            {slots.logbook?.({
              day,
              people: sheet.people.map(({ contact }) => contact),
              onChanged: load.reload,
            })}
          </>
        )}
      </PatternState>
      {isTelling && sheet !== null && (
        <SummaryDialog
          group={sheet.group}
          day={day}
          onClose={() => {
            setTelling(false);
            load.reload();
          }}
        />
      )}
    </Screen>
  );
};

export { LogbookPage };

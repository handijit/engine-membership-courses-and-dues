import {
  ListCount,
  ProgramRecordDialog,
  useLoad,
  useMoreList,
} from "@handijitcom/app-kit/program-react";
import { ListPage, useTabState } from "@handijitcom/app-kit/react";
import { DataTable, Select } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useState } from "react";

import { useRecordColumns } from "./cells";
import type { RecordColumnOptions } from "./cells";
import {
  formFields,
  textOf,
  useDrawn,
  useEngine,
  useScreenNavigation,
} from "./kit";
import type { Call, Filters, Named, Page, Row } from "./kit";
import type { Route } from "./routes";

type ListPageProps = ComponentProps<typeof ListPage>;

const RULES = "rules";

type Input = Readonly<Record<string, unknown>>;

const includes = (text: string, search: string): boolean =>
  text.toLocaleLowerCase("tr").includes(search.toLocaleLowerCase("tr"));

/** What a press on a row does. */
type RowPress<Item> =
  | {
      readonly isAct?: false;
      /** Opens a row's page; without it the row opens its record's form. What it is called is the link. */
      readonly onOpen?: ((row: Item) => void) | undefined;
    }
  | {
      /** Something else than opening it: an expense is taken back, a paper printed. No link then. */
      readonly isAct: true;
      /** The row takes no second press until a promise is answered. */
      readonly onOpen: (row: Item) => void | Promise<void>;
    };

/** One tab of a list screen: the rows it lists and what a new one is. */
type ListTab<Item extends { readonly id: string } = Row> = Pick<
  RecordColumnOptions<Item>,
  "closed" | "isOpen"
> &
  RowPress<Item> & {
    readonly id: string;
    readonly label: string;
    /**
     * The record's channels ("program.group"), a list of the engine's own (`channel`), or a short one
     * answered whole and searched here in what `textOf` says of a row (`whole`).
     */
    readonly source:
      | string
      | { readonly channel: string; readonly input?: Input }
      | {
          readonly whole: string;
          readonly textOf: (row: Item) => string;
        };
    readonly filters?: Filters;
    readonly columns: readonly DataTableColumn<Item>[];
    readonly empty: string;
    readonly emptyHint?: string;
    readonly placeholder?: string;
    /** Under the table, beside the count. */
    readonly hint?: string;
    /** The record whose form a row and "Yeni …" open, by its definition's id. */
    readonly record?: string;
    readonly fields?: readonly string[];
    /** The fields its form keeps in the closed "Diğer bilgiler", and the line under some. */
    readonly more?: readonly string[];
    readonly hints?: Readonly<Record<string, string>>;
    /** What a new one starts with. */
    readonly initial?: Readonly<Record<string, unknown>> | undefined;
    /** The page's one primary: opens the record's form, or what `onClick` does. */
    readonly add?: {
      readonly label: string;
      /** Whether Ctrl+N presses it, when its name does not begin with "Yeni" ("Gider ekle"). */
      readonly isNew?: boolean;
      readonly onClick?: () => void | Promise<void>;
      /** After a new one is saved (its page opens); otherwise the list is read again. */
      readonly onSaved?: (id: string) => void;
    };
    readonly moreActions?: ListPageProps["moreActions"];
    /** Drawn in place of the list: the page's rules. */
    readonly panel?: ReactNode;
  };

/** What a tab's rows are asked by; no channel for one answered whole. */
const askOf = ({
  source,
  filters,
  panel,
}: ListTab): { readonly channel: string | null; readonly input: Input } =>
  panel !== undefined
    ? { channel: null, input: {} }
    : typeof source === "string"
      ? {
          channel: `${source}:list`,
          input: filters === undefined ? {} : { filters },
        }
      : "whole" in source
        ? { channel: null, input: {} }
        : { channel: source.channel, input: source.input ?? {} };

/** How many rows a tab has, for its label. */
const countOf = async (call: Call, tab: ListTab): Promise<number> =>
  typeof tab.source === "object" && "whole" in tab.source
    ? (await call<readonly Row[]>(tab.source.whole, {})).length
    : (
        await call<Page>(askOf(tab).channel as string, {
          ...askOf(tab).input,
          limit: 1,
        })
      ).total;

/** The rows of a tab answered whole: those the search finds, drawn as many at a time as any list. */
const useWhole = ({ id, source }: ListTab, search: string, round: number) => {
  const { call } = useEngine();
  const whole = typeof source === "object" && "whole" in source ? source : null;
  const { drawn, more } = useDrawn(JSON.stringify([id, search]));
  const load = useLoad(
    async () =>
      whole === null
        ? null
        : { of: id, rows: await call<readonly Row[]>(whole.whole, {}) },
    [id, round]
  );
  const found =
    whole === null || load.data?.of !== id
      ? null
      : load.data.rows.filter((row) =>
          includes(whole.textOf(row as never), search)
        );
  return {
    ...load,
    data:
      found === null
        ? null
        : { rows: found.slice(0, drawn), total: found.length },
    ...(found !== null && found.length > drawn ? { more } : {}),
  };
};

/** One choice that narrows every tab of the page's own records (a flat's block, a member's branch). */
type Narrow = {
  readonly label: string;
  /** What is said while nothing is chosen ("Bütün bloklar"). */
  readonly all: string;
  readonly options: readonly Named[];
  /** The one chosen; empty for all. */
  readonly value: string;
  readonly onChange: (value: string) => void;
};

type ListScreenProps = {
  /** Drawn on the tabs that have filters, once there is something to choose. */
  readonly narrow?: Narrow;
  readonly title: string;
  readonly subtitle?: ReactNode;
  /** Status tabs first, "Tümü" their last, then the small lists, "Kurallar" at the end. */
  readonly tabs: readonly ListTab<never>[];
  readonly activeId: string;
  readonly routeOf: (tab: string) => Route;
  readonly actions?: ReactNode;
  readonly moreActions?: ListPageProps["moreActions"];
  /** Reads the list again when it changes (a dialog of the page saved). */
  readonly revision?: number;
  readonly testId: string;
};

/**
 * A menu item's list (TASARIM section 2): its records by their state, the small lists and the
 * rules that belong to them as tabs of the same page, each searched, counted and added to alike.
 */
const ListScreen = ({
  narrow,
  title,
  subtitle,
  tabs,
  activeId,
  routeOf,
  actions,
  moreActions = [],
  revision = 0,
  testId,
}: ListScreenProps): ReactElement => {
  const { call, recordOf } = useEngine();
  const navigation = useScreenNavigation();
  const [search, setSearch] = useTabState("search", "");
  const [dialog, setDialog] = useState<{ readonly row: Row | null } | null>(
    null
  );
  const [changes, setChanges] = useState(0);
  const all = tabs as unknown as readonly ListTab[];
  const tab = all.find(({ id }) => id === activeId) ?? (all[0] as ListTab);
  const counts = useLoad(
    () =>
      Promise.all(
        all.map(async (each) => (hasCount(each) ? countOf(call, each) : null))
      ),
    [revision, changes, all.length, narrow?.value]
  );
  const { channel, input } = askOf(tab);
  const asked = useMoreList<Row>(
    channel,
    { ...input, ...(search === "" ? {} : { search }) },
    [revision, changes]
  );
  const whole = useWhole(tab, search, revision + changes);
  const list = channel === null ? whole : asked;
  const page = list.data;
  const { add, record } = tab;
  const isNarrow =
    narrow !== undefined &&
    narrow.options.length > 0 &&
    tab.filters !== undefined;
  const primary =
    add === undefined
      ? undefined
      : {
          label: add.label,
          ...(add.isNew === undefined ? {} : { isNew: add.isNew }),
          isWrite: true,
          onClick: add.onClick ?? (() => setDialog({ row: null })),
        };
  const opened =
    tab.isAct === true
      ? undefined
      : (tab.onOpen ??
        (record === undefined ? undefined : (row: Row) => setDialog({ row })));
  const onPress = tab.isAct === true ? tab.onOpen : opened;
  const kept =
    record ??
    (typeof tab.source === "string" && tab.panel === undefined
      ? tab.source
      : undefined);
  const columns = useRecordColumns(kept, tab.columns, {
    ...tab,
    onOpen: opened,
    onChanged: () => setChanges((round) => round + 1),
  });
  return (
    <>
      <ListPage
        title={title}
        {...(subtitle === undefined ? {} : { subtitle })}
        {...(primary === undefined ? {} : { primaryAction: primary })}
        {...(actions === undefined && !isNarrow
          ? {}
          : {
              actions: (
                <>
                  {isNarrow && (
                    <div className="hd-membership-narrow">
                      <Select<string>
                        label={narrow.label}
                        options={[
                          { value: "", label: narrow.all },
                          ...narrow.options.map(({ id, name }) => ({
                            value: id,
                            label: name,
                          })),
                        ]}
                        value={narrow.value}
                        onChange={narrow.onChange}
                      />
                    </div>
                  )}
                  {actions}
                </>
              ),
            })}
        {...(all.length === 1
          ? {}
          : {
              tabs: {
                items: all.map((each, index) => ({
                  id: each.id,
                  label: each.label,
                  ...(hasCount(each)
                    ? { count: counts.data?.[index] ?? null }
                    : {}),
                })),
                activeId: tab.id,
                onChange: (id: string) => {
                  setSearch("");
                  navigation.replace(routeOf(id));
                },
              },
            })}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: tab.placeholder ?? "Ad",
        }}
        moreActions={[...(tab.moreActions ?? []), ...moreActions]}
        footer={{
          count: <ListCount list={list} />,
          ...(tab.hint === undefined ? {} : { hint: tab.hint }),
        }}
        isLoading={tab.panel === undefined && list.isLoading && page === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={page?.rows.length === 0}
        isFiltered={search !== "" || (isNarrow && narrow.value !== "")}
        onClearFilter={() => {
          setSearch("");
          narrow?.onChange("");
        }}
        empty={{
          title: tab.empty,
          ...(tab.emptyHint === undefined
            ? {}
            : { description: tab.emptyHint }),
          ...(primary === undefined ? {} : { action: primary }),
        }}
        {...(tab.panel === undefined ? {} : { panel: tab.panel })}
        testId={testId}
      >
        <DataTable<Row>
          label={all.length === 1 ? title : `${title}: ${tab.label}`}
          rows={page?.rows ?? []}
          getRowKey={(row) => row.id}
          {...(onPress === undefined ? {} : { onRowActivate: onPress })}
          columns={columns}
        />
      </ListPage>
      {dialog !== null && record !== undefined && (
        <ProgramRecordDialog
          record={record}
          row={dialog.row}
          fields={tab.fields ?? formFields(recordOf(record))}
          {...(tab.initial === undefined ? {} : { initial: tab.initial })}
          {...(tab.more === undefined ? {} : { more: tab.more })}
          {...(tab.hints === undefined ? {} : { hints: tab.hints })}
          title={
            dialog.row === null
              ? (add?.label ?? "")
              : (textOf(dialog.row, recordOf(record)?.title ?? "") ?? tab.label)
          }
          onClose={() => setDialog(null)}
          onSaved={(row, isNew) => {
            setDialog(null);
            if (isNew && add?.onSaved !== undefined)
              add.onSaved(String(row.id));
            else setChanges(changes + 1);
          }}
        />
      )}
    </>
  );
};

/** Rules are no records to count, in rows or not. */
const hasCount = ({ id, panel }: ListTab): boolean =>
  panel === undefined && id !== RULES;

/** Tabs of different rows in one list (each keeps its own row type). */
const listTab = <Item extends { readonly id: string } = Row>(
  tab: ListTab<Item>
): ListTab<never> => tab as unknown as ListTab<never>;

/** The "Kurallar" tab, the last of a page's. */
const rulesTab = (panel: ReactNode): ListTab<never> =>
  listTab({
    id: RULES,
    label: "Kurallar",
    panel,
    source: "",
    columns: [],
    empty: "",
  });

export type { ListTab };
export { ListScreen, listTab, rulesTab };

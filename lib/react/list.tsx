import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { ListPage } from "@handijitcom/app-kit/react";
import { DataTable } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useState } from "react";

import { useRecordColumns } from "./cells";
import type { RecordColumnOptions } from "./cells";
import {
  DRAWN_ROWS,
  formFields,
  readRows,
  RowCount,
  textOf,
  useDrawn,
  useEngine,
  useScreenNavigation,
} from "./kit";
import type { Page, Part, Row } from "./kit";
import type { Route } from "./routes";

type ListPageProps = ComponentProps<typeof ListPage>;

const RULES = "rules";

/** One tab of a list screen: the rows it lists and what a new one is. */
type ListTab<Item extends { readonly id: string } = Row> = Pick<
  RecordColumnOptions<Item>,
  "closed" | "isAct" | "isOpen"
> & {
  readonly id: string;
  readonly label: string;
  /** The record's channels ("program.group"), or how its rows are read. */
  readonly source:
    | string
    | ((query: Part & { readonly search?: string }) => Promise<Page<Item>>);
  readonly filters?: Readonly<Record<string, unknown>>;
  readonly columns: readonly DataTableColumn<Item>[];
  readonly empty: string;
  readonly emptyHint?: string;
  readonly placeholder?: string;
  /** Under the table, beside the count. */
  readonly hint?: string;
  /** Opens a row's page; without it the row opens its record's form. */
  readonly onOpen?: ((row: Item) => void) | undefined;
  /** The record whose form a row and "Yeni …" open, by its definition's id. */
  readonly record?: string;
  readonly fields?: readonly string[];
  /** What a new one starts with. */
  readonly initial?: Readonly<Record<string, unknown>> | undefined;
  /** The page's one primary: opens the record's form, or what `onClick` does. */
  readonly add?: {
    readonly label: string;
    readonly onClick?: () => void;
    /** After a new one is saved (its page opens); otherwise the list is read again. */
    readonly onSaved?: (id: string) => void;
  };
  readonly moreActions?: ListPageProps["moreActions"];
  /** Drawn in place of the list: the page's rules. */
  readonly panel?: ReactNode;
};

type ListScreenProps = {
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
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<{ readonly row: Row | null } | null>(
    null
  );
  const [changes, setChanges] = useState(0);
  const all = tabs as unknown as readonly ListTab[];
  const tab = all.find(({ id }) => id === activeId) ?? (all[0] as ListTab);
  const read = (
    { source, filters }: ListTab,
    query: Part & { readonly search?: string }
  ): Promise<Page> =>
    typeof source === "string"
      ? call<Page>(`${source}:list`, {
          ...query,
          ...(filters === undefined ? {} : { filters }),
        })
      : source(query);
  const counts = useLoad(
    () =>
      Promise.all(
        all.map(async (each) =>
          hasCount(each) ? (await read(each, { limit: 1 })).total : null
        )
      ),
    [revision, changes, all.length]
  );
  const { drawn, more } = useDrawn(JSON.stringify([tab.id, search]));
  const list = useLoad(async () => {
    const page = await readRows<Row>(
      (part) => read(tab, { ...part, ...(search === "" ? {} : { search }) }),
      DRAWN_ROWS,
      drawn
    );
    return { of: tab.id, page };
  }, [tab.id, search, drawn, revision, changes]);
  // The rows of the tab left are of another kind: they are never drawn in the new one's columns.
  const page = list.data?.of === tab.id ? list.data.page : null;
  const { add, record } = tab;
  const primary =
    add === undefined
      ? undefined
      : {
          label: add.label,
          isWrite: true,
          onClick: add.onClick ?? (() => setDialog({ row: null })),
        };
  const onOpen =
    tab.onOpen ??
    (record === undefined ? undefined : (row: Row) => setDialog({ row }));
  const kept =
    record ?? (typeof tab.source === "string" ? tab.source : undefined);
  const columns = useRecordColumns(kept, tab.columns, {
    ...tab,
    onOpen,
    onChanged: () => setChanges((round) => round + 1),
  });
  return (
    <>
      <ListPage
        title={title}
        {...(subtitle === undefined ? {} : { subtitle })}
        {...(primary === undefined ? {} : { primaryAction: primary })}
        {...(actions === undefined ? {} : { actions })}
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
          count:
            page === null ? (
              ""
            ) : (
              <RowCount
                drawn={page.rows.length}
                total={page.total}
                onMore={more}
              />
            ),
          ...(tab.hint === undefined ? {} : { hint: tab.hint }),
        }}
        isLoading={list.isLoading && page === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={page?.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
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
          {...(onOpen === undefined ? {} : { onRowActivate: onOpen })}
          columns={columns}
        />
      </ListPage>
      {dialog !== null && record !== undefined && (
        <ProgramRecordDialog
          record={record}
          row={dialog.row}
          fields={tab.fields ?? formFields(recordOf(record))}
          {...(tab.initial === undefined ? {} : { initial: tab.initial })}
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
    source: () => Promise.resolve({ rows: [], total: 0 }),
    columns: [],
    empty: "",
  });

export type { ListTab };
export { ListScreen, listTab, rulesTab };

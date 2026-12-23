import {
  fieldError,
  ProgramRefusalError,
  todayIso,
} from "@handijitcom/app-kit";
import {
  sayError,
  useEngine as useProgramEngine,
  useLoad,
  useTakenBack,
} from "@handijitcom/app-kit/program-react";
import type { Engine } from "@handijitcom/app-kit/program-react";
import {
  useNavigation,
  useOnScreen,
  useOpen as useOpenRoute,
} from "@handijitcom/app-kit/react";
import type { RecordDefinition } from "@handijitcom/engine-kit";
import type { MembershipProgramDefinition } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Combobox,
  DateField,
  Field,
  Input,
  Pagination,
  toast,
} from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useMemo, useState } from "react";

import type { Route } from "./routes";

/** A row of a record's list or its page, by its fields. */
type Row = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
};
/** A record list's page as `<record>:list` answers it. */
type Page<Item = Row> = {
  readonly rows: readonly Item[];
  readonly total: number;
  /** Where a record's own list goes on; null on its last page. */
  readonly nextCursor?: string | null;
};
type Named = { readonly id: string; readonly name: string };

/** The most rows a list draws; past it the search narrows. */
const LIST_LIMIT = 200;

/** The screens' context, with the program's own definition. */
const useEngine = (): Engine<MembershipProgramDefinition> =>
  useProgramEngine<MembershipProgramDefinition>();

/** What opens a record's page, for a `Reference`; nothing without an id. */
const useOpen = (): ReturnType<typeof useOpenRoute<Route>> =>
  useOpenRoute<Route>();

type ScreenNavigation = {
  /** Opens a screen, unless the user has left this one: a save's end never pulls anyone back. */
  readonly navigate: (route: Route) => void;
  /** The same in this one's place. */
  readonly replace: (route: Route) => void;
  /** Opens a screen wherever the user is now: for the button of a notice, which outlives its page. */
  readonly open: (route: Route) => void;
};

/** How a screen opens another one. */
const useScreenNavigation = (): ScreenNavigation => {
  const { navigate, replace } = useNavigation<Route>();
  const isOnScreen = useOnScreen();
  return useMemo(
    () => ({
      navigate: (route) => {
        if (isOnScreen()) navigate(route);
      },
      replace: (route) => {
        if (isOnScreen()) replace(route);
      },
      open: navigate,
    }),
    [isOnScreen, navigate, replace]
  );
};

const textOf = (row: Row, field: string): string | null =>
  (row[field] as string | null | undefined) ?? null;
const numberOf = (row: Row, field: string): number | null =>
  (row[field] as number | null | undefined) ?? null;

/** A sentence's first letter made capital: a term's case ("öğrenciyi") starting a button. */
const capital = (text: string): string =>
  text.charAt(0).toLocaleUpperCase("tr-TR") + text.slice(1);

/** A person's account of theirs, and those they are in (`party.accounts`). */
type AccountRow = {
  readonly id: string;
  readonly kind: "person" | "family" | "unit";
  readonly name: string;
  readonly payer: string;
  readonly isTheirs: boolean;
  /** Whether a debt or a payment was ever written to it. */
  readonly hasMoved: boolean;
  readonly balance: number;
  readonly overdue: number;
  readonly dueDate: string | null;
};

/** A person's stay in a group, seen from either side. */
type Stay = {
  readonly id: string;
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
  readonly birthDate: string | null;
  readonly group: string;
  readonly groupName: string;
  readonly from: string;
  readonly to: string | null;
  readonly reason: string | null;
  readonly isNow: boolean;
};

const GROUP_TONES: Readonly<Record<string, StatusTone>> = {
  planned: "warning",
  open: "info",
  closed: "neutral",
};

/**
 * What a record's form asks: every field that is written, the lists of rows among them (app-kit
 * leaves those out unless they are named, and a required one could then never be filled).
 */
const formFields = (record: RecordDefinition | undefined): readonly string[] =>
  Object.entries(record?.fields ?? {}).flatMap(([field, { readOnly }]) =>
    readOnly === true ? [] : [field]
  );

/** The label of a field's option, as the record's definition says it. */
const useOption = (): ((
  record: string,
  field: string,
  value: unknown
) => string) => {
  const { profile, recordOf } = useEngine();
  return (record, field, value) => {
    const definition = recordOf(record)?.fields[field];
    const options =
      definition !== undefined && "options" in definition
        ? definition.options
        : [];
    const option = options.find((each) => each.value === value);
    return option === undefined ? "" : profile.text(option.label);
  };
};

/**
 * A form's save: busy while it runs, a refusal said on its field (`fields`, those the form
 * draws) or else over the buttons; `run` answers whether it was saved.
 */
const useSave = (
  fields: readonly string[] = []
): {
  readonly isSaving: boolean;
  readonly error: string | null;
  readonly fieldError: (field: string) => string | undefined;
  /** The engine's code of the last refusal (`BLOCKED`: it asks to be sure). */
  readonly code: string | null;
  /** `missing`: what must be chosen first, by its field; the work is then not begun. */
  readonly run: (
    work: () => Promise<unknown>,
    missing?: Readonly<Record<string, string | false>>
  ) => Promise<boolean>;
} => {
  const [isSaving, setSaving] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const isOnField =
    failure instanceof ProgramRefusalError &&
    failure.fields.some((issue) => fields.includes(issue.field));
  return {
    isSaving,
    error: failure === null || isOnField ? null : sayError(failure),
    code: failure instanceof ProgramRefusalError ? failure.code : null,
    fieldError: (field) =>
      failure === null ? undefined : fieldError(failure, field),
    run: async (work, missing = {}) => {
      const empty = Object.entries(missing).flatMap(([field, message]) =>
        message === false ? [] : [{ field, message }]
      );
      const [first] = empty;
      if (first !== undefined) {
        setFailure(
          new ProgramRefusalError({
            ok: false,
            code: "INVALID",
            message: first.message,
            fields: empty,
          })
        );
        return false;
      }
      setSaving(true);
      setFailure(null);
      try {
        await work();
        return true;
      } catch (cause) {
        setFailure(cause);
        return false;
      } finally {
        setSaving(false);
      }
    },
  };
};

/** The message whose "Geri al" still works: only the last change is taken back. */
let offered: number | null = null;
/** The step it takes back: a save that changed nothing offers no earlier one again. */
let offeredStep = -1;

/**
 * Says a change is done with "Geri al" beside it, which takes back that change and no other;
 * `onUndone` reads the page again; once the user has left it, the open screen is told instead. What the ledgers wrote is taken back by its own operation
 * (`reverse`); the rest by the undo of the last step.
 */
const useSaid = (): ((
  text: string,
  onUndone: () => void,
  reverse?: () => Promise<unknown>
) => Promise<void>) => {
  const { call } = useEngine();
  const isOnScreen = useOnScreen();
  const takenBack = useTakenBack();
  return async (text, onUndone, reverse) => {
    const last =
      reverse === undefined
        ? await call<{ step: number } | null>("core.undo.peek")
        : null;
    if (offered !== null) toast.dismiss(offered);
    const back =
      reverse ??
      (last === null || last.step === offeredStep
        ? null
        : () => call("core.undo", { step: last.step }));
    offeredStep = last?.step ?? offeredStep;
    offered = toast.success(
      text,
      back === null
        ? {}
        : {
            action: {
              label: "Geri al",
              onClick: () =>
                void attempt(async () => {
                  await back();
                  toast.success("Geri alındı.");
                  if (isOnScreen()) onUndone();
                  else takenBack();
                }),
            },
          }
    );
  };
};

/** Does a thing asked by one click; a refusal is said in a message. */
const attempt = async (work: () => Promise<unknown>): Promise<void> => {
  try {
    await work();
  } catch (cause) {
    toast.error(sayError(cause));
  }
};

/** A record picked by searching its list. */
const RecordChoice = ({
  channel,
  label,
  value,
  onChange,
  filters,
  nameOf = (row) => String(row["name"]),
  placeholder = "Ad ya da telefon",
  exclude,
  error,
  hint,
  isRequired = false,
}: {
  /** The record's channels ("party.contact"). */
  readonly channel: string;
  readonly label: string;
  readonly value: Named | null;
  readonly onChange: (row: Named | null) => void;
  readonly filters?: Readonly<Record<string, unknown>>;
  readonly nameOf?: (row: Row) => string;
  readonly placeholder?: string;
  /** A record that is not offered (the one already open). */
  readonly exclude?: string;
  readonly error?: string | undefined;
  readonly hint?: string;
  readonly isRequired?: boolean;
}): ReactElement => {
  const { call } = useEngine();
  const [search, setSearch] = useState("");
  const page = useLoad(
    () =>
      call<Page>(`${channel}:list`, {
        ...(search === "" ? {} : { search }),
        ...(filters === undefined ? {} : { filters }),
        limit: 20,
      }),
    [channel, search]
  );
  const rows = (page.data?.rows ?? []).filter((row) => row.id !== exclude);
  const options = rows.map((row) => {
    const phone = textOf(row, "phone");
    return {
      value: row.id,
      label:
        phone === null
          ? nameOf(row)
          : `${nameOf(row)} · tel. sonu ${phone.slice(-4)}`,
    };
  });
  const chosen =
    value === null || options.some((option) => option.value === value.id)
      ? options
      : [{ value: value.id, label: value.name }, ...options];
  return (
    <Field
      label={label}
      isRequired={isRequired}
      error={error}
      {...(hint === undefined ? {} : { hint })}
    >
      {({ id, ...aria }) => (
        <Combobox<string>
          {...aria}
          id={id}
          label={label}
          options={chosen}
          value={value?.id ?? null}
          onChange={(picked) => {
            const row = rows.find((each) => each.id === picked);
            onChange(
              row === undefined ? null : { id: row.id, name: nameOf(row) }
            );
          }}
          onSearch={setSearch}
          isLoading={page.isLoading}
          labels={{
            placeholder: "Seçin",
            searchPlaceholder: placeholder,
            emptyMessage: "Bulunamadı.",
            clearLabel: "Seçimi kaldır",
          }}
        />
      )}
    </Field>
  );
};

/** The day a change counts from, today when a form opens. */
const DayField = ({
  label,
  value,
  onChange,
  error,
  hint,
  min,
  max,
  isRequired = true,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (day: string) => void;
  readonly error?: string | undefined;
  readonly hint?: string;
  readonly min?: string;
  readonly max?: string;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field
    label={label}
    isRequired={isRequired}
    error={error}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) => (
      <DateField
        {...props}
        {...(min === undefined ? {} : { min })}
        {...(max === undefined ? {} : { max })}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    )}
  </Field>
);

/** A whole number typed: a count, a number of days. */
const NumberField = ({
  label,
  value,
  onChange,
  error,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (digits: string) => void;
  readonly error?: string | undefined;
}): ReactElement => (
  <Field label={label} isRequired error={error}>
    {(props) => (
      <Input
        {...props}
        inputMode="numeric"
        value={value}
        onChange={(event) =>
          onChange(event.target.value.replace(/\D/g, "").slice(0, 4))
        }
      />
    )}
  </Field>
);

const today = (): string => todayIso();

type Call = <Answer>(channel: string, input: unknown) => Promise<Answer>;

/**
 * The pages of a list from the first on. A record's own list (`<record>:list`) goes on from the
 * cursor its last page answered; the engine's other lists from how many rows were read.
 */
async function* pagesOf<Item>(
  call: Call,
  channel: string,
  query: Readonly<Record<string, unknown>>
): AsyncGenerator<Page<Item>> {
  let read = 0;
  let next: object = {};
  let part: Page<Item>;
  do {
    part = await call<Page<Item>>(channel, {
      ...query,
      ...next,
      limit: LIST_LIMIT,
    });
    yield part;
    read += part.rows.length;
    next = channel.endsWith(":list")
      ? { cursor: part.nextCursor }
      : { offset: read };
  } while (part.rows.length > 0 && read < part.total);
}

/** Every row of a list, a page at a time: for what is done with all of them at once. */
const everyRow = async <Item = Row,>(
  call: Call,
  channel: string,
  query: Readonly<Record<string, unknown>>
): Promise<readonly Item[]> => {
  const rows: Item[] = [];
  for await (const part of pagesOf<Item>(call, channel, query))
    rows.push(...part.rows);
  return rows;
};

/** The page a history is turned to; the last one when rows were taken away meanwhile. */
const pageAt = async <Item,>(
  pages: AsyncGenerator<Page<Item>>,
  at: number
): Promise<Page<Item>> => {
  let found: Page<Item> = { rows: [], total: 0 };
  let read = 0;
  for await (const part of pages) {
    found = part;
    read += 1;
    if (read === at) break;
  }
  return found;
};

/**
 * What was written of one thing over the years, the newest first: a page of it, and under the
 * table the pages before it once there is more than one.
 */
const useHistory = <Item,>(
  channel: string,
  query: Readonly<Record<string, unknown>>
): {
  readonly rows: Item[];
  readonly error: string | null;
  readonly isLoading: boolean;
  readonly reload: () => void;
  readonly footer: { readonly footer?: ReactElement };
} => {
  const { call } = useEngine();
  const [page, setPage] = useState(1);
  const load = useLoad(
    () => pageAt(pagesOf<Item>(call, channel, query), page),
    [channel, JSON.stringify(query), page]
  );
  const pages = Math.ceil((load.data?.total ?? 0) / LIST_LIMIT);
  return {
    rows: [...(load.data?.rows ?? [])],
    error: load.error,
    isLoading: load.isLoading,
    reload: load.reload,
    footer:
      pages > 1
        ? {
            footer: (
              <Pagination
                page={page}
                totalPages={pages}
                onPageChange={setPage}
              />
            ),
          }
        : {},
  };
};

/** "12 öğrenci", or how many of them are drawn when the list is longer. */
const countText = (page: Page<unknown> | null, noun: string): string =>
  page === null
    ? ""
    : page.total > page.rows.length
      ? `${String(page.total)} ${noun}; ilk ${String(page.rows.length)} gösteriliyor, aramayla daraltın`
      : `${String(page.total)} ${noun}`;

export type { AccountRow, Named, Page, Row, Stay };
export {
  formFields,
  attempt,
  capital,
  countText,
  DayField,
  everyRow,
  GROUP_TONES,
  LIST_LIMIT,
  NumberField,
  numberOf,
  RecordChoice,
  textOf,
  today,
  useEngine,
  useHistory,
  useOpen,
  useOption,
  useSaid,
  useSave,
  useScreenNavigation,
};

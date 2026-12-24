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
  MoreRows,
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
  formatNumber,
  toast,
} from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useMemo, useRef, useState } from "react";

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

/** The rows of a choice's or a rule's list, and of a page read behind the screen. */
const LIST_LIMIT = 200;
/** The rows a list draws at first, and brings with each "Daha fazla göster". */
const DRAWN_ROWS = 100;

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

/** What a table's cell answers of its save: null once it is kept, else why it was not. */
const saveCell = async (
  save: () => Promise<unknown>
): Promise<string | null> => {
  try {
    await save();
    return null;
  } catch (cause) {
    return sayError(cause);
  }
};

/**
 * Saves some of a record's fields from the cells of its page (the rows of a list it keeps). The
 * version the last save answered goes with the next one, which may leave before the page is read.
 */
const useFieldSave = (
  channel: string,
  reload: () => void
): ((
  row: Row,
  fields: Readonly<Record<string, unknown>>
) => Promise<string | null>) => {
  const { call } = useEngine();
  const versions = useRef(new Map<string, number>());
  return (row, fields) =>
    saveCell(async () => {
      const known = versions.current;
      const saved = await call<{ readonly version: number }>(
        `${channel}:save`,
        {
          id: row.id,
          version: Math.max(row.version, known.get(row.id) ?? 0),
          ...fields,
        }
      );
      known.set(row.id, saved.version);
      reload();
    });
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
/** Which rows are asked for: how many, and from where on. */
type Part = {
  readonly limit: number;
  readonly cursor?: string;
  readonly offset?: number;
};

/**
 * The first `most` rows of a list, read a page of `limit` at a time. A record's own list goes on
 * from the cursor its last page answered; the engine's other lists from how many rows were read.
 */
const readRows = async <Item,>(
  read: (part: Part) => Promise<Page<Item>>,
  limit: number,
  most: number
): Promise<Page<Item>> => {
  const rows: Item[] = [];
  let part: Part = { limit };
  for (;;) {
    const { nextCursor, rows: found, total } = await read(part);
    rows.push(...found);
    if (found.length === 0 || rows.length >= total || rows.length >= most)
      return { rows, total };
    part =
      typeof nextCursor === "string"
        ? { limit, cursor: nextCursor }
        : { limit, offset: rows.length };
  }
};

/** Every row of a list, for what is done with all of them at once. */
const everyRow = async <Item = Row,>(
  call: Call,
  channel: string,
  query: Readonly<Record<string, unknown>>
): Promise<readonly Item[]> =>
  (
    await readRows<Item>(
      (part) => call(channel, { ...query, ...part }),
      LIST_LIMIT,
      Infinity
    )
  ).rows;

/** How many rows a list draws; they start over with another `question` (a tab, a search). */
const useDrawn = (
  question: string
): { readonly drawn: number; readonly more: () => void } => {
  const [asked, setAsked] = useState({ question, drawn: DRAWN_ROWS });
  const drawn = asked.question === question ? asked.drawn : DRAWN_ROWS;
  return {
    drawn,
    more: () => setAsked({ question, drawn: drawn + DRAWN_ROWS }),
  };
};

/** The line under a list, the same in every program: how much of it is drawn, and the rest. */
const RowCount = ({
  drawn,
  total,
  onMore,
}: {
  readonly drawn: number;
  readonly total: number;
  readonly onMore: () => void;
}): ReactElement => (
  <MoreRows onMore={drawn < total ? onMore : undefined}>
    {drawn < total
      ? `${formatNumber(total)} kayıttan ilk ${formatNumber(drawn)} tanesi`
      : `${formatNumber(total)} kayıt`}
  </MoreRows>
);

/** What was written of one thing over the years, the newest first, and the line under it. */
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
  const question = JSON.stringify([channel, query]);
  const { drawn, more } = useDrawn(question);
  const { data, error, isLoading, reload } = useLoad(
    () =>
      readRows<Item>(
        (part) => call(channel, { ...query, ...part }),
        DRAWN_ROWS,
        drawn
      ),
    [question, drawn]
  );
  return {
    rows: [...(data?.rows ?? [])],
    error,
    isLoading,
    reload,
    footer:
      data === null || data.total === 0
        ? {}
        : {
            footer: (
              <RowCount
                drawn={data.rows.length}
                total={data.total}
                onMore={more}
              />
            ),
          },
  };
};

export type { AccountRow, Named, Page, Part, Row, Stay };
export {
  formFields,
  attempt,
  capital,
  DayField,
  everyRow,
  DRAWN_ROWS,
  GROUP_TONES,
  LIST_LIMIT,
  NumberField,
  numberOf,
  readRows,
  RecordChoice,
  RowCount,
  saveCell,
  textOf,
  today,
  useDrawn,
  useEngine,
  useFieldSave,
  useHistory,
  useOpen,
  useOption,
  useSaid,
  useSave,
  useScreenNavigation,
};

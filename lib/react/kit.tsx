import {
  fieldError,
  ProgramRefusalError,
  todayIso,
} from "@handijitcom/app-kit";
import {
  LIST_ROWS,
  ListCount,
  sayError,
  useEngine as useProgramEngine,
  useLoad,
  useMoreList,
  useTakenBack,
} from "@handijitcom/app-kit/program-react";
import type { Engine, Load } from "@handijitcom/app-kit/program-react";
import {
  useLanding,
  useOnScreen,
  useOpen as useOpenRoute,
  useShellNavigate,
} from "@handijitcom/app-kit/react";
import type { RecordDefinition } from "@handijitcom/engine-kit";
import { MEMBERSHIP_CHANNELS } from "@handijitcom/engine-membership-courses-and-dues";
import type { MembershipProgramDefinition } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Combobox,
  DateField,
  Field,
  ScaledInput,
  toast as messages,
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
/** What a record's list is narrowed by; the engine refuses a choice said as a bare text. */
type Filters = Readonly<
  Record<
    string,
    | boolean
    | readonly string[]
    | { readonly from?: string | number; readonly to?: string | number }
  >
>;

/** The rows of a choice's or a rule's list, and of a page read behind the screen. */
const LIST_LIMIT = 200;

/** The message whose "Geri al" still works: only the last change is taken back. */
let offered: number | null = null;
const closeOffered = (): void => {
  if (offered !== null) messages.dismiss(offered);
  offered = null;
};
/** The program's messages: the one of a change that is done closes the one before it. */
const toast = {
  ...messages,
  success: (...said: Parameters<typeof messages.success>): number => {
    closeOffered();
    offered = messages.success(...said);
    return offered;
  },
};

/** Written while something is only read or printed: no change of the user's. */
const UNSEEN_WRITES = ["outputs.keep", "treasury.session.read"];

/**
 * The screens' context, with the program's own definition. A change closes the message of the one
 * before it, whatever page it was made on: its "Geri al" would take back what is no longer so.
 */
const useEngine = (): Engine<MembershipProgramDefinition> => {
  const engine = useProgramEngine<MembershipProgramDefinition>();
  return useMemo(() => {
    const access: Readonly<Record<string, string>> = {
      ...MEMBERSHIP_CHANNELS.access,
      ...engine.profile.channels,
    };
    const call: typeof engine.call = async <T,>(
      channel: string,
      input?: unknown
    ) => {
      const answer = await engine.call<T>(channel, input);
      if (access[channel] === "write" && !UNSEEN_WRITES.includes(channel))
        closeOffered();
      return answer;
    };
    return { ...engine, call };
  }, [engine]);
};

/** What opens a record's page, for a `Reference`; nothing without an id. */
const useOpen = (): ReturnType<typeof useOpenRoute<Route>> =>
  useOpenRoute<Route>();

type ScreenNavigation = {
  /**
   * Opens a screen from this one: a save's end pulls nobody back. Behind another tab it goes on in
   * its own place; once its tab is closed it goes nowhere.
   */
  readonly navigate: (route: Route) => void;
  /** The same in this one's place: what a removed record's page, or a saved form, leads to. */
  readonly replace: (route: Route) => void;
  /** Opens a screen wherever the user is now: for the button of a notice, which outlives its page. */
  readonly open: (route: Route) => void;
};

/** How a screen opens another one. */
const useScreenNavigation = (): ScreenNavigation => {
  const land = useLanding<Route>();
  const open = useShellNavigate<Route>();
  return useMemo(
    () => ({
      navigate: (route) => land(route),
      replace: (route) => land(route, "replace"),
      open,
    }),
    [land, open]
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
  /** The person's part of a family's account; null: the account is theirs. */
  readonly own: {
    readonly balance: number;
    readonly overdue: number;
    readonly dueDate: string | null;
  } | null;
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

/** Of the fields named, those the program's own definition of a record has. */
const useKnownFields = (
  record: string
): ((fields: readonly string[]) => readonly string[]) => {
  const { recordOf } = useEngine();
  const known = recordOf(record)?.fields ?? {};
  return (fields) => fields.filter((field) => Object.hasOwn(known, field));
};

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

/**
 * Asks what a form comes to while it is filled in. A value the engine refuses is said under its
 * field (`fields`) and is no failed reading: the form keeps every field, the wrong one too.
 */
const useReckoning = <Answer,>(
  ask: () => Promise<Answer>,
  fields: readonly string[],
  keys: readonly unknown[]
): {
  readonly read: ReturnType<
    typeof useLoad<{
      readonly answer: Answer | null;
      readonly refusal: unknown;
    }>
  >;
  readonly answer: Answer | null;
  readonly fieldError: (field: string) => string | undefined;
} => {
  const read = useLoad(async () => {
    try {
      return { answer: await ask(), refusal: null };
    } catch (cause) {
      if (
        cause instanceof ProgramRefusalError &&
        cause.fields.some(({ field }) => fields.includes(field))
      )
        return { answer: null, refusal: cause as unknown };
      throw cause;
    }
  }, keys);
  const refusal = read.data?.refusal ?? null;
  return {
    read,
    answer: read.data?.answer ?? null,
    fieldError: (field) =>
      refusal === null ? undefined : fieldError(refusal, field),
  };
};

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
    const back =
      reverse ??
      (last === null || last.step === offeredStep
        ? null
        : () => call("core.undo", { step: last.step }));
    offeredStep = last?.step ?? offeredStep;
    toast.success(
      text,
      back === null
        ? {}
        : {
            action: {
              label: "Geri al",
              onClick: () =>
                void attempt(async () => {
                  // The engine says what stayed, when something did.
                  const { undone = "Geri alındı." } = ((await back()) ??
                    {}) as { undone?: string };
                  toast.success(undone);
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

/** `useLoad`'s answer that knows what it was asked for. */
type Fresh<T> = Load<T> & {
  /** What was read last, though something else is asked for now: for the pickers of a page alone. */
  readonly last: T | null;
};

/**
 * `useLoad` where the answer is written from: `useLoad` keeps the last choice's rows on the screen
 * while the next ones are on their way, and those are nobody's to tick or fill in. `data` is null
 * until the answer to `keys` as they are now is here; a reading again of the same keeps it.
 */
const useFresh = <T,>(
  read: () => Promise<T>,
  keys: readonly unknown[]
): Fresh<T> => {
  const of = JSON.stringify(keys);
  const load = useLoad(async () => ({ of, value: await read() }), keys);
  return {
    ...load,
    data: load.data?.of === of ? load.data.value : null,
    last: load.data?.value ?? null,
  };
};

/** What the empty table of a form says: nothing is said to be missing before it was read. */
const emptyText = (
  { data, error }: Pick<Load<unknown>, "data" | "error">,
  text: string
): string =>
  error !== null ? "Okunamadı." : data === null ? "Yükleniyor…" : text;

/** The end of its phone, which tells two of one name apart. */
const phoneEnd = (row: Row): string | null => {
  const phone = textOf(row, "phone");
  return phone === null ? null : `tel. sonu ${phone.slice(-4)}`;
};

/** A record picked by searching its list. */
const RecordChoice = ({
  channel,
  label,
  value,
  onChange,
  filters,
  nameOf = (row) => String(row["name"]),
  detailOf = phoneEnd,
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
  readonly filters?: Filters;
  readonly nameOf?: (row: Row) => string;
  /** What tells it from the others beside its name; null: nothing to say. */
  readonly detailOf?: (row: Row) => string | null;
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
    const detail = detailOf(row);
    return {
      value: row.id,
      label: detail === null ? nameOf(row) : `${nameOf(row)} · ${detail}`,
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
      error={error ?? page.error ?? undefined}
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

/** The most a count or a number of days is. */
const MOST = 9999;

/**
 * A whole number typed: a count, a number of days. What is no such number ("-5", "1,5") stays as
 * typed and is not saved; `onChange` then gives "".
 */
const NumberField = ({
  label,
  value,
  onChange,
  error,
  hint,
  max = MOST,
  isRequired = true,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (digits: string) => void;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  readonly max?: number;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field
    label={label}
    isRequired={isRequired}
    error={error}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) => (
      <ScaledInput
        {...props}
        scaleDigits={0}
        max={max}
        value={value === "" ? null : Number(value)}
        onChange={(number) => onChange(number === null ? "" : String(number))}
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

/** How many rows a list draws; they start over with another `question` (a tab, a search). */
const useDrawn = (
  question: string
): { readonly drawn: number; readonly more: () => void } => {
  const [asked, setAsked] = useState({ question, drawn: LIST_ROWS });
  const drawn = asked.question === question ? asked.drawn : LIST_ROWS;
  return {
    drawn,
    more: () => setAsked({ question, drawn: drawn + LIST_ROWS }),
  };
};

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
  const list = useMoreList<Item>(channel, query);
  const { data, error, isLoading, reload } = list;
  return {
    rows: [...(data?.rows ?? [])],
    error,
    isLoading,
    reload,
    footer:
      data === null || data.total === 0
        ? {}
        : { footer: <ListCount list={list} /> },
  };
};

export type { AccountRow, Call, Filters, Named, Page, Part, Row, Stay };
export {
  attempt,
  capital,
  DayField,
  emptyText,
  formFields,
  GROUP_TONES,
  LIST_LIMIT,
  NumberField,
  numberOf,
  phoneEnd,
  RecordChoice,
  saveCell,
  toast,
  textOf,
  today,
  useDrawn,
  useEngine,
  useFieldSave,
  useFresh,
  useHistory,
  useKnownFields,
  useOpen,
  useReckoning,
  useOption,
  useSaid,
  useSave,
  useScreenNavigation,
};

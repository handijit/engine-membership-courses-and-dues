import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  Reference,
  TableCard,
  useReadOnly,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  Alert,
  DataTable,
  Field,
  formatDateTime,
  Input,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement, RefObject } from "react";
import { useEffect, useRef, useState } from "react";

import { ONE_LINE } from "../columns";
import { RowButton } from "../buttons";
import { useDocuments } from "../documents";
import { ReasonDialog } from "../dialogs/reason";
import { attempt, today, useEngine, useOpen } from "../kit";
import type { Named } from "../kit";
import { ListScreen, listTab, rulesTab } from "../list";
import { PASS_COLUMNS } from "../passes";
import type { Pass } from "../passes";
import type { GateTab } from "../routes";
import { NumberRules } from "../rules";

/** What the door says of a card (`gate.enter`). */
type Answer = {
  readonly pass: string;
  readonly isAllowed: boolean;
  readonly direction: "in" | "out";
  readonly message: string;
  readonly warnings: readonly { readonly message: string }[];
  readonly person: {
    readonly id: string;
    readonly name: string;
    readonly service: string | null;
    readonly endsOn: string | null;
    readonly remaining: number | null;
    readonly photo: string | null;
  } | null;
};
/** One the typed name or phone may mean (`gate.find`). */
type Choice = Named & { readonly phone: string | null };
type Inside = {
  readonly contact: string;
  readonly name: string;
  readonly since: string;
};

/** The photo of who came, beside the name: the one at the door sees that the card is theirs. */
const Photo = ({
  hash,
  name,
}: {
  readonly hash: string;
  readonly name: string;
}): ReactElement | null => {
  const documents = useDocuments();
  const { data } = useLoad(
    async () => ({ of: hash, found: await documents.thumbnails([hash]) }),
    [hash]
  );
  const picture = data?.of === hash ? data.found[hash] : null;
  return typeof picture === "string" ? (
    <img className="hd-membership-gate__photo" src={picture} alt={name} />
  ) : null;
};

/** The answer to the last card, read from a step away. */
const Decision = ({
  answer,
  onOverride,
}: {
  readonly answer: Answer;
  readonly onOverride: () => void;
}): ReactElement => {
  const open = useOpen();
  const { direction, isAllowed, message, person, warnings } = answer;
  return (
    <>
      <div
        className="hd-membership-gate"
        data-answer={isAllowed ? "yes" : "no"}
        role="status"
      >
        <strong>
          {!isAllowed
            ? "Geçemez"
            : direction === "in"
              ? "Geçebilir"
              : "Çıkış yapıldı"}
        </strong>
        {!isAllowed && <span>{message}</span>}
        {typeof person?.photo === "string" && (
          <Photo hash={person.photo} name={person.name} />
        )}
        {person !== null && (
          <span>
            <Reference text={person.name} onOpen={open("person", person.id)} />
          </span>
        )}
        {person?.service != null && (
          <span>
            {[
              person.service,
              person.endsOn === null
                ? null
                : `bitiş ${formatDay(person.endsOn)}`,
              person.remaining === null
                ? null
                : `kalan giriş hakkı ${String(person.remaining)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </div>
      {warnings.map(({ message: warning }) => (
        <Alert key={warning} tone="warning">
          {warning}
        </Alert>
      ))}
      {!isAllowed && person !== null && (
        <div>
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={onOverride}
          >
            Yine de geçir
          </WriteButton>
        </div>
      )}
    </>
  );
};

const OPEN = "[role=dialog], [role=alertdialog], [role=menu], [role=listbox]";

/** Whether something is open over the page, or the user writes in a field of it. */
const isBusy = (): boolean =>
  document.querySelector(OPEN) !== null ||
  document.activeElement?.matches(
    "input, textarea, select, [contenteditable]"
  ) === true;

/**
 * The reader's field is ready whenever the door's screen is: the focus comes back to it after a
 * press elsewhere, when a window over the page closes and when the program is returned to. The
 * keyboard still walks the page.
 */
const useReaderFocus = (field: RefObject<HTMLInputElement | null>): void => {
  useEffect(() => {
    let isOpen = document.querySelector(OPEN) !== null;
    let timer = 0;
    // Tab past the page's last button leaves the window and comes back to it: not a return to the
    // program, and the focus stays where the keyboard took it until a press or a window's closing.
    let isWalking = false;
    // What closes gives the focus back to its own button first.
    const take = (): void => {
      isWalking = false;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!isBusy()) field.current?.focus();
      }, 0);
    };
    const onClick = (event: MouseEvent): void => {
      // A press of the keyboard on a button has no count.
      if (event.detail > 0) take();
    };
    const onTab = (event: KeyboardEvent): void => {
      if (event.key !== "Tab") return;
      isWalking = true;
      window.clearTimeout(timer);
    };
    const onReturn = (): void => {
      if (!isWalking) take();
    };
    const watcher = new MutationObserver(() => {
      const wasOpen = isOpen;
      isOpen = document.querySelector(OPEN) !== null;
      if (wasOpen && !isOpen) take();
    });
    watcher.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onTab, true);
    window.addEventListener("focus", onReturn);
    return () => {
      window.clearTimeout(timer);
      watcher.disconnect();
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onTab, true);
      window.removeEventListener("focus", onReturn);
    };
  }, [field]);
};

/** Giriş ekranı: the field the reader writes to, the answer, and those inside. */
const Desk = ({
  onPassed,
}: {
  readonly onPassed: () => void;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const open = useOpen();
  const field = useRef<HTMLInputElement>(null);
  /** Why nobody is let in now: a pass is a record, which a read-only program does not write. */
  const locked = useReadOnly();
  /** The cards read so far, one after the other: two at once are both answered. */
  const readings = useRef<Promise<unknown>>(Promise.resolve());
  const [code, setCode] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [choices, setChoices] = useState<readonly Choice[]>([]);
  const [isOverriding, setOverriding] = useState(false);
  const inside = useLoad(
    () => call<readonly Inside[]>("gate.inside"),
    [answer]
  );
  useEffect(() => {
    if (!isOverriding) field.current?.focus();
  }, [answer, isOverriding]);
  useReaderFocus(field);
  // A reader types wherever the focus is, and at the door its card is always for the door: after a
  // press elsewhere on the page the first character brings the focus back to the field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key.length !== 1 || event.key === " ") return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (!isBusy()) field.current?.focus();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);
  const passed = (next: Answer): void => {
    setAnswer(next);
    setChoices([]);
    onPassed();
  };
  const read = (): void => {
    const typed = code.trim();
    if (typed === "") return;
    setCode("");
    readings.current = readings.current.then(() =>
      attempt(async () => {
        const found = await call<readonly Choice[]>("gate.find", {
          text: typed,
        });
        if (found.length === 0)
          passed(await call<Answer>("gate.enter", { code: typed }));
        else {
          setAnswer(null);
          setChoices(found);
        }
      })
    );
  };
  return (
    <div className="hd-membership-desk">
      <ContentCard title="Kartı okutun" testId="gate-desk">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            read();
          }}
        >
          <Field
            label="Kart, ad ya da telefon"
            hint={
              locked?.tooltip ??
              "Okuyucu kodu kendisi yazar. Kartı yanında değilse adını ya da telefonunu yazıp Enter'a basın."
            }
          >
            {(props) => (
              <Input
                {...props}
                ref={field}
                disabled={locked !== null}
                value={code}
                autoComplete="off"
                maxLength={500}
                onChange={(event) => setCode(event.target.value)}
              />
            )}
          </Field>
        </form>
        {choices.length > 0 && (
          <DataTable<Choice>
            label="Bulunan kişiler"
            rows={[...choices]}
            getRowKey={(row) => row.id}
            columns={[
              {
                key: "name",
                readOnly: "log",
                label: term("person"),
                isAlwaysVisible: true,
                render: (row) => row.name,
              },
              {
                key: "phone",
                readOnly: "log",
                label: "Telefon",
                render: (row) => row.phone ?? "–",
              },
              {
                key: "act",
                srLabel: "İşlemler",
                align: "end",
                render: (row) => (
                  <RowButton
                    label="Geçir"
                    onClick={() =>
                      attempt(async () => {
                        passed(
                          await call<Answer>("gate.enter.person", {
                            contact: row.id,
                          })
                        );
                      })
                    }
                  />
                ),
              },
            ]}
          />
        )}
        {answer !== null && (
          <Decision answer={answer} onOverride={() => setOverriding(true)} />
        )}
      </ContentCard>
      <TableCard title={`İçeridekiler (${String(inside.data?.length ?? 0)})`}>
        <DataTable<Inside>
          label="İçeridekiler"
          rows={[...(inside.data ?? [])]}
          getRowKey={(row) => row.contact}
          emptyMessage={inside.error ?? "İçeride kimse yok."}
          columns={[
            {
              key: "name",
              readOnly: "log",
              label: term("person"),
              isAlwaysVisible: true,
              render: (row) => (
                <Reference
                  text={row.name}
                  onOpen={open("person", row.contact)}
                />
              ),
            },
            {
              key: "since",
              readOnly: "log",
              label: "Girişi",
              className: ONE_LINE,
              render: (row) => formatDateTime(row.since),
            },
          ]}
        />
      </TableCard>
      {isOverriding && answer !== null && (
        <ReasonDialog
          title={`Yine de geçir · ${answer.person?.name ?? lower("person")}`}
          description={answer.message}
          submitLabel="Geçir"
          onClose={() => setOverriding(false)}
          onSubmit={async (reason) => {
            passed(
              await call<Answer>("gate.override", {
                pass: answer.pass,
                reason,
              })
            );
          }}
        />
      )}
    </div>
  );
};

/** Giriş: the door's own screen first, then who came today, who was refused, and the rules. */
const GatePage = ({
  tab = "desk",
}: {
  readonly tab?: GateTab;
}): ReactElement => {
  const { call, term } = useEngine();
  const open = useOpen();
  const [revision, setRevision] = useState(0);
  const [taking, setTaking] = useState<Pass | null>(null);
  const again = (): void => setRevision((round) => round + 1);
  const passes = (
    id: GateTab,
    label: string,
    empty: string,
    asked: Readonly<Record<string, unknown>>
  ) =>
    listTab<Pass>({
      closed: "log",
      id,
      label,
      empty,
      placeholder: "Ad",
      source: { channel: "gate.passes", input: { ...asked } },
      columns: [
        {
          key: "name",
          readOnly: "log",
          label: term("person"),
          isAlwaysVisible: true,
          render: ({ contact, name }) =>
            name === null ? (
              "Tanınmadı"
            ) : (
              <Reference text={name} onOpen={open("person", contact)} />
            ),
        },
        ...PASS_COLUMNS,
        {
          key: "act",
          srLabel: "İşlemler",
          align: "end",
          render: (row) =>
            row.isAllowed && !row.isTakenBack ? (
              <RowButton label="Geri al" onClick={() => setTaking(row)} />
            ) : null,
        },
      ],
    });
  return (
    <>
      <ListScreen
        title={term("gate")}
        activeId={tab}
        routeOf={(id) => ({ view: "gate", tab: id as GateTab })}
        revision={revision}
        testId="gate"
        tabs={[
          {
            ...rulesTab(<Desk onPassed={again} />),
            id: "desk",
            label: "Giriş ekranı",
          },
          passes("today", "Bugünkü girişler", "Bugün giriş yok.", {
            from: today(),
            to: today(),
            isRefused: false,
          }),
          passes("refused", "Reddedilen", "Reddedilen giriş yok.", {
            isRefused: true,
          }),
          passes("all", "Tümü", "Henüz giriş yok.", {}),
          rulesTab(
            <NumberRules
              label="Giriş"
              testId="gate-rules"
              rules={[
                {
                  key: "gate.repeat_sec",
                  label: "Aynı kart kaç saniye sonra yeniden okunsun",
                  hint: "Üst üste okutulan kart ikinci kez sayılmaz.",
                  min: 0,
                  max: 86400,
                },
              ]}
              switches={[
                {
                  key: "gate.debt_block",
                  label: "Gecikmiş borcu olan geçmesin",
                  hint: "İşaretli değilse borç yalnız uyarı olarak görünür.",
                },
              ]}
            />
          ),
        ]}
      />
      {taking !== null && (
        <ReasonDialog
          title={`Geçişi geri al · ${taking.name ?? ""}`}
          description="Düşülen giriş hakkı geri verilir."
          submitLabel="Geri al"
          onClose={() => setTaking(null)}
          onSubmit={async (reason) => {
            await call("gate.pass.reverse", { pass: taking.id, reason });
            again();
            toast.success("Geçiş geri alındı.");
          }}
        />
      )}
    </>
  );
};

export { GatePage };

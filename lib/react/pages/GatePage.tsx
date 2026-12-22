import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  Reference,
  TableCard,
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
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";

import { RowButton } from "../buttons";
import { ReasonDialog } from "../dialogs/reason";
import { attempt, today, useEngine, useOpen } from "../kit";
import type { Page } from "../kit";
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
  } | null;
};
type Inside = {
  readonly contact: string;
  readonly name: string;
  readonly since: string;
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

/** Giriş ekranı: the field the reader writes to, the answer, and those inside. */
const Desk = ({
  onPassed,
}: {
  readonly onPassed: () => void;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const open = useOpen();
  const field = useRef<HTMLInputElement>(null);
  /** The cards read so far, one after the other: two at once are both answered. */
  const readings = useRef<Promise<unknown>>(Promise.resolve());
  const [code, setCode] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [isOverriding, setOverriding] = useState(false);
  const inside = useLoad(
    () => call<readonly Inside[]>("gate.inside"),
    [answer]
  );
  useEffect(() => {
    if (!isOverriding) field.current?.focus();
  }, [answer, isOverriding]);
  // A reader types wherever the focus is, and at the door its card is always for the door: after a
  // press elsewhere on the page the first character brings the focus back to the field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key.length !== 1 || event.key === " ") return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const at = document.activeElement;
      if (document.querySelector("[role=dialog], [role=alertdialog]") !== null)
        return;
      if (at?.matches("input, textarea, select, [contenteditable]") === true)
        return;
      field.current?.focus();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);
  const passed = (next: Answer): void => {
    setAnswer(next);
    onPassed();
  };
  const read = (): void => {
    const typed = code.trim();
    if (typed === "") return;
    setCode("");
    readings.current = readings.current.then(() =>
      attempt(async () => {
        passed(await call<Answer>("gate.enter", { code: typed }));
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
            label="Kart, QR ya da numara"
            hint="Okuyucu kodu kendisi yazar. Kartı yanında değilse numarasını yazıp Enter'a basın."
          >
            {(props) => (
              <Input
                {...props}
                ref={field}
                value={code}
                autoComplete="off"
                maxLength={500}
                onChange={(event) => setCode(event.target.value)}
              />
            )}
          </Field>
        </form>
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
              label: "Girişi",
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
      id,
      label,
      empty,
      noun: "geçiş",
      placeholder: "Ad",
      source: (query) =>
        call<Page<Pass>>("gate.passes", { ...asked, ...query }),
      columns: [
        {
          key: "name",
          label: term("person"),
          isAlwaysVisible: true,
          render: ({ contact, name }) =>
            name === null ? (
              "Tanınmayan kart"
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

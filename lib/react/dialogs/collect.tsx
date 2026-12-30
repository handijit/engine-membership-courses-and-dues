import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { useAccept } from "@handijitcom/domain-treasury/react";
import { PAY_METHODS } from "@handijitcom/engine-membership-courses-and-dues";
import type { PayMethod } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Checkbox,
  ChipGroup,
  Field,
  formatMoney,
  FormGrid,
  FormGridItem,
  Input,
  MoneyInput,
  Select,
  TotalsList,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useDebtSaid } from "../debts";
import { useState } from "react";

import {
  DayField,
  phoneEnd,
  RecordChoice,
  textOf,
  toast,
  today,
  useEngine,
  useFresh,
  useSave,
} from "../kit";
import type { Named, Row } from "../kit";

type State = {
  readonly offered: number;
  readonly isBankOnly: boolean;
  readonly balance: number;
  /** The other accounts that owe for the person whose own account this is. */
  readonly owedOn: readonly Named[];
  /** Person by person what is to be paid now, where a family's account holds more than one's. */
  readonly shares: readonly {
    readonly name: string;
    readonly amount: number;
  }[];
};

/** Takes the money of an account: the oldest debt closes first; the receipt is offered at once. */
const useCollecting = (): ((payment: {
  readonly account: string;
  /** Whom it is taken for: their debts close first. */
  readonly contact?: string;
  readonly amount: number;
  readonly method: PayMethod;
  readonly isBankOnly: boolean;
  /** The day it came. */
  readonly on: string;
}) => Promise<void>) => {
  const { call, print } = useEngine();
  return async ({ account, contact, amount, method, isBankOnly, on }) => {
    const { movement } = await call<{ movement: string }>("billing.collect", {
      account,
      ...(contact === undefined ? {} : { contact }),
      amount,
      method,
      on,
    });
    toast.success(`${formatMoney(amount)} tahsil edildi.`, {
      ...(isBankOnly && method === "cash"
        ? {
            description:
              "Bu kursun ücreti banka yoluyla alınır (MEB, md. 55); nakit tahsilat denetimde sorulabilir.",
          }
        : {}),
      action: {
        label: "Makbuzu yazdır",
        onClick: () => void print({ output: "payment", record: movement }),
      },
    });
  };
};

/** The ways to pay; a course under the MEB rules is paid through a bank: money in hand comes last. */
const methodsOf = (
  isBankOnly: boolean
): readonly (typeof PAY_METHODS)[number][] =>
  isBankOnly ? [...PAY_METHODS].reverse() : PAY_METHODS;

/** What is taken over the debt is said yes to by its own tick: a slip of the hand pays years ahead. */
const useOverDebt = (
  balance: number,
  amount: number | null
): {
  readonly problem: string | false;
  readonly field: ReactElement | null;
} => {
  const [sure, setSure] = useState<number | null>(null);
  const over = balance > 0 ? Math.max(0, (amount ?? 0) - balance) : 0;
  return {
    problem:
      over > 0 &&
      sure !== amount &&
      "Tutar borçtan fazla. Düzeltin ya da fazlasının kalacağını işaretleyin.",
    field:
      over === 0 ? null : (
        <FormGridItem span={12}>
          <Checkbox
            label={`Borcu ${formatMoney(balance)}. Fazlası (${formatMoney(over)}) sonraki borcuna kalsın`}
            checked={sure === amount}
            onChange={(event) => setSure(event.target.checked ? amount : null)}
          />
        </FormGridItem>
      ),
  };
};

/** Whose the money is, where a family pays for more than one. */
const Shares = ({ shares }: Pick<State, "shares">): ReactElement | null =>
  shares.length === 0 ? null : (
    <FormGridItem span={12}>
      <TotalsList
        items={shares.map(({ name, amount }) => ({
          term: name,
          description: formatMoney(amount),
        }))}
      />
    </FormGridItem>
  );

/**
 * Tahsil et of an account that is open: what is owed is offered, a part of it may be paid. Taken
 * for one of a family (`contact`), theirs is offered and closed first.
 */
const CollectFor = ({
  account,
  contact,
  onClose,
  onCollected,
}: {
  readonly account: Named;
  readonly contact?: string;
  readonly onClose: () => void;
  readonly onCollected: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const collect = useCollecting();
  const [typed, setTyped] = useState<number | null | undefined>(undefined);
  const [picked, setPicked] = useState<PayMethod | null>(null);
  const [on, setOn] = useState(today);
  const save = useSave(["on", "amount"]);
  const load = useLoad(
    () =>
      call<State>("party.account.state", {
        account: account.id,
        ...(contact === undefined ? {} : { contact }),
      }),
    [account.id, contact]
  );
  const state = load.data;
  const offered = state !== null && state.offered > 0 ? state.offered : null;
  const amount = typed === undefined ? offered : typed;
  const over = useOverDebt(state?.balance ?? 0, amount);
  const methods = methodsOf(state?.isBankOnly === true);
  const method = picked ?? (methods[0] as (typeof methods)[number]).value;
  const later = state === null ? 0 : state.balance - state.offered;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Tahsil et · ${account.name}`}
      submitLabel="Tahsil et"
      isSubmitting={save.isSaving}
      reads={[load]}
      isDirty={typed !== undefined}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            collect({
              account: account.id,
              ...(contact === undefined ? {} : { contact }),
              amount: amount as number,
              method,
              isBankOnly: state?.isBankOnly === true,
              on,
            }),
          { amount: (amount ?? 0) <= 0 ? "Tutarı yazın." : over.problem }
        );
        if (isDone) onCollected();
      }}
      size="compact"
      testId="collect-dialog"
    >
      <FormGrid>
        <Shares shares={state?.shares ?? []} />
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            value={amount}
            onChange={setTyped}
            error={save.fieldError("amount")}
            {...(offered !== null && later > 0
              ? {
                  hint:
                    contact !== undefined && (state?.shares.length ?? 0) > 0
                      ? `Birlikte ödenen bütün borç ${formatMoney((state as State).balance)}. Önce bu kişinin borcu kapanır.`
                      : `Vadesi gelen tutar. Tüm borcu ${formatMoney((state as State).balance)}.`,
                }
              : {})}
          />
        </FormGridItem>
        {over.field}
        <FormGridItem span={12}>
          <MethodField value={method} onChange={setPicked} methods={methods} />
        </FormGridItem>
        <FormGridItem span={12}>
          <DayField
            label="Tahsilat günü"
            value={on}
            onChange={setOn}
            max={today()}
            error={save.fieldError("on")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** An account in a list to pick from: a family's with those it pays for. */
const payerOf = (row: Row): string => {
  const [name, learners] = [String(row["name"]), textOf(row, "learners")];
  return learners === null || learners === name
    ? name
    : `${name} (${learners})`;
};

/** Beside it: the end of the phone and what is owed. */
const owedOf = (row: Row): string | null => {
  const owed = Number(row["balance"] ?? 0);
  const said = [
    phoneEnd(row),
    owed > 0 ? `borcu ${formatMoney(owed)}` : null,
  ].filter((each) => each !== null);
  return said.length === 0 ? null : said.join(" · ");
};

/** Tahsil et without an account open: whose it is, and what they owe is filled in under it. */
const CollectFrom = ({
  onClose,
  onCollected,
}: {
  readonly onClose: () => void;
  readonly onCollected: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const collect = useCollecting();
  const [account, setAccount] = useState<Named | null>(null);
  // What the user said over what is offered; another account starts anew.
  const [typed, setTyped] = useState<number | null | undefined>(undefined);
  const [picked, setPicked] = useState<PayMethod | null>(null);
  const [on, setOn] = useState(today);
  const save = useSave(["on", "account", "amount"]);
  const load = useFresh(async () => {
    if (account === null) return null;
    const stateOf = (id: string) =>
      call<State>("party.account.state", { account: id });
    const own = await stateOf(account.id);
    const [other, ...rest] = own.owedOn;
    // Owed on one account alone, another's: the window goes to it, and says so by its name.
    return other !== undefined && rest.length === 0 && own.balance <= 0
      ? { payer: other, ...(await stateOf(other.id)) }
      : { payer: account, ...own };
  }, [account?.id]);
  const state = load.data;
  const payer = state?.payer ?? account;
  const isMoved = payer?.id !== account?.id;
  const elsewhere = (state?.owedOn ?? [])
    .map(({ name }) => `"${name}"`)
    .join(", ");
  const offered = state !== null && state.offered > 0 ? state.offered : null;
  const amount = typed === undefined ? offered : typed;
  const over = useOverDebt(state?.balance ?? 0, amount);
  const methods = methodsOf(state?.isBankOnly === true);
  const method = picked ?? (methods[0] as (typeof methods)[number]).value;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Tahsil et"
      submitLabel="Tahsil et"
      isSubmitting={save.isSaving}
      reads={[load]}
      isDirty={typed !== undefined}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            collect({
              account: (payer as Named).id,
              amount: amount as number,
              method,
              isBankOnly: state?.isBankOnly === true,
              on,
            }),
          {
            account: account === null && "Kimden alındığını seçin.",
            amount: (amount ?? 0) <= 0 ? "Tutarı yazın." : over.problem,
          }
        );
        if (isDone) onCollected();
      }}
      size="compact"
      testId="collect-from-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="party.account"
            label="Kimden"
            nameOf={payerOf}
            detailOf={owedOf}
            value={payer}
            {...(isMoved
              ? { hint: `${(account as Named).name} için borç bu hesapta.` }
              : {})}
            onChange={(next) => {
              setAccount(next);
              setTyped(undefined);
            }}
            error={save.fieldError("account")}
            isRequired
          />
        </FormGridItem>
        <Shares shares={state?.shares ?? []} />
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            value={amount}
            onChange={setTyped}
            error={save.fieldError("amount")}
            {...(elsewhere !== ""
              ? {
                  hint: `${offered === null ? "Borcu şurada" : "Şurada da borcu var"}: ${elsewhere}. Oradan alınacaksa Kimden alanında onu seçin.`,
                }
              : state !== null && offered === null
                ? { hint: "Borcu yok; alınan para hesabında alacak kalır." }
                : {})}
          />
        </FormGridItem>
        {over.field}
        <FormGridItem span={12}>
          <MethodField value={method} onChange={setPicked} methods={methods} />
        </FormGridItem>
        <FormGridItem span={12}>
          <DayField
            label="Tahsilat günü"
            value={on}
            onChange={setOn}
            max={today()}
            error={save.fieldError("on")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** The way the money came, or one the user picks. */
type GivenBackBy = PayMethod | "same";

/** Parayı geri ver: what the account is owed, the whole or a part of it. */
const GiveBackDialog = ({
  account,
  most,
  onClose,
  onSaved,
}: {
  readonly account: Named;
  /** What it is owed. */
  readonly most: number;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const ask = useAccept();
  const [amount, setAmount] = useState<number | null>(most);
  const [by, setBy] = useState<GivenBackBy>("same");
  const save = useSave(["amount"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Parayı geri ver · ${account.name}`}
      description={`Alacağı ${formatMoney(most)}.`}
      submitLabel="Geri ver"
      isSubmitting={save.isSaving}
      isDirty={amount !== most}
      error={save.error}
      onSubmit={async () => {
        let paid = "";
        const isDone = await save.run(
          async () => {
            const given = {
              account: account.id,
              amount,
              method: by === "same" ? null : by,
            };
            const { movements } = await ask(given, (yes) =>
              call<{ movements: readonly string[] }>("billing.giveBack", {
                ...given,
                ...yes,
              })
            );
            paid = movements[0] as string;
          },
          { amount: (amount ?? 0) <= 0 && "Tutarı yazın." }
        );
        if (!isDone) return;
        onClose();
        onSaved();
        toast.success(`${formatMoney(amount ?? 0)} geri verildi.`, {
          action: {
            label: "Makbuzu yazdır",
            onClick: () => void print({ output: "payment", record: paid }),
          },
        });
      }}
      size="compact"
      testId="give-back-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Nasıl verildi">
            {(props) => (
              <ChipGroup<GivenBackBy>
                {...props}
                label="Nasıl verildi"
                options={[
                  { value: "same", label: "Alındığı gibi" },
                  ...PAY_METHODS.map(({ value, label }) => ({ value, label })),
                ]}
                value={by}
                onChange={(next) => setBy(next ?? by)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Borç yaz: one charge by hand, of an item, to be paid by a day. */
const ChargeDialog = ({
  account,
  contact,
  onClose,
  onSaved,
}: {
  readonly account: Named;
  /** Whom it is for, when the account is a family's. */
  readonly contact?: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const said = useDebtSaid();
  const [item, setItem] = useState<Named | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [description, setDescription] = useState("");
  const [dueOn, setDueOn] = useState(today);
  const save = useSave(["item", "amount", "description", "dueOn"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Borç yaz · ${account.name}`}
      submitLabel="Borcu yaz"
      isSubmitting={save.isSaving}
      isDirty={item !== null || amount !== null || description !== ""}
      error={save.error}
      onSubmit={async () => {
        let accrual = "";
        const isDone = await save.run(
          async () => {
            ({ id: accrual } = await call<{ id: string }>("billing.charge", {
              account: account.id,
              ...(contact === undefined ? {} : { contact }),
              item: item?.id,
              amount,
              dueOn,
              description: description.trim(),
            }));
          },
          {
            item: item === null && "Kalemi seçin.",
            amount: (amount ?? 0) <= 0 && "Tutarı yazın.",
          }
        );
        if (!isDone) return;
        onClose();
        onSaved();
        await said(
          "Borç yazıldı.",
          {
            debt: accrual,
            before: null,
            left: { amount: amount as number, dueOn },
          },
          onSaved
        );
      }}
      size="compact"
      testId="charge-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="catalog.revenue-item"
            label={term("revenueItem")}
            placeholder="Ad"
            value={item}
            onChange={setItem}
            filters={{ active: true }}
            error={save.fieldError("item")}
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <MoneyField
            label="Tutar"
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="Son ödeme günü"
            value={dueOn}
            onChange={setDueOn}
            error={save.fieldError("dueOn")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="Açıklama"
            hint="Boşsa kalemin adı yazılır."
            error={save.fieldError("description")}
          >
            {(props) => (
              <Input
                {...props}
                maxLength={300}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** An amount of money in a form. */
const MoneyField = ({
  label,
  value,
  onChange,
  error,
  hint,
  isRequired = true,
}: {
  readonly label: string;
  readonly value: number | null;
  readonly onChange: (amount: number | null) => void;
  readonly error?: string | undefined;
  readonly hint?: string;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field
    label={label}
    isRequired={isRequired}
    error={error}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) => (
      <MoneyInput
        {...props}
        minorDigits={2}
        currency="TL"
        value={value}
        onChange={onChange}
      />
    )}
  </Field>
);

/** The way money comes in or goes out. */
const MethodField = ({
  label = "Ödeme türü",
  value,
  onChange,
  methods = PAY_METHODS,
}: {
  readonly label?: string;
  readonly value: PayMethod;
  readonly onChange: (method: PayMethod) => void;
  /** The ways offered, in their order. */
  readonly methods?: readonly (typeof PAY_METHODS)[number][];
}): ReactElement => (
  <Field label={label}>
    {({ id }) => (
      <ChipGroup<PayMethod>
        id={id}
        label={label}
        options={methods.map(({ value: method, label: name }) => ({
          value: method,
          label: name,
        }))}
        value={value}
        onChange={(next) => {
          if (next !== null) onChange(next);
        }}
      />
    )}
  </Field>
);

/** Teminat: money held for an account, not taken off its debt; or a part of it given back. */
const DepositDialog = ({
  held,
  account: given,
  onClose,
  onSaved,
}: {
  /** The deposit given back from; without it one is taken. */
  readonly held?: {
    readonly id: string;
    readonly name: string;
    readonly remaining: number;
  };
  readonly account?: Named;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const ask = useAccept();
  const [account, setAccount] = useState<Named | null>(given ?? null);
  const [amount, setAmount] = useState<number | null>(held?.remaining ?? null);
  const [method, setMethod] = useState<PayMethod>("cash");
  const save = useSave(["account", "amount"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={
        held === undefined ? "Teminat al" : `Teminatı iade et · ${held.name}`
      }
      description={
        held === undefined
          ? "Borçtan düşülmez; geri verilene kadar emanette durur."
          : `Emanette ${formatMoney(held.remaining)} var.`
      }
      submitLabel={held === undefined ? "Teminatı al" : "İade et"}
      isSubmitting={save.isSaving}
      isDirty={account !== null && held === undefined}
      error={save.error}
      onSubmit={async () => {
        let movement = "";
        const isDone = await save.run(
          async () => {
            const taken = { amount, method, note: null };
            ({ movement } =
              held === undefined
                ? await call<{ movement: string }>("treasury.deposit.receive", {
                    ...taken,
                    account: account?.id,
                  })
                : await ask(taken, (yes) =>
                    call<{ movement: string }>("treasury.deposit.refund", {
                      ...taken,
                      ...yes,
                      deposit: held.id,
                    })
                  ));
          },
          {
            account:
              held === undefined &&
              account === null &&
              "Kimden alındığını seçin.",
            amount: (amount ?? 0) <= 0 && "Tutarı yazın.",
          }
        );
        if (!isDone) return;
        onClose();
        onSaved();
        toast.success(
          held === undefined ? "Teminat alındı." : "Teminat iade edildi.",
          {
            action: {
              label: "Makbuzu yazdır",
              onClick: () =>
                void print({ output: "payment", record: movement }),
            },
          }
        );
      }}
      size="compact"
      testId="deposit-dialog"
    >
      <FormGrid>
        {held === undefined && given === undefined && (
          <FormGridItem span={12}>
            <RecordChoice
              channel="party.account"
              label="Kimden"
              value={account}
              onChange={setAccount}
              error={save.fieldError("account")}
              isRequired
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <MethodField value={method} onChange={setMethod} />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Money put in a till or a bank by hand, or taken out: what was in it at the start, the owner's own. */
const CashMoveDialog = ({
  accounts,
  onClose,
  onSaved,
}: {
  /** The tills and banks, the one used first at the top. */
  readonly accounts: readonly Named[];
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const ask = useAccept();
  const [way, setWay] = useState<"in" | "out">("in");
  const [account, setAccount] = useState(accounts[0]?.id ?? "");
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(today);
  const [description, setDescription] = useState("");
  const save = useSave(["amount", "date", "description"]);
  const isIn = way === "in";
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Para girişi ya da çıkışı"
      description="Gelir ya da gider sayılmaz: kasadaki ilk para, sizin koyduğunuz ya da aldığınız para."
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      isDirty={amount !== null || description !== ""}
      error={save.error}
      onSubmit={async () => {
        const moved = { account, isIn, amount, date, description };
        const isDone = await save.run(
          () =>
            ask(moved, (yes) => call("treasury.move", { ...moved, ...yes })),
          { amount: (amount ?? 0) <= 0 && "Tutarı yazın." }
        );
        if (!isDone) return;
        onClose();
        onSaved();
        toast.success(
          `${formatMoney(amount ?? 0)} ${isIn ? "girişi" : "çıkışı"} yazıldı.`
        );
      }}
      size="compact"
      testId="cash-move-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Para">
            {(props) => (
              <ChipGroup<"in" | "out">
                {...props}
                label="Para"
                options={[
                  { value: "in", label: "Girdi" },
                  { value: "out", label: "Çıktı" },
                ]}
                value={way}
                onChange={(next) => setWay(next ?? "in")}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label={isIn ? "Nereye" : "Nereden"}>
            {(props) => (
              <Select<string>
                {...props}
                label={isIn ? "Nereye" : "Nereden"}
                options={accounts.map(({ id, name }) => ({
                  value: id,
                  label: name,
                }))}
                value={account}
                onChange={setAccount}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <MoneyField
            label="Tutar"
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="Tarih"
            value={date}
            onChange={setDate}
            error={save.fieldError("date")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Açıklama" error={save.fieldError("description")}>
            {(props) => (
              <Input
                {...props}
                maxLength={300}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export {
  CashMoveDialog,
  ChargeDialog,
  CollectFor,
  CollectFrom,
  DepositDialog,
  GiveBackDialog,
  MethodField,
  MoneyField,
};

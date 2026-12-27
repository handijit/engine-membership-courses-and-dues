import { useLoad } from "@handijitcom/app-kit/program-react";
import { CollectDialog, WriteFormDialog } from "@handijitcom/app-kit/react";
import { PAY_METHODS } from "@handijitcom/engine-membership-courses-and-dues";
import type { PayMethod } from "@handijitcom/engine-membership-courses-and-dues";
import {
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  MoneyInput,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  DayField,
  RecordChoice,
  textOf,
  today,
  useEngine,
  useFresh,
  useSaid,
  useSave,
} from "../kit";
import type { Named, Row } from "../kit";

type State = {
  readonly offered: number;
  readonly isBankOnly: boolean;
  readonly balance: number;
  /** The other accounts that owe for the person whose own account this is. */
  readonly owedOn: readonly Named[];
};

/** Takes the money of an account: the oldest debt closes first; the receipt is offered at once. */
const useCollecting = (): ((payment: {
  readonly account: string;
  readonly amount: number;
  readonly method: PayMethod;
  readonly isBankOnly: boolean;
}) => Promise<void>) => {
  const { call, print } = useEngine();
  return async ({ account, amount, method, isBankOnly }) => {
    const { movement } = await call<{ movement: string }>("billing.collect", {
      account,
      amount,
      method,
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

/** Tahsil et of an account that is open: what is owed is offered, a part of it may be paid. */
const CollectFor = ({
  account,
  onClose,
  onCollected,
}: {
  readonly account: Named;
  readonly onClose: () => void;
  readonly onCollected: () => void;
}): ReactElement | null => {
  const { call } = useEngine();
  const collect = useCollecting();
  const state = useLoad(
    () => call<State>("party.account.state", { account: account.id }),
    [account.id]
  );
  if (state.data === null)
    return state.error === null ? null : (
      <WriteFormDialog
        isOpen
        onClose={onClose}
        title={`Tahsil et · ${account.name}`}
        submitLabel="Tahsil et"
        reads={[state]}
        onSubmit={() => undefined}
        size="compact"
        testId="collect-dialog"
      >
        {null}
      </WriteFormDialog>
    );
  const { isBankOnly, offered } = state.data;
  return (
    <CollectDialog<PayMethod>
      isOpen
      onClose={onClose}
      suggested={offered}
      title={`Tahsil et · ${account.name}`}
      methods={methodsOf(isBankOnly)}
      onCollect={async (payment) => {
        await collect({ ...payment, account: account.id, isBankOnly });
        onCollected();
      }}
      testId="collect-dialog"
    />
  );
};

/** An account in a list to pick from: a family's with those it pays for. */
const payerOf = (row: Row): string => {
  const [name, learners] = [String(row["name"]), textOf(row, "learners")];
  return learners === null || learners === name
    ? name
    : `${name} (${learners})`;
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
  const save = useSave(["account", "amount"]);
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
            }),
          {
            account: account === null && "Kimden alındığını seçin.",
            amount: (amount ?? 0) <= 0 && "Tutarı yazın.",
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
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            value={amount}
            onChange={setTyped}
            error={save.fieldError("amount")}
            {...(elsewhere !== ""
              ? {
                  hint: `${offered === null ? "Borcu şu hesaplarda" : "Şu hesapta da borcu var"}: ${elsewhere}. Oradan alınacaksa Kimden alanında onu seçin.`,
                }
              : state !== null && offered === null
                ? { hint: "Borcu yok; alınan para hesabında alacak kalır." }
                : {})}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <MethodField value={method} onChange={setPicked} methods={methods} />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Borç yaz: one charge by hand, of an item, to be paid by a day. */
const ChargeDialog = ({
  account,
  onClose,
  onSaved,
}: {
  readonly account: Named;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const said = useSaid();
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
        await said("Borç yazıldı.", onSaved, () =>
          call("billing.charge.reverse", { accrual, reason: "Geri alındı" })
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
            ({ movement } = await call<{ movement: string }>(
              held === undefined
                ? "treasury.deposit.receive"
                : "treasury.deposit.refund",
              {
                ...(held === undefined
                  ? { account: account?.id }
                  : { deposit: held.id }),
                amount,
                method,
                note: null,
              }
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

export {
  ChargeDialog,
  CollectFor,
  CollectFrom,
  DepositDialog,
  MethodField,
  MoneyField,
};

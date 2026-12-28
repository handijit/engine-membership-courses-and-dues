import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { useAccept } from "@handijitcom/domain-treasury/react";
import { SQUAD_ROLES } from "@handijitcom/engine-membership-courses-and-dues";
import type { SquadRole } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Field,
  FormGrid,
  FormGridItem,
  Select,
  StatusBadge,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  DayField,
  emptyText,
  RecordChoice,
  today,
  useEngine,
  useSave,
} from "../kit";
import type { Named, Page } from "../kit";
import { PickTable } from "../pick";
import { MoneyField } from "./collect";

/** One of the team who may be put in the squad (`match.candidates`). */
type Candidate = {
  readonly contact: string;
  readonly name: string;
  readonly missing: readonly string[];
};

/** What one still owes the day, said beside their name. */
const Missing = ({
  missing,
}: {
  readonly missing: readonly string[];
}): ReactElement =>
  missing.length === 0 ? (
    <>Tamam</>
  ) : (
    <StatusBadge tone="danger">{missing.join(", ")}</StatusBadge>
  );

const RoleField = ({
  value,
  onChange,
}: {
  readonly value: SquadRole;
  readonly onChange: (role: SquadRole) => void;
}): ReactElement => (
  <Field label="Görevi">
    {(props) => (
      <Select<SquadRole>
        {...props}
        label="Görevi"
        options={SQUAD_ROLES.map((role) => ({ ...role }))}
        value={value}
        onChange={onChange}
      />
    )}
  </Field>
);

/** Kadroyu kur: the team's people, all picked, what each lacks beside them. */
const SquadDialog = ({
  match,
  onClose,
  onSaved,
}: {
  readonly match: string;
  readonly onClose: () => void;
  readonly onSaved: (text: string) => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const load = useLoad(
    () => call<readonly Candidate[]>("match.candidates", { match }),
    [match]
  );
  const rows = load.data ?? [];
  const picked = rows.filter(({ contact }) => !left.has(contact));
  const save = useSave();
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Kadroyu kur"
      submitLabel={
        picked.length === 0
          ? "Kadroya al"
          : `${String(picked.length)} kişiyi kadroya al`
      }
      isSubmitting={save.isSaving}
      reads={[load]}
      isSubmitDisabled={picked.length === 0}
      submitDisabledReason="En az bir kişi seçin."
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("match.squad.save", {
            match,
            players: picked.map(({ contact }) => ({ contact })),
          })
        );
        if (!isDone) return;
        onClose();
        onSaved(`${String(picked.length)} kişi kadroya alındı.`);
      }}
      size="standard"
      testId="squad-dialog"
    >
      <PickTable<Candidate>
        label="Kadroya alınacaklar"
        rows={rows}
        keyOf={({ contact }) => contact}
        nameOf={({ name }) => name}
        left={left}
        onChange={setLeft}
        emptyMessage={emptyText(load, "Kadroya eklenecek kimse kalmadı.")}
        columns={[
          {
            key: "name",
            readOnly: "page",
            label: term("person"),
            isAlwaysVisible: true,
            render: ({ name }) => name,
          },
          {
            key: "missing",
            readOnly: "page",
            label: "Belgeleri",
            render: ({ missing }) => <Missing missing={missing} />,
          },
        ]}
      />
    </WriteFormDialog>
  );
};

/** Başka birini ekle: a guest player, a coach, a masseur. */
const PlayerDialog = ({
  match,
  onClose,
  onSaved,
}: {
  readonly match: string;
  readonly onClose: () => void;
  readonly onSaved: (text: string) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [person, setPerson] = useState<Named | null>(null);
  const [role, setRole] = useState<SquadRole>("staff");
  const save = useSave(["contact"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Başka birini ekle"
      submitLabel="Kadroya al"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("match.squad.save", {
              match,
              players: [{ contact: person?.id, role }],
            }),
          { contact: person === null && "Kişiyi seçin." }
        );
        if (!isDone) return;
        onClose();
        onSaved(`${(person as Named).name} kadroya alındı.`);
      }}
      size="compact"
      testId="player-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="party.contact"
            label="Kişi"
            isRequired
            filters={{ status: ["active"] }}
            value={person}
            onChange={setPerson}
            error={save.fieldError("contact")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <RoleField value={role} onChange={setRole} />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Masraf ekle: money that leaves a till for the match. */
const CostDialog = ({
  match,
  onClose,
  onSaved,
}: {
  readonly match: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const ask = useAccept();
  const accounts = useLoad(
    () => call<Page>("treasury.account:list", { limit: 100 }),
    []
  );
  const active = (accounts.data?.rows ?? []).filter(
    (row) => row["is_active"] === true
  );
  const [category, setCategory] = useState<Named | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [date, setDate] = useState(today());
  const account = picked ?? active[0]?.id ?? null;
  const save = useSave(["category", "amount", "account", "date"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Masraf ekle"
      submitLabel="Masrafı yaz"
      isSubmitting={save.isSaving}
      reads={[accounts]}
      error={save.error}
      onSubmit={async () => {
        const spent = {
          match,
          category: category?.id,
          amount,
          account,
          date,
        };
        const isDone = await save.run(
          () =>
            ask(spent, (yes) =>
              call("match.expense.add", { ...spent, ...yes })
            ),
          {
            category: category === null && "Kalem seçin.",
            amount: (amount ?? 0) <= 0 && "Tutarı yazın.",
            account: account === null && "Kasa ya da banka seçin.",
          }
        );
        if (!isDone) return;
        onClose();
        onSaved();
      }}
      size="compact"
      testId="cost-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="treasury.category"
            label={term("cashCategory")}
            placeholder="Ad"
            isRequired
            filters={{ kind: ["expense"] }}
            value={category}
            onChange={setCategory}
            error={save.fieldError("category")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <MoneyField
            label="Tutar"
            value={amount}
            onChange={setAmount}
            error={save.fieldError("amount")}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label={term("moneyAccount")}
            isRequired
            error={save.fieldError("account")}
          >
            {(props) => (
              <Select<string>
                {...props}
                label={term("moneyAccount")}
                placeholder="Seçin"
                options={active.map((row) => ({
                  value: row.id,
                  label: String(row["name"]),
                }))}
                value={account ?? ""}
                onChange={setPicked}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <DayField
            label="Tarih"
            value={date}
            max={today()}
            onChange={setDate}
            error={save.fieldError("date")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { Candidate };
export { CostDialog, Missing, PlayerDialog, SquadDialog };

import { formatDay } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { TableCard, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  StatusBadge,
} from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton } from "./buttons";
import {
  numberOf,
  textOf,
  useEngine,
  useOption,
  useSaid,
  useSave,
} from "./kit";
import type { Named, Page, Row } from "./kit";
import { PickTable } from "./pick";

const LEGAL_TONES: Readonly<Record<string, StatusTone>> = {
  opened: "danger",
  enforcement: "danger",
  court: "danger",
  settled: "success",
  dropped: "neutral",
};

type Debt = {
  readonly movement: string;
  readonly label: string;
  readonly dueOn: string;
  readonly open: number;
  readonly isOverdue: boolean;
};

/** Hukuki takip: which overdue debts are pursued; a file that is open takes the new ones in. */
const LegalDialog = ({
  account,
  onClose,
  onSaved,
}: {
  readonly account: Named;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const said = useSaid();
  const save = useSave(["reference", "note"]);
  const load = useLoad(async () => {
    const [{ debts }, pursued] = await Promise.all([
      call<{ debts: readonly Debt[] }>("party.account.state", {
        account: account.id,
      }),
      call<readonly string[]>("billing.legal.pursued", { account: account.id }),
    ]);
    return {
      isOpen: pursued.length > 0,
      late: debts.filter(
        ({ isOverdue, movement }) => isOverdue && !pursued.includes(movement)
      ),
    };
  }, [account.id]);
  const { isOpen = false, late = [] } = load.data ?? {};
  const chosen = late.filter(({ movement }) => !left.has(movement));
  const total = chosen.reduce((sum, { open }) => sum + open, 0);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Hukuki takip · ${account.name}`}
      description={
        isOpen
          ? "Seçtiğiniz borçlar süren takip dosyasına eklenir."
          : "Seçtiğiniz borçlar için bir takip dosyası açılır."
      }
      submitLabel={`${formatMoney(total)} borcu takibe al`}
      isSubmitting={save.isSaving}
      isSubmitDisabled={chosen.length === 0}
      isDirty={reference !== "" || note !== "" || left.size > 0}
      error={save.error ?? load.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("billing.legal.open", {
            account: account.id,
            movements: chosen.map(({ movement }) => movement),
            reference,
            note,
          })
        );
        if (!isDone) return;
        onSaved();
        await said("Borç hukuki takibe alındı.", onSaved);
      }}
      size="standard"
      testId="legal-dialog"
    >
      <div className="hd-membership-stack">
        <PickTable<Debt>
          label="Takibe alınacak borçlar"
          rows={late}
          keyOf={({ movement }) => movement}
          nameOf={({ label }) => label}
          left={left}
          onChange={setLeft}
          emptyMessage={
            load.isLoading
              ? "Yükleniyor…"
              : isOpen
                ? "Gecikmiş borçların hepsi zaten takipte."
                : "Gecikmiş borç yok."
          }
          columns={[
            {
              key: "label",
              label: "Borç",
              isAlwaysVisible: true,
              render: ({ label }) => label,
            },
            {
              key: "due",
              label: "Son ödeme",
              render: ({ dueOn }) => formatDay(dueOn),
            },
            {
              key: "open",
              label: "Kalan",
              isMoney: true,
              render: ({ open }) => formatMoney(open),
            },
          ]}
        />
        {!isOpen && (
          <FormGrid>
            <FormGridItem span={6}>
              <Field
                label="Dosya no"
                hint="Henüz yoksa boş bırakın."
                error={save.fieldError("reference")}
              >
                {(props) => (
                  <Input
                    {...props}
                    maxLength={60}
                    value={reference}
                    onChange={(event) => setReference(event.target.value)}
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={6}>
              <Field
                label="Not"
                hint="Avukatın adı ve telefonu gibi."
                error={save.fieldError("note")}
              >
                {(props) => (
                  <Input
                    {...props}
                    maxLength={1000}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                  />
                )}
              </Field>
            </FormGridItem>
          </FormGrid>
        )}
      </div>
    </WriteFormDialog>
  );
};

/** An account's pursuits, the open one first; nothing is drawn for one that has none. */
const LegalCard = ({
  account,
}: {
  readonly account: string;
}): ReactElement | null => {
  const { call } = useEngine();
  const optionOf = useOption();
  const [row, setRow] = useState<Row | null>(null);
  const load = useLoad(
    () =>
      call<Page>("billing.legal:list", {
        filters: { account: [account] },
        limit: 50,
      }),
    [account]
  );
  const rows = load.data?.rows ?? [];
  if (rows.length === 0) return null;
  return (
    <TableCard title="Hukuki takip">
      <DataTable<Row>
        label="Hukuki takip"
        rows={rows}
        getRowKey={({ id }) => id}
        columns={[
          {
            key: "reference",
            label: "Dosya no",
            isAlwaysVisible: true,
            render: (each) => textOf(each, "reference") ?? "–",
          },
          {
            key: "opened",
            label: "Açılış",
            render: (each) => formatDay(textOf(each, "opened_on") as string),
          },
          {
            key: "stage",
            label: "Durum",
            render: (each) => (
              <StatusBadge
                tone={LEGAL_TONES[String(each["stage"])] ?? "neutral"}
              >
                {optionOf("legal", "stage", each["stage"])}
              </StatusBadge>
            ),
          },
          {
            key: "amount",
            label: "Takibe alınan",
            isMoney: true,
            render: (each) => formatMoney(numberOf(each, "amount") ?? 0),
          },
          {
            key: "remaining",
            label: "Kalan",
            isMoney: true,
            render: (each) => formatMoney(numberOf(each, "remaining") ?? 0),
          },
          {
            key: "act",
            srLabel: "İşlemler",
            align: "end",
            render: (each) => (
              <RowButton label="Güncelle" onClick={() => setRow(each)} />
            ),
          },
        ]}
      />
      {row !== null && (
        <ProgramRecordDialog
          record="legal"
          row={row}
          title="Hukuki takip"
          onClose={() => setRow(null)}
          onSaved={() => {
            setRow(null);
            load.reload();
          }}
        />
      )}
    </TableCard>
  );
};

export { LEGAL_TONES, LegalCard, LegalDialog };

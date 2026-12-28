import { useLoad } from "@handijitcom/app-kit/program-react";
import { ContentCard, TableCard } from "@handijitcom/app-kit/react";
import { EVALUATION_RESULTS } from "@handijitcom/engine-membership-courses-and-dues";
import { DataTable, formatDateTime, StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn, StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ONE_LINE } from "./columns";
import { RowButton, RowButtons } from "./buttons";
import { ReasonDialog } from "./dialogs/reason";
import { useEngine } from "./kit";

type Result = "passed" | "failed" | "absent";
/** An evaluation (`assessment.cards`). */
type Card = {
  readonly id: string;
  readonly contact: string;
  readonly name: string;
  readonly group: string | null;
  readonly period: string;
  readonly template: string;
  readonly percent: number | null;
  readonly level: string | null;
  readonly result: Result | null;
};
/** A certificate given (`assessment.certificates`). */
type Certificate = {
  readonly id: string;
  readonly contact: string;
  readonly name: string;
  readonly kind: string;
  readonly no: string;
  readonly code: string;
  readonly issuedAt: string;
  readonly cancelledAt: string | null;
  readonly cancelReason: string | null;
};

const TONES: Readonly<Record<Result, StatusTone>> = {
  passed: "success",
  failed: "danger",
  absent: "neutral",
};
const ResultBadge = ({
  result,
}: {
  readonly result: Result | null;
}): ReactElement => (
  <>
    {result === null ? (
      "–"
    ) : (
      <StatusBadge tone={TONES[result]}>
        {EVALUATION_RESULTS.find(({ value }) => value === result)?.label}
      </StatusBadge>
    )}
  </>
);

/** The columns of evaluations, whoever they are of. */
const useCardColumns = (): readonly DataTableColumn<Card>[] => {
  const { print, term } = useEngine();
  return [
    {
      key: "group",
      readOnly: "computed",
      label: term("group"),
      render: ({ group }) => group ?? "–",
    },
    {
      key: "period",
      readOnly: "computed",
      label: term("period"),
      render: ({ period }) => period,
    },
    {
      key: "template",
      readOnly: "computed",
      label: term("reportTemplate"),
      render: ({ template }) => template,
    },
    {
      key: "percent",
      readOnly: "computed",
      label: "Ortalama",
      isNumeric: true,
      render: ({ level, percent }) =>
        percent === null
          ? "–"
          : [`%${String(Math.round(percent / 100))}`, level]
              .filter(Boolean)
              .join(" · "),
    },
    {
      key: "result",
      readOnly: "computed",
      label: "Sonuç",
      render: ({ result }) => <ResultBadge result={result} />,
    },
    {
      key: "act",
      srLabel: "İşlemler",
      align: "end",
      render: ({ id }) => (
        <RowButton
          label="Yazdır"
          isWrite={false}
          onClick={() =>
            print({ output: "report-card", record: id, layout: "A4" })
          }
        />
      ),
    },
  ];
};

/** The columns of certificates and the dialog that cancels one. */
const useCertificateColumns = (
  onChanged: () => void
): {
  readonly columns: readonly DataTableColumn<Certificate>[];
  readonly dialog: ReactElement | null;
} => {
  const { call, print, profile } = useEngine();
  const [cancelled, setCancelled] = useState<Certificate | null>(null);
  return {
    columns: [
      {
        key: "kind",
        readOnly: "final",
        label: "Belge",
        render: ({ kind }) =>
          profile.certificateKinds.find(({ value }) => value === kind)?.label ??
          kind,
      },
      {
        key: "no",
        readOnly: "final",
        label: "Belge no",
        render: ({ no }) => no,
      },
      {
        key: "code",
        readOnly: "final",
        label: "Doğrulama kodu",
        render: ({ code }) => code,
      },
      {
        key: "issuedAt",
        readOnly: "final",
        label: "Verildi",
        className: ONE_LINE,
        render: ({ issuedAt }) => formatDateTime(issuedAt),
      },
      {
        key: "state",
        readOnly: "final",
        label: "Durum",
        render: ({ cancelReason, cancelledAt }) =>
          cancelledAt === null ? (
            <StatusBadge tone="success">Geçerli</StatusBadge>
          ) : (
            <>
              <StatusBadge tone="neutral">İptal</StatusBadge> {cancelReason}
            </>
          ),
      },
      {
        key: "act",
        srLabel: "İşlemler",
        align: "end",
        render: (row) =>
          row.cancelledAt === null && (
            <RowButtons>
              <RowButton
                label="Yazdır"
                isWrite={false}
                onClick={() =>
                  print({
                    output: "certificate",
                    record: row.id,
                    layout: "A4-landscape",
                  })
                }
              />
              <RowButton label="İptal et" onClick={() => setCancelled(row)} />
            </RowButtons>
          ),
      },
    ],
    dialog:
      cancelled === null ? null : (
        <ReasonDialog
          title={`${cancelled.no} iptal edilsin mi?`}
          description="Belge geçersiz olur ve bir daha basılmaz; numarası kullanılmış kalır."
          submitLabel="Belgeyi iptal et"
          onClose={() => setCancelled(null)}
          onSubmit={async (reason) => {
            await call("assessment.certificate.cancel", {
              id: cancelled.id,
              reason,
            });
            onChanged();
          }}
        />
      ),
  };
};

/** Karneler: a person's evaluations by period, their level and the papers they were given. */
const ReportCards = ({
  person,
  onChanged,
}: {
  readonly person: string;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, profile, term } = useEngine();
  const load = useLoad(
    () =>
      call<{
        level: string | null;
        cards: readonly Card[];
        certificates: readonly Certificate[];
      }>("assessment.person", { contact: person }),
    [person]
  );
  const cards = useCardColumns();
  const given = useCertificateColumns(onChanged);
  const level = load.data?.level ?? null;
  return (
    <>
      {level !== null && (
        <ContentCard title={term("level")}>{level}</ContentCard>
      )}
      <TableCard title={term("reportCard.plural")}>
        <DataTable<Card>
          label={term("reportCard.plural")}
          rows={[...(load.data?.cards ?? [])]}
          getRowKey={({ id }) => id}
          emptyMessage={load.error ?? "Henüz not girilmemiş."}
          columns={[...cards]}
        />
      </TableCard>
      {profile.certificateKinds.length > 0 && (
        <TableCard title={term("certificate.plural")}>
          <DataTable<Certificate>
            label={term("certificate.plural")}
            rows={[...(load.data?.certificates ?? [])]}
            getRowKey={({ id }) => id}
            emptyMessage={load.error ?? "Henüz belge verilmemiş."}
            columns={[...given.columns]}
          />
        </TableCard>
      )}
      {given.dialog}
    </>
  );
};

export type { Card, Certificate, Result };
export { ReportCards, ResultBadge, useCardColumns, useCertificateColumns };

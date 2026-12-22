import { Reference, useNavigation } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";
import { useState } from "react";

import { useCardColumns, useCertificateColumns } from "../cards";
import type { Card, Certificate } from "../cards";
import { count, name, percent, text } from "../columns";
import { CertificateDialog } from "../dialogs/assessment";
import { useEngine, useOpen } from "../kit";
import type { Page } from "../kit";
import { ListScreen, listTab } from "../list";
import type { AssessmentTab, Route } from "../routes";

/** Değerlendirme: the cards of every group, the certificates given and the templates. */
const AssessmentPage = ({
  tab = "cards",
}: {
  readonly tab?: AssessmentTab;
}): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const [revision, setRevision] = useState(0);
  const [isGiving, setGiving] = useState(false);
  const again = (): void => setRevision((round) => round + 1);
  const cards = useCardColumns();
  const certificates = useCertificateColumns(again);
  const person = {
    key: "name",
    label: term("person"),
    isAlwaysVisible: true,
    render: (row: { readonly contact: string; readonly name: string }) => (
      <Reference text={row.name} onOpen={open("person", row.contact)} />
    ),
  };
  return (
    <>
      <ListScreen
        title={term("assessment")}
        activeId={tab}
        routeOf={(id) => ({ view: "assessment", tab: id as AssessmentTab })}
        revision={revision}
        testId="assessment"
        tabs={[
          listTab<Card>({
            id: "cards",
            label: term("reportCard.plural"),
            source: (query) => call<Page<Card>>("assessment.cards", query),
            noun: lower("reportCard"),
            empty: "Henüz not girilmemiş.",
            add: {
              label: "Not gir",
              onClick: () => navigation.navigate({ view: "marks" }),
            },
            columns: [person, ...cards],
          }),
          ...(profile.certificateKinds.length === 0
            ? []
            : [
                listTab<Certificate>({
                  id: "certificates",
                  label: term("certificate.plural"),
                  source: (query) =>
                    call<Page<Certificate>>("assessment.certificates", query),
                  noun: lower("certificate"),
                  placeholder: "Ad, belge no ya da doğrulama kodu",
                  empty: "Henüz belge verilmemiş.",
                  add: {
                    label: `${term("certificate")} ver`,
                    onClick: () => setGiving(true),
                  },
                  columns: [person, ...certificates.columns],
                }),
              ]),
          listTab({
            id: "templates",
            label: "Şablonlar",
            source: "assessment.template",
            record: "report_template",
            noun: "şablon",
            empty: "Henüz şablon yok.",
            emptyHint:
              "Neye not vereceğinizi ve puan aralığını burada yazarsınız.",
            add: { label: "Yeni şablon" },
            columns: [
              name(),
              count("criterion_count", "Ölçüt"),
              text("scale", "Puanlar"),
              percent("pass_pct2", "Geçme sınırı"),
            ],
          }),
        ]}
      />
      {certificates.dialog}
      {isGiving && (
        <CertificateDialog
          person={null}
          onClose={() => setGiving(false)}
          onSaved={() => {
            setGiving(false);
            again();
          }}
        />
      )}
    </>
  );
};

export { AssessmentPage };

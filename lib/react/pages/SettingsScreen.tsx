import type { ProgramBridge } from "@handijitcom/app-kit";
import { formatDay, formatPct } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LICENSE_SECTION,
  LicenseSettingsSection,
  RecordListSettings,
  SampleSettings,
  useCompanySettings,
  useMessageTextSettings,
} from "@handijitcom/app-kit/program-react";
import { SettingsPage, useNavigation } from "@handijitcom/app-kit/react";
import {
  isImported,
  MESSAGE_TEXTS,
} from "@handijitcom/engine-membership-courses-and-dues";
import { FormGrid, FormGridItem, formatPhone } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { FC, ReactElement } from "react";

import { numberOf, textOf, useEngine, useOption } from "../kit";
import type { Row } from "../kit";
import type { Route, SettingsSection } from "../routes";
import { ServiceSettings } from "./ServiceSettings";
import { newFields, useHasFlats } from "./UnitsPage";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSection;
};

/** The sample carries real-looking names: nothing marks them in the lists. */
const SAMPLE_TEXTS = {
  some: (rows: number): string => `${String(rows)} örnek kayıt var.`,
};

const text = (
  key: string,
  label: string,
  more: Partial<DataTableColumn<Row>> = {}
): DataTableColumn<Row> =>
  ({
    key,
    label,
    render: (row: Row) => textOf(row, key) ?? "–",
    ...more,
  }) as DataTableColumn<Row>;
const nameColumn = text("name", "Ad", { isAlwaysVisible: true });
const used: DataTableColumn<Row> = {
  key: "active",
  label: "Kullanımda",
  render: (row) => (row["active"] === false ? "Hayır" : "Evet"),
};
const percent = (key: string, label: string): DataTableColumn<Row> => ({
  key,
  label,
  isNumeric: true,
  render: (row) => {
    const rate = numberOf(row, key);
    return rate === null ? "–" : formatPct(rate as never);
  },
});

/** A short record list of Ayarlar, said in the program's words. */
const Listed = ({
  record,
  termKey,
  columns,
  fields,
}: {
  readonly record: string;
  readonly termKey: string;
  readonly columns: readonly DataTableColumn<Row>[];
  readonly fields?: readonly string[];
}): ReactElement => {
  const { lower, term } = useEngine();
  return (
    <RecordListSettings<Row>
      record={record}
      label={term(`${termKey}.plural`)}
      addLabel={`${term(termKey)} ekle`}
      emptyMessage={`Henüz ${lower(termKey)} yok.`}
      columns={columns}
      {...(fields === undefined ? {} : { fields })}
    />
  );
};

/** Two lists of one section, one under the other. */
const Pair = ({
  first,
  second,
}: {
  readonly first: ReactElement;
  readonly second: ReactElement;
}): ReactElement => (
  <FormGrid>
    <FormGridItem span={12}>{first}</FormGridItem>
    <FormGridItem span={12}>{second}</FormGridItem>
  </FormGrid>
);

/** Ayarlar (TASARIM section 3): app-kit's sections, the engine's own above Yedekleme. */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const navigation = useNavigation<Route>();
  const { has, profile, records, term } = useEngine();
  const optionOf = useOption();
  const hasFlats = useHasFlats();
  const company = useCompanySettings();
  const messages = useMessageTextSettings({
    texts: MESSAGE_TEXTS,
    commonMarks: { recipient: profile.personMark },
  });
  const hasImport = records.some(isImported);
  return (
    <SettingsPage<SettingsSection>
      sections={[
        { id: "company", label: "Firma", ...company },
        {
          id: "staff",
          label: term("staff.plural"),
          content: (
            <Listed
              record="employee"
              termKey="staff"
              columns={[
                nameColumn,
                text("title", "Unvan"),
                {
                  key: "phone",
                  label: "Telefon",
                  render: (row) => {
                    const phone = textOf(row, "phone");
                    return phone === null ? "–" : formatPhone(phone);
                  },
                },
                {
                  key: "active",
                  label: "Çalışıyor",
                  render: (row) => (row["active"] === false ? "Hayır" : "Evet"),
                },
              ]}
            />
          ),
        },
        // With a menu item of their own the places are not listed twice.
        ...(profile.menu.includes("units")
          ? []
          : [
              {
                id: "units" as const,
                label: term("unit.plural"),
                content: (
                  <Listed
                    record="unit"
                    termKey="unit"
                    fields={newFields(hasFlats)}
                    columns={[
                      text("path", "Ad", { isAlwaysVisible: true }),
                      {
                        key: "kind",
                        label: "Tür",
                        render: (row) => optionOf("unit", "kind", row["kind"]),
                      },
                      {
                        key: "capacity",
                        label: "Kapasite",
                        isNumeric: true,
                        render: (row) => numberOf(row, "capacity") ?? "–",
                      },
                    ]}
                  />
                ),
              },
            ]),
        {
          id: "services",
          label: term("service.plural"),
          description: "Fiyatlar KDV dahildir.",
          content: <ServiceSettings />,
        },
        {
          id: "revenue",
          label: "Ücretler ve gecikme",
          description:
            "Ücret kalemleri gelirin raporda nasıl gruplanacağını, gecikme kuralı geç ödemede ne işleyeceğini belirler.",
          content: (
            <Pair
              first={
                <Listed
                  record="revenue_item"
                  termKey="revenueItem"
                  columns={[
                    nameColumn,
                    percent("vat_pct2", "KDV"),
                    text("late_rule_name", term("lateRule")),
                    used,
                  ]}
                />
              }
              second={
                <Listed
                  record="late_rule"
                  termKey="lateRule"
                  columns={[
                    nameColumn,
                    percent("rate_pct2", "Aylık oran"),
                    {
                      key: "grace",
                      label: "Beklenen gün",
                      isNumeric: true,
                      render: (row) => numberOf(row, "grace_days") ?? 0,
                    },
                    used,
                  ]}
                />
              }
            />
          ),
        },
        {
          id: "discounts",
          label: term("discount.plural"),
          description:
            "Birleşen indirimler sırayla, kalan tutardan düşülür; tek başına uygulananla karşılaştırılıp yüksek olan verilir.",
          content: (
            <Listed
              record="discount"
              termKey="discount"
              columns={[
                nameColumn,
                percent("rate_pct2", "Oran"),
                {
                  key: "when",
                  label: "Ne zaman",
                  render: (row) => optionOf("discount", "when", row["when"]),
                },
                {
                  key: "joins",
                  label: "Birleşir",
                  render: (row) => (row["joins"] === true ? "Evet" : "Hayır"),
                },
                used,
              ]}
            />
          ),
        },
        ...(has("program")
          ? [
              {
                id: "periods" as const,
                label: `${term("period.plural")} ve ${term("level.plural").toLocaleLowerCase("tr-TR")}`,
                content: (
                  <Pair
                    first={
                      <Listed
                        record="period"
                        termKey="period"
                        columns={[
                          nameColumn,
                          {
                            key: "starts_on",
                            label: "Başlangıç",
                            render: (row) =>
                              formatDay(String(row["starts_on"])),
                          },
                          {
                            key: "ends_on",
                            label: "Bitiş",
                            render: (row) => formatDay(String(row["ends_on"])),
                          },
                          {
                            key: "state",
                            label: "Durum",
                            render: (row) =>
                              optionOf("period", "state", row["state"]),
                          },
                        ]}
                      />
                    }
                    second={
                      <Listed
                        record="level"
                        termKey="level"
                        columns={[
                          text("track", term("track")),
                          {
                            key: "order",
                            label: "Sıra",
                            isNumeric: true,
                            render: (row) => numberOf(row, "order_no") ?? 0,
                          },
                          nameColumn,
                        ]}
                      />
                    }
                  />
                ),
              },
            ]
          : []),
        {
          id: "skills",
          label: term("skill.plural"),
          content: (
            <Listed
              record="skill"
              termKey="skill"
              columns={[nameColumn, used]}
            />
          ),
        },
        {
          id: "documents",
          label: term("documentKind.plural"),
          description:
            "Kişinin kartına eklenen belgelerin türleri ve bitmeden ne zaman uyarılacağı.",
          content: (
            <Listed
              record="document_kind"
              termKey="documentKind"
              columns={[
                text("label", "Ad", { isAlwaysVisible: true }),
                {
                  key: "required",
                  label: "Herkeste olmalı",
                  render: (row) =>
                    row["required"] === true ? "Evet" : "Hayır",
                },
                {
                  key: "warn",
                  label: "Uyarı",
                  isNumeric: true,
                  render: (row) =>
                    `${String(numberOf(row, "warn_days") ?? 0)} gün önce`,
                },
                used,
              ]}
            />
          ),
        },
        { id: "messages", label: "Mesaj metinleri", ...messages },
        {
          id: "import",
          label: hasImport ? "İçe ve dışa aktarma" : "Dışa aktarma",
          content: (
            <>
              {hasImport && (
                <ImportSettings
                  onStart={() => navigation.navigate({ view: "import" })}
                />
              )}
              <ExportSettings />
            </>
          ),
        },
        {
          id: "sample",
          label: "Örnek veri",
          content: <SampleSettings texts={SAMPLE_TEXTS} />,
        },
        {
          id: "backup",
          label: "Yedekleme",
          content: <BackupSettings bridge={bridge} />,
        },
        {
          id: LICENSE_SECTION,
          label: "Lisans",
          content: <LicenseSettingsSection />,
        },
      ]}
      current={section}
      onSelect={(next) =>
        navigation.replace({ view: "settings", section: next })
      }
    />
  );
};

export { SettingsScreen };

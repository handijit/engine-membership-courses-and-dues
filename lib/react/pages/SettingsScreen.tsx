import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LicenseSettingsSection,
  SampleSettings,
  useCompanySettings,
  useDocumentChoiceSettings,
  useMessageTextSettings,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
} from "@handijitcom/app-kit/react";
import type { SettingsSectionId } from "@handijitcom/app-kit/react";
import {
  isImported,
  MESSAGE_TEXTS,
  RECEIPT_ROLL,
} from "@handijitcom/engine-membership-courses-and-dues";
import { SegmentedControl } from "@handijitcom/ui";
import type { FC } from "react";
import { useMemo } from "react";

import { useEngine, useScreenNavigation } from "../kit";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSectionId;
};

/** The sample carries real-looking names: nothing marks them in the lists. */
const SAMPLE_TEXTS = {
  some: (rows: number): string => `${String(rows)} örnek kayıt var.`,
};

/** Cihazlar: the paper of the receipts and the day end's report, a page or a receipt printer's roll. */
const useDeviceSettings = () => {
  const { form, isDirty, isSaving, save, setForm } = useSettingsForm<boolean>({
    keys: [RECEIPT_ROLL],
    read: (values) => values[RECEIPT_ROLL] === true,
    write: (isRoll) => ({ [RECEIPT_ROLL]: isRoll }),
  });
  return {
    isDirty,
    isSaving,
    onSave: save,
    content: (
      <SettingsGroup title="Makbuz ve gün sonu">
        <SettingsRow
          label="Kâğıt"
          hint="Fiş yazıcınız varsa 80 mm’yi seçin; makbuz ve gün sonu tutanağı fişe basılır."
        >
          <SegmentedControl<"page" | "roll">
            label="Makbuz ve gün sonu kâğıdı"
            options={[
              { value: "page", label: "A5 ve A4 sayfa" },
              { value: "roll", label: "80 mm fiş" },
            ]}
            value={form === true ? "roll" : "page"}
            onChange={(paper) => setForm(paper === "roll")}
          />
        </SettingsRow>
      </SettingsGroup>
    ),
  };
};

const LESSON_TEXTS: readonly string[] = ["trial", "sessionCancelled"];

/** Ayarlar (TASARIM section 3): app-kit's closed list; records, lists and rules are in the menu. */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const navigation = useScreenNavigation();
  const { profile, records } = useEngine();
  const company = useCompanySettings();
  const documents = useDocumentChoiceSettings();
  // What is written about a lesson, where the program has a page of lessons.
  const texts = useMemo(
    () =>
      MESSAGE_TEXTS.filter(
        ({ kind, module }) =>
          profile.isModuleOn(module) &&
          (!LESSON_TEXTS.includes(kind) || profile.menu.includes("attendance"))
      ),
    [profile]
  );
  const messages = useMessageTextSettings({
    texts,
    commonMarks: { recipient: profile.personMark },
  });
  const devices = useDeviceSettings();
  const hasImport = records.some(isImported);
  return (
    <SettingsPage
      sections={[
        { id: "company", ...company },
        { id: "documents", ...documents },
        { id: "devices", ...devices },
        { id: "messages", ...messages },
        {
          id: "transfer",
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
          content: <SampleSettings texts={SAMPLE_TEXTS} />,
        },
        {
          id: "backup",
          content: <BackupSettings bridge={bridge} />,
        },
        {
          id: "license",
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

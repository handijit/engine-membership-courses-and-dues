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
} from "@handijitcom/app-kit/program-react";
import { SettingsPage } from "@handijitcom/app-kit/react";
import type { SettingsSectionId } from "@handijitcom/app-kit/react";
import {
  isImported,
  MESSAGE_TEXTS,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { FC } from "react";

import { useEngine, useScreenNavigation } from "../kit";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSectionId;
};

/** The sample carries real-looking names: nothing marks them in the lists. */
const SAMPLE_TEXTS = {
  some: (rows: number): string => `${String(rows)} örnek kayıt var.`,
};

/** Ayarlar (TASARIM section 3): app-kit's closed list; records, lists and rules are in the menu. */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const navigation = useScreenNavigation();
  const { profile, records } = useEngine();
  const company = useCompanySettings();
  const documents = useDocumentChoiceSettings();
  const messages = useMessageTextSettings({
    texts: MESSAGE_TEXTS,
    commonMarks: { recipient: profile.personMark },
  });
  const hasImport = records.some(isImported);
  return (
    <SettingsPage
      sections={[
        { id: "company", ...company },
        { id: "documents", ...documents },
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

import { useSettingsForm } from "@handijitcom/app-kit/program-react";
import { RulesPanel } from "@handijitcom/app-kit/react";
import {
  Alert,
  Button,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  Skeleton,
} from "@handijitcom/ui";
import type { ReactElement } from "react";

/** A limit the program watches for the business: a whole number kept under a setting. */
type NumberRule = {
  readonly key: string;
  /** Asks for the number with its unit: "Kaç gün sonra hatırlatılsın". */
  readonly label: string;
  readonly hint?: string;
  readonly min: number;
  readonly max: number;
};
type Values = Readonly<Record<string, string>>;

/** The "Kurallar" tab of a list: the limits it is watched by, saved together. */
const NumberRules = ({
  label,
  rules,
  testId,
}: {
  readonly label: string;
  readonly rules: readonly NumberRule[];
  readonly testId: string;
}): ReactElement => {
  const { form, setForm, errors, loadError, reload, ...section } =
    useSettingsForm<Values>({
      keys: rules.map(({ key }) => key),
      read: (values) =>
        Object.fromEntries(rules.map(({ key }) => [key, String(values[key])])),
      write: (typed) =>
        Object.fromEntries(rules.map(({ key }) => [key, Number(typed[key])])),
      check: (typed) =>
        Object.fromEntries(
          rules.flatMap(({ key, min, max }) => {
            const value = typed[key] ?? "";
            return value !== "" && Number(value) >= min && Number(value) <= max
              ? []
              : [[key, `${String(min)} ile ${String(max)} arasında yazın.`]];
          })
        ),
    });
  return (
    <RulesPanel
      testId={testId}
      sections={[
        {
          id: "limits",
          label,
          isDirty: section.isDirty,
          isSaving: section.isSaving,
          onSave: section.save,
          content:
            loadError !== null ? (
              <Alert
                tone="danger"
                action={
                  <Button type="button" onClick={reload}>
                    Yeniden dene
                  </Button>
                }
              >
                {loadError}
              </Alert>
            ) : form === null ? (
              <Skeleton />
            ) : (
              <FormGrid>
                {rules.map(({ key, label: asked, hint }) => (
                  <FormGridItem key={key} span={6}>
                    <Field
                      label={asked}
                      error={errors[key]}
                      {...(hint === undefined ? {} : { hint })}
                    >
                      {(props) => (
                        <Input
                          {...props}
                          inputMode="numeric"
                          value={form[key] ?? ""}
                          onChange={(event) =>
                            setForm({
                              ...form,
                              [key]: event.target.value
                                .replace(/\D/g, "")
                                .slice(0, 5),
                            })
                          }
                        />
                      )}
                    </Field>
                  </FormGridItem>
                ))}
              </FormGrid>
            ),
        },
      ]}
    />
  );
};

export { NumberRules };

import { useSettingsForm } from "@handijitcom/app-kit/program-react";
import { RulesPanel } from "@handijitcom/app-kit/react";
import {
  Alert,
  Button,
  Checkbox,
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
/** A rule that holds or does not. */
type SwitchRule = Pick<NumberRule, "key" | "label" | "hint">;
type Values = Readonly<Record<string, string | boolean>>;

/** The "Kurallar" tab of a list: the limits it is watched by, saved together. */
const NumberRules = ({
  label,
  rules,
  switches = [],
  testId,
}: {
  readonly label: string;
  readonly rules: readonly NumberRule[];
  readonly switches?: readonly SwitchRule[];
  readonly testId: string;
}): ReactElement => {
  const { form, setForm, errors, loadError, reload, ...section } =
    useSettingsForm<Values>({
      keys: [...rules, ...switches].map(({ key }) => key),
      read: (values) =>
        Object.fromEntries([
          ...rules.map(({ key }) => [key, String(values[key])]),
          ...switches.map(({ key }) => [key, values[key] === true]),
        ]),
      write: (typed) =>
        Object.fromEntries([
          ...rules.map(({ key }) => [key, Number(typed[key])]),
          ...switches.map(({ key }) => [key, typed[key]]),
        ]),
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
                          value={String(form[key] ?? "")}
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
                {switches.map(({ key, label: asked, hint }) => (
                  <FormGridItem key={key} span={12}>
                    <Checkbox
                      label={asked}
                      checked={form[key] === true}
                      onChange={(event) =>
                        setForm({ ...form, [key]: event.target.checked })
                      }
                      {...(hint === undefined ? {} : { hint })}
                    />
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

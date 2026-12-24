import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { DuplicateNotice, Wizard } from "@handijitcom/app-kit/react";
import {
  Alert,
  Checkbox,
  Combobox,
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  formatPhone,
  Input,
  SegmentedControl,
  toast,
  TotalsList,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";
import { misfitText } from "../dialogs/member";

import {
  DayField,
  RecordChoice,
  textOf,
  today,
  useEngine,
  useScreenNavigation,
} from "../kit";
import type { Named, Page, Row } from "../kit";
import { LIST_LIMIT } from "../kit";

/** A person as the wizard writes them: one who has a card, or a new one. */
type Person = {
  readonly isNew: boolean;
  readonly picked: Named | null;
  readonly name: string;
  readonly phone: string;
  readonly birthDate: string;
  readonly nationalId: string;
};
type Twin = {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
};
type Suggestion = {
  readonly id: string;
  readonly name: string;
  readonly service: string | null;
  readonly serviceName: string | null;
  readonly members: number;
  readonly capacity: number | null;
  readonly misfits: readonly string[];
};
type Preview = {
  readonly list: number;
  readonly net: number;
  readonly discounts: readonly {
    readonly id: string;
    readonly name: string;
    readonly amount: number;
  }[];
  readonly plan: readonly { readonly dueOn: string; readonly amount: number }[];
};

const NOBODY: Person = {
  isNew: true,
  picked: null,
  name: "",
  phone: "",
  birthDate: "",
  nationalId: "",
};
const orNull = (text: string): string | null =>
  text.trim() === "" ? null : text.trim();
const isGiven = (person: Person): boolean =>
  person.isNew ? person.name.trim() !== "" : person.picked !== null;
const nameOf = (person: Person): string =>
  person.isNew ? person.name.trim() : (person.picked?.name ?? "");
const givenOf = (person: Person): object =>
  person.isNew
    ? {
        name: person.name.trim(),
        phone: orNull(person.phone),
        birthDate: orNull(person.birthDate),
        nationalId: orNull(person.nationalId),
      }
    : { id: person.picked?.id };

/** One person of the wizard: who is known is picked, who is not is typed and looked for. */
const PersonFields = ({
  label,
  value,
  onChange,
  isChild,
}: {
  readonly label: string;
  readonly value: Person;
  readonly onChange: (person: Person) => void;
  /** Whose birth day and T.C. no are asked too: who is enrolled, not who pays. */
  readonly isChild: boolean;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useScreenNavigation();
  const { name, phone } = value;
  const isSought =
    value.isNew && (name.trim().length >= 3 || phone.length >= 10);
  const twins = useLoad(
    () =>
      isSought
        ? call<readonly Twin[]>("party.duplicates.find", {
            name: name.trim(),
            ...(phone.trim() === "" ? {} : { phone }),
          })
        : Promise.resolve([]),
    [isSought, name, phone]
  );
  const found = twins.data ?? [];
  const put = (part: Partial<Person>): void => onChange({ ...value, ...part });
  return (
    <FormGrid>
      <FormGridItem span={12}>
        <SegmentedControl<"new" | "known">
          label={label}
          options={[
            { value: "new", label: `Yeni ${label.toLocaleLowerCase("tr-TR")}` },
            { value: "known", label: "Kayıtlı" },
          ]}
          value={value.isNew ? "new" : "known"}
          onChange={(kind) => put({ isNew: kind === "new" })}
        />
      </FormGridItem>
      {value.isNew ? (
        <>
          <FormGridItem span={6}>
            <Field label="Ad soyad" isRequired={isChild}>
              {(props) => (
                <Input
                  {...props}
                  maxLength={200}
                  autoComplete="off"
                  value={name}
                  onChange={(event) => put({ name: event.target.value })}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label="Telefon">
              {(props) => (
                <Input
                  {...props}
                  type="tel"
                  maxLength={40}
                  autoComplete="off"
                  value={phone}
                  onChange={(event) => put({ phone: event.target.value })}
                />
              )}
            </Field>
          </FormGridItem>
          {isChild && (
            <>
              <FormGridItem span={6}>
                <Field label="Doğum tarihi">
                  {(props) => (
                    <DateField
                      {...props}
                      max={today()}
                      value={value.birthDate}
                      onChange={(event) =>
                        put({ birthDate: event.target.value })
                      }
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={6}>
                <Field label="T.C. kimlik no">
                  {(props) => (
                    <Input
                      {...props}
                      inputMode="numeric"
                      maxLength={11}
                      autoComplete="off"
                      value={value.nationalId}
                      onChange={(event) =>
                        put({
                          nationalId: event.target.value.replace(/\D/g, ""),
                        })
                      }
                    />
                  )}
                </Field>
              </FormGridItem>
            </>
          )}
          {found.length > 0 && (
            <FormGridItem span={12}>
              <DuplicateNotice
                title="Kayıtlı olabilir; seçerseniz yenisi açılmaz"
                candidates={found.map((row) => ({
                  id: row.id,
                  label: row.name,
                  ...(row.phone === null
                    ? {}
                    : { detail: formatPhone(row.phone) }),
                }))}
                onOpen={(id) => navigation.navigate({ view: "person", id })}
                onUse={(id) => {
                  const row = found.find((each) => each.id === id);
                  if (row !== undefined)
                    put({
                      isNew: false,
                      picked: { id: row.id, name: row.name },
                    });
                }}
              />
            </FormGridItem>
          )}
        </>
      ) : (
        <FormGridItem span={12}>
          <RecordChoice
            channel="party.contact"
            label={label}
            value={value.picked}
            onChange={(picked) => put({ picked })}
            isRequired={isChild}
          />
        </FormGridItem>
      )}
    </FormGrid>
  );
};

/** What the plan comes to: the price, what is taken off and the days it is paid on. */
const PlanTable = ({ price }: { readonly price: Preview }): ReactElement => (
  <div className="hd-membership-stack">
    <TotalsList
      items={[
        { term: "Liste fiyatı", description: formatMoney(price.list) },
        ...price.discounts.map(({ name, amount }) => ({
          term: name,
          description: `-${formatMoney(amount)}`,
        })),
        { term: "Ücret", description: formatMoney(price.net), isTotal: true },
      ]}
    />
    {price.plan.length > 0 && (
      <DataTable<Preview["plan"][number]>
        label="Ödeme planı"
        rows={[...price.plan]}
        getRowKey={({ dueOn }) => dueOn}
        columns={[
          {
            key: "no",
            readOnly: "computed",
            label: "Taksit",
            isNumeric: true,
            render: (_, index) => index + 1,
          },
          {
            key: "due",
            readOnly: "computed",
            label: "Son ödeme",
            isAlwaysVisible: true,
            render: ({ dueOn }) => formatDay(dueOn),
          },
          {
            key: "amount",
            readOnly: "computed",
            label: "Tutar",
            isMoney: true,
            render: ({ amount }) => formatMoney(amount),
          },
        ]}
      />
    )}
  </div>
);

/** A new enrolment: who, what and which group, the discounts and the plan, the contract. */
const EnrollPage = ({
  lead,
  contact,
  group: givenGroup,
}: {
  /** The one who asked and now comes. */
  readonly lead?: string;
  readonly contact?: string;
  readonly group?: string;
}): ReactElement => {
  const { call, has, lower, print, profile, term } = useEngine();
  const navigation = useScreenNavigation();
  const hasGroups = has("program");
  const hasGuardian = (profile.roles as readonly string[]).includes("guardian");
  const [person, setPerson] = useState<Person>(NOBODY);
  const [guardian, setGuardian] = useState<Person>(NOBODY);
  const [group, setGroup] = useState<string | null>(givenGroup ?? null);
  const [service, setService] = useState<Named | null>(null);
  // What the page came filled with: leaving it as it was drops nothing of the user's.
  const [filled, setFilled] = useState<{
    readonly contact: string | null;
    readonly service: string | null;
  }>({ contact: null, service: null });
  const [startsOn, setStartsOn] = useState(today);
  const [endsOn, setEndsOn] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [installments, setInstallments] = useState("1");
  const [firstDueOn, setFirstDueOn] = useState(today);
  const [hasContract, setContract] = useState(true);
  const [hasCard, setCard] = useState(false);
  const [isSure, setSure] = useState(false);
  const opened = useLoad(async () => {
    const [discounts, known, services] = await Promise.all([
      call<Page>("catalog.discount:list", { limit: LIST_LIMIT }),
      lead !== undefined
        ? call<{ contact: string; name: string; service: string | null }>(
            "leads.convert",
            { lead }
          )
        : contact !== undefined
          ? call<Row>("party.contact:get", contact).then((row) => ({
              contact: row.id,
              name: textOf(row, "name") ?? "",
              service: null,
            }))
          : null,
      call<Page>("catalog.service:list", {
        filters: { active: true },
        limit: 2,
      }),
    ]);
    if (known !== null)
      setPerson({
        ...NOBODY,
        isNew: false,
        picked: { id: known.contact, name: known.name },
      });
    const wanted =
      known?.service == null
        ? services.total === 1
          ? services.rows[0]
          : undefined
        : await call<Row>("catalog.service:get", known.service);
    if (wanted !== undefined)
      setService({ id: wanted.id, name: textOf(wanted, "name") ?? "" });
    setFilled({
      contact: known?.contact ?? null,
      service: wanted?.id ?? null,
    });
    return discounts.rows.filter(
      (row) => row["active"] !== false && row["when"] === "manual"
    );
  }, []);
  const contactId = person.isNew ? null : (person.picked?.id ?? null);
  const groups = useLoad(
    () =>
      hasGroups
        ? call<readonly Suggestion[]>("program.group.suggest", {
            contact: contactId,
            birthDate: person.isNew ? orNull(person.birthDate) : null,
          })
        : Promise.resolve([]),
    [contactId, person.isNew, person.birthDate]
  );
  const chosen = (groups.data ?? []).find(({ id }) => id === group);
  const taken: Named | null =
    service ??
    (chosen?.service == null
      ? null
      : { id: chosen.service, name: chosen.serviceName ?? "" });
  const count = Math.max(1, Number(installments) || 1);
  const ask = {
    service: taken?.id,
    contact: contactId,
    guardian:
      guardian.isNew || guardian.picked === null ? null : guardian.picked.id,
    discounts: [...picked],
    installments: count,
    firstDueOn,
  };
  const price = useLoad(
    () =>
      taken === null
        ? Promise.resolve(null)
        : call<Preview>("catalog.price.preview", ask),
    [JSON.stringify(ask)]
  );
  const seen = price.data;
  // MEB lets more than half off only for the child of who works there (md. 54).
  const isTight = seen !== null && (seen.list - seen.net) * 2 > seen.list;
  const isUnfit = (chosen?.misfits.length ?? 0) > 0;
  const lookups = {
    placeholder: "Seçin",
    searchPlaceholder: "Ad",
    emptyMessage: `Açık ${lower("group")} yok.`,
    clearLabel: "Seçimi kaldır",
  };
  const finish = async (): Promise<void> => {
    const done = await call<{ enrollment: string; contact: string }>(
      "enrollment.wizard.submit",
      {
        person: givenOf(person),
        guardian: isGiven(guardian) ? givenOf(guardian) : null,
        service: taken?.id,
        group,
        startsOn,
        endsOn: orNull(endsOn),
        discounts: [...picked],
        installments: count,
        firstDueOn,
        hasContract,
        isSure,
      }
    );
    navigation.replace({ view: "enrollment", id: done.enrollment });
    toast.success(`${nameOf(person)} kaydedildi.`, {
      ...(hasContract
        ? {
            action: {
              label: "Sözleşmeyi yazdır",
              onClick: () =>
                void print({ output: "contract", record: done.enrollment }),
            },
          }
        : {}),
    });
    if (hasCard)
      await print({ output: "card", record: done.contact, layout: "A4" });
  };
  return (
    <Wizard
      title={`Yeni ${lower("enrollment")}`}
      finishLabel="Kaydet"
      testId="enroll"
      isDirty={
        (isGiven(person) && (person.isNew || contactId !== filled.contact)) ||
        (service?.id ?? null) !== filled.service ||
        group !== (givenGroup ?? null)
      }
      isLoading={opened.isLoading && opened.data === null}
      error={opened.error}
      onRetry={opened.reload}
      onCancel={() => navigation.navigate({ view: "enrollments" })}
      onFinish={finish}
      steps={[
        {
          id: "person",
          label: hasGuardian
            ? `${term("person")} ve ${lower("guardian")}`
            : term("person"),
          render: () => (
            <div className="hd-membership-stack">
              <PersonFields
                label={term("person")}
                value={person}
                onChange={setPerson}
                isChild
              />
              {hasGuardian && (
                <PersonFields
                  label={term("guardian")}
                  value={guardian}
                  onChange={setGuardian}
                  isChild={false}
                />
              )}
            </div>
          ),
          validate: () =>
            isGiven(person)
              ? null
              : person.isNew
                ? "Adını yazın."
                : `${term("person")} seçin.`,
        },
        {
          id: "service",
          label: hasGroups
            ? `${term("group")} ve ${lower("service")}`
            : term("service"),
          render: () => (
            <FormGrid>
              {hasGroups && (
                <FormGridItem span={6}>
                  <Field
                    label={term("group")}
                    hint={`Seçilen ${lower("group.gen")} hizmeti kendiliğinden gelir.`}
                  >
                    {({ id, ...aria }) => (
                      <Combobox<string>
                        {...aria}
                        id={id}
                        label={term("group")}
                        options={(groups.data ?? []).map((each) => ({
                          value: each.id,
                          label: [
                            each.name,
                            each.capacity === null
                              ? `${String(each.members)} kişi`
                              : `${String(each.members)} / ${String(each.capacity)}`,
                            ...each.misfits.map((one) =>
                              misfitText(one, lower)
                            ),
                          ].join(" · "),
                        }))}
                        value={group}
                        onChange={(next) => {
                          setGroup(next);
                          setSure(false);
                          const now = groups.data?.find(
                            (each) => each.id === next
                          );
                          if (now?.service != null)
                            setService({
                              id: now.service,
                              name: now.serviceName ?? "",
                            });
                        }}
                        isLoading={groups.isLoading}
                        labels={lookups}
                      />
                    )}
                  </Field>
                </FormGridItem>
              )}
              <FormGridItem span={6}>
                <RecordChoice
                  channel="catalog.service"
                  label={term("service")}
                  value={taken}
                  onChange={setService}
                  filters={{ active: true }}
                  placeholder="Ad"
                  isRequired
                />
              </FormGridItem>
              <FormGridItem span={6}>
                <DayField
                  label="Başlangıç"
                  value={startsOn}
                  onChange={setStartsOn}
                />
              </FormGridItem>
              <FormGridItem span={6}>
                <Field
                  label="Bitiş"
                  hint="Boşsa hizmetin süresi ya da dönemin sonudur."
                >
                  {(props) => (
                    <DateField
                      {...props}
                      min={startsOn}
                      value={endsOn}
                      onChange={(event) => setEndsOn(event.target.value)}
                    />
                  )}
                </Field>
              </FormGridItem>
              {isUnfit && (
                <FormGridItem span={12}>
                  <Checkbox
                    label={`Uymasa da ekle: ${(chosen?.misfits ?? []).map((one) => misfitText(one, lower)).join(", ")}`}
                    checked={isSure}
                    onChange={(event) => setSure(event.target.checked)}
                  />
                </FormGridItem>
              )}
            </FormGrid>
          ),
          validate: () =>
            taken === null
              ? `${term("service")} seçin.`
              : isUnfit && !isSure
                ? "Grup uymuyor. Başka bir grup seçin ya da Uymasa da ekle'yi işaretleyin."
                : null,
        },
        {
          id: "plan",
          label: "İndirim ve ödeme planı",
          render: () => (
            <FormGrid>
              {(opened.data ?? []).map((row) => (
                <FormGridItem key={row.id} span={6}>
                  <Checkbox
                    label={textOf(row, "name") ?? ""}
                    checked={picked.has(row.id)}
                    onChange={(event) => {
                      const next = new Set(picked);
                      if (event.target.checked) next.add(row.id);
                      else next.delete(row.id);
                      setPicked(next);
                    }}
                  />
                </FormGridItem>
              ))}
              <FormGridItem span={6}>
                <Field label="Taksit sayısı">
                  {(props) => (
                    <Input
                      {...props}
                      inputMode="numeric"
                      value={installments}
                      onChange={(event) =>
                        setInstallments(
                          event.target.value.replace(/\D/g, "").slice(0, 2)
                        )
                      }
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={6}>
                <DayField
                  label="İlk ödeme günü"
                  value={firstDueOn}
                  onChange={setFirstDueOn}
                />
              </FormGridItem>
              <FormGridItem span={12}>
                {price.error !== null ? (
                  <Alert tone="warning">{price.error}</Alert>
                ) : (
                  seen !== null && <PlanTable price={seen} />
                )}
              </FormGridItem>
              {isTight && (
                <FormGridItem span={12}>
                  <Checkbox
                    label="Kurum personelinin çocuğu: indirim ücretin yarısını aşabilir (MEB, md. 54)"
                    checked={isSure}
                    onChange={(event) => setSure(event.target.checked)}
                  />
                </FormGridItem>
              )}
            </FormGrid>
          ),
          validate: () => price.error,
        },
        {
          id: "contract",
          label: "Sözleşme ve özet",
          render: () => (
            <div className="hd-membership-stack">
              <Checkbox
                label="Kayıt sözleşmesi hazırla"
                checked={hasContract}
                onChange={(event) => setContract(event.target.checked)}
              />
              <Checkbox
                label="Kaydedince kartını bas"
                checked={hasCard}
                onChange={(event) => setCard(event.target.checked)}
              />
              <TotalsList
                items={[
                  { term: term("person"), description: nameOf(person) },
                  ...(isGiven(guardian)
                    ? [
                        {
                          term: term("guardian"),
                          description: nameOf(guardian),
                        },
                      ]
                    : []),
                  { term: term("service"), description: taken?.name ?? "" },
                  ...(chosen === undefined
                    ? []
                    : [{ term: term("group"), description: chosen.name }]),
                  { term: "Başlangıç", description: formatDay(startsOn) },
                  {
                    term: "Ödeme",
                    description:
                      count === 1 ? "Tek ödeme" : `${String(count)} taksit`,
                  },
                  {
                    term: "Ücret",
                    description: formatMoney(seen?.net ?? 0),
                    isTotal: true,
                  },
                ]}
              />
            </div>
          ),
        },
      ]}
    />
  );
};

export { EnrollPage };

import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { DuplicateNotice, NewRecordPage } from "@handijitcom/app-kit/react";
import {
  Checkbox,
  Combobox,
  DataTable,
  DateField,
  Field,
  formatMoney,
  formatPhone,
  FormGrid,
  FormGridItem,
  Input,
  SegmentedControl,
  TotalsList,
} from "@handijitcom/ui";
import { addMonths } from "@handijitcom/date";
import type { ReactElement } from "react";
import { useRef, useState } from "react";
import {
  isPhoneOrEmpty,
  PHONE_PROBLEM,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { FirstMonth } from "@handijitcom/engine-membership-courses-and-dues";
import { MoneyField } from "../dialogs/collect";
import { misfitText } from "../dialogs/member";

import {
  DayField,
  NumberField,
  RecordChoice,
  textOf,
  toast,
  today,
  useEngine,
  useReckoning,
  useScreenNavigation,
} from "../kit";
import type { Named, Page, Row } from "../kit";
import { LIST_LIMIT } from "../kit";
import { FirstMonthField } from "../first-month";
import type { FirstMonthPrices } from "../first-month";
import { ServiceChoice } from "../service";

/** A person as the enrolment writes them: one who has a card, or a new one. */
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
  /** More is taken off than MEB lets, but for the child of who works there (md. 54). */
  readonly isTight: boolean;
  /** How it is asked for: every month, once, by instalments. */
  readonly billing: string;
  /** The most instalments; 1: it takes none. */
  readonly most: number;
  /** What is written today of dues asked for every period, by the days left of it. */
  readonly first: {
    readonly label: string;
    readonly amount: number;
    readonly usedDays: number;
    readonly periodDays: number;
  } | null;
  /** What a month begun in its middle comes to by each choice; null: nothing to choose. */
  readonly firstMonth: FirstMonthPrices | null;
  /** Nothing says when it ends: the last day is asked for. */
  readonly needsEnd: boolean;
  readonly suggestedEnd: string | null;
};

/** What a price is asked for every time, and how the times after the first are said. */
const PERIODS: Readonly<Record<string, { price: string; then: string }>> = {
  monthly: { price: "Aylık ücret", then: "Sonra her ay" },
  quarterly: { price: "3 aylık ücret", then: "Sonra 3 ayda bir" },
  yearly: { price: "Yıllık ücret", then: "Sonra yılda bir" },
};
/** "4 / 31 gün"; nothing for a whole period. */
const daysText = ({ usedDays, periodDays }: NonNullable<Preview["first"]>) =>
  usedDays === periodDays
    ? ""
    : ` (${String(usedDays)} / ${String(periodDays)} gün)`;
/** What saving writes, said beside the button. */
const summaryOf = ({
  billing,
  first,
  firstMonth,
  net,
  plan,
}: Preview): string => {
  const period = PERIODS[billing];
  return period !== undefined && (first !== null || firstMonth !== null)
    ? `${
        first === null
          ? `${firstMonth?.label ?? ""} için borç yazılmaz`
          : `Şimdi yazılacak: ${first.label} ${formatMoney(first.amount)}${daysText(first)}`
      }. ${period.then} ${formatMoney(net)}.`
    : `Ücret ${formatMoney(net)}${plan.length < 2 ? "" : ` · ${String(plan.length)} ödeme`}`;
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

/** Why the phone typed for a new card would not be kept. */
const phoneProblemOf = ({ isNew, phone }: Person): string | undefined =>
  isNew && !isPhoneOrEmpty(phone) ? PHONE_PROBLEM : undefined;

/** One person of the enrolment: who is known is picked, who is not is typed and looked for. */
const PersonFields = ({
  label,
  value,
  onChange,
  isChild,
  error,
  phoneError,
}: {
  readonly label: string;
  readonly value: Person;
  readonly onChange: (person: Person) => void;
  /** Whose birth day is asked too: who is enrolled, not who pays. */
  readonly isChild: boolean;
  readonly error?: string | undefined;
  readonly phoneError?: string | undefined;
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
            <Field label="Ad soyad" isRequired={isChild} error={error}>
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
            <Field label="Telefon" error={phoneError}>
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
            <FormGridItem span={6}>
              <Field label="Doğum tarihi">
                {(props) => (
                  <DateField
                    {...props}
                    max={today()}
                    value={value.birthDate}
                    onChange={(event) => put({ birthDate: event.target.value })}
                  />
                )}
              </Field>
            </FormGridItem>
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
            error={error}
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
        {
          term: PERIODS[price.billing]?.price ?? "Ücret",
          description: formatMoney(price.net),
          isTotal: true,
        },
        ...(price.first === null
          ? []
          : [
              {
                term: `Şimdi yazılacak: ${price.first.label}${daysText(price.first)}`,
                description: formatMoney(price.first.amount),
              },
            ]),
      ]}
    />
    {price.plan.length > 0 && (
      <DataTable<Preview["plan"][number]>
        label="Ödeme planı"
        rows={[...price.plan]}
        getRowKey={(row) => String(price.plan.indexOf(row))}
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

/**
 * A new enrolment on one screen: who, which group or service and how it is paid, with what it comes
 * to beside. What comes filled or is seldom asked for waits in the closed "Diğer bilgiler".
 */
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
  // Null: untouched, what is offered stands.
  const [typedEnd, setTypedEnd] = useState<string | null>(null);
  const [agreed, setAgreed] = useState<number | null>(null);
  const [downPayment, setDownPayment] = useState<number | null>(null);
  const [isOldSure, setOldSure] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [installments, setInstallments] = useState("1");
  const [typedFirst, setTypedFirst] = useState<string | null>(null);
  const [firstMonth, setFirstMonth] = useState<FirstMonth>("days");
  const [hasContract, setContract] = useState(true);
  const [hasCard, setCard] = useState(false);
  // Each is said yes to by its own tick; another person or group is asked about anew.
  const [isFitSure, setFitSure] = useState(false);
  const [isStaffChild, setStaffChild] = useState(false);
  // What is missing is marked once saving was tried.
  const [isTried, setTried] = useState(false);
  // It is filled once: read again when its tab comes back, it leaves what was typed since.
  const isFilled = useRef(false);
  const opened = useLoad(async () => {
    const [discounts, known, services] = await Promise.all([
      call<Page>("catalog.discount:list", { limit: LIST_LIMIT }),
      lead !== undefined
        ? call<{
            contact: string;
            name: string;
            service: string | null;
            group?: string | null;
          }>("leads.convert", { lead })
        : contact !== undefined
          ? call<Row>("party.contact:get", contact).then((row) => ({
              contact: row.id,
              name: textOf(row, "name") ?? "",
              service: null,
              group: textOf(row, "group"),
            }))
          : null,
      call<Page>("catalog.service:list", {
        filters: { active: true },
        limit: 2,
      }),
    ]);
    const manual = discounts.rows.filter(
      (row) => row["active"] !== false && row["when"] === "manual"
    );
    if (isFilled.current) return manual;
    if (known !== null)
      setPerson({
        ...NOBODY,
        isNew: false,
        picked: { id: known.contact, name: known.name },
      });
    if (givenGroup === undefined && known?.group != null) setGroup(known.group);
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
    isFilled.current = true;
    return manual;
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
  // Left empty it is paid at once.
  const count = installments === "" ? 1 : Number(installments);
  const ask = {
    service: taken?.id,
    contact: contactId,
    guardian:
      guardian.isNew || guardian.picked === null ? null : guardian.picked.id,
    group,
    startsOn,
    endsOn: orNull(typedEnd ?? ""),
    discounts: [...picked],
    agreed,
    downPayment: downPayment ?? 0,
    firstMonth,
  };
  // The fields drawn are the service's: they are asked for apart from what is typed in them.
  const [kept, setKept] = useState<{
    readonly service: string;
    readonly shape: Preview;
  } | null>(null);
  const terms = useLoad(async () => {
    if (taken === null) return null;
    const shape = await call<Preview>("catalog.price.preview", {
      ...ask,
      downPayment: 0,
    });
    setKept({ service: taken.id, shape });
    return shape;
  }, [JSON.stringify({ ...ask, downPayment: 0 })]);
  // A day being typed anew takes no field away either: the service's last answer holds.
  const shape =
    terms.data ?? (kept?.service === taken?.id ? (kept?.shape ?? null) : null);
  const most = shape?.most ?? 1;
  const takesInstalments = most > 1;
  // What is paid today is paid: the first instalment then waits a month, unless a day was written.
  const firstDueOn =
    typedFirst ??
    (takesInstalments && (downPayment ?? 0) > 0
      ? addMonths(today(), 1)
      : today());
  const countProblem =
    takesInstalments && (count < 1 || count > most)
      ? `1 ile ${String(most)} arasında yazın.`
      : undefined;
  const price = useReckoning(
    () =>
      taken === null || shape === null || countProblem !== undefined
        ? Promise.resolve(null)
        : call<Preview>("catalog.price.preview", {
            ...ask,
            firstDueOn,
            ...(takesInstalments
              ? { installments: count }
              : { downPayment: 0 }),
          }),
    ["downPayment", "installments"],
    [JSON.stringify(ask), firstDueOn, most, count]
  );
  const seen = price.answer;
  const downProblem = price.fieldError("downPayment");
  const isTight = seen?.isTight === true;
  const needsEnd = shape?.needsEnd === true;
  const endsOn = typedEnd ?? shape?.suggestedEnd ?? "";
  // A day of years ago is a slip of the hand more often than not.
  const isOld = startsOn < addMonths(today(), -12);
  const missingPerson = isGiven(person)
    ? undefined
    : person.isNew
      ? "Adını yazın."
      : `${term("person")} seçin.`;
  const idProblem =
    person.isNew && ![0, 11].includes(person.nationalId.length)
      ? "T.C. kimlik no 11 hanedir."
      : undefined;
  const endProblem =
    endsOn !== "" && endsOn < startsOn
      ? "Bitiş başlangıçtan önce olamaz."
      : needsEnd && endsOn === ""
        ? "Son günü yazın: ayrılan olursa iade bu güne göre hesaplanır."
        : undefined;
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
        agreed,
        downPayment: takesInstalments ? (downPayment ?? 0) : 0,
        installments: takesInstalments ? count : 1,
        firstDueOn,
        firstMonth: shape?.firstMonth == null ? "days" : firstMonth,
        hasContract,
        isSure: (isUnfit && isFitSure) || (isTight && isStaffChild),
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
  const endField = (
    <FormGridItem span={6}>
      <Field
        label="Bitiş"
        isRequired={needsEnd}
        error={isTried ? endProblem : undefined}
        {...(needsEnd
          ? {}
          : {
              hint: `Boşsa hizmetin süresi ya da ${lower("period.gen")} sonudur.`,
            })}
      >
        {(props) => (
          <DateField
            {...props}
            min={startsOn}
            value={endsOn}
            onChange={(event) => setTypedEnd(event.target.value)}
          />
        )}
      </Field>
    </FormGridItem>
  );
  const firstDueField = (
    <FormGridItem span={6}>
      <DayField
        label={takesInstalments ? "İlk taksit günü" : "İlk ödeme günü"}
        value={firstDueOn}
        onChange={setTypedFirst}
      />
    </FormGridItem>
  );
  return (
    <NewRecordPage
      title={`Yeni ${lower("enrollment")}`}
      saveLabel="Kaydet"
      testId="enroll"
      isDirty={
        (isGiven(person) && (person.isNew || contactId !== filled.contact)) ||
        (service?.id ?? null) !== filled.service ||
        group !== (givenGroup ?? null)
      }
      isLoading={opened.isLoading && opened.data === null}
      error={opened.error}
      onRetry={opened.reload}
      // The price and the group's warnings are those of what is saved, never the last choice's.
      reads={[opened, groups, terms, price.read]}
      onCancel={() => navigation.navigate({ view: "enrollments" })}
      onSave={finish}
      validate={() => {
        setTried(true);
        return (
          missingPerson ??
          phoneProblemOf(person) ??
          phoneProblemOf(guardian) ??
          countProblem ??
          downProblem ??
          (taken === null
            ? `${term("service")} seçin.`
            : isUnfit && !isFitSure
              ? `${term("group")} uymuyor. Başkasını seçin ya da Yine de ekle kutusunu işaretleyin.`
              : isTight && !isStaffChild
                ? "İndirim ücretin yarısını aşıyor. İndirimi azaltın ya da kurum personelinin çocuğu olduğunu işaretleyin."
                : isOld && !isOldSure
                  ? "Başlangıç bir yıldan eski. Tarihi düzeltin ya da doğru olduğunu işaretleyin."
                  : (idProblem ?? endProblem ?? null))
        );
      }}
      hasMoreProblem={
        isTried &&
        (idProblem ?? (needsEnd ? undefined : endProblem)) !== undefined
      }
      summary={seen === null ? undefined : summaryOf(seen)}
      more={
        <FormGrid>
          {person.isNew && (
            <FormGridItem span={6}>
              <Field
                label="T.C. kimlik no"
                error={isTried ? idProblem : undefined}
              >
                {(props) => (
                  <Input
                    {...props}
                    inputMode="numeric"
                    maxLength={11}
                    autoComplete="off"
                    value={person.nationalId}
                    onChange={(event) =>
                      setPerson({
                        ...person,
                        nationalId: event.target.value.replace(/\D/g, ""),
                      })
                    }
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          {!needsEnd && endField}
          {!takesInstalments && firstDueField}

          {profile.hasCards && (
            <FormGridItem span={12}>
              <Checkbox
                label="Kaydedince kartını bas"
                checked={hasCard}
                onChange={(event) => setCard(event.target.checked)}
              />
            </FormGridItem>
          )}
        </FormGrid>
      }
    >
      <div className="hd-membership-stack">
        <PersonFields
          label={term("person")}
          value={person}
          onChange={(next) => {
            if (
              next.isNew !== person.isNew ||
              next.picked?.id !== person.picked?.id ||
              next.birthDate !== person.birthDate
            ) {
              setFitSure(false);
              setStaffChild(false);
            }
            setPerson(next);
          }}
          error={isTried ? missingPerson : undefined}
          phoneError={isTried ? phoneProblemOf(person) : undefined}
          isChild
        />
        {hasGuardian && (
          <PersonFields
            label={term("guardian")}
            value={guardian}
            onChange={setGuardian}
            phoneError={isTried ? phoneProblemOf(guardian) : undefined}
            isChild={false}
          />
        )}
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
                        ...each.misfits.map((one) => misfitText(one, lower)),
                      ].join(" · "),
                    }))}
                    value={group}
                    onChange={(next) => {
                      setGroup(next);
                      setFitSure(false);
                      const now = groups.data?.find((each) => each.id === next);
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
            <ServiceChoice
              value={taken}
              onChange={setService}
              error={
                isTried && taken === null
                  ? `${term("service")} seçin.`
                  : undefined
              }
            />
          </FormGridItem>
          {isUnfit && (
            <FormGridItem span={12}>
              <Checkbox
                label={`${term("group")} ${(chosen?.misfits ?? []).map((one) => misfitText(one, lower)).join(", ")}. Yine de ekle`}
                checked={isFitSure}
                onChange={(event) => setFitSure(event.target.checked)}
              />
            </FormGridItem>
          )}
          <FormGridItem span={6}>
            <DayField
              label="Başlangıç"
              value={startsOn}
              onChange={(day) => {
                setStartsOn(day);
                setOldSure(false);
              }}
            />
          </FormGridItem>
          {needsEnd && endField}
          {shape !== null && shape.firstMonth !== null && (
            <FormGridItem span={12}>
              <FirstMonthField
                prices={shape.firstMonth}
                value={firstMonth}
                onChange={setFirstMonth}
              />
            </FormGridItem>
          )}
          {isOld && (
            <FormGridItem span={12}>
              <Checkbox
                label={`Başlangıç ${formatDay(startsOn)} doğru, bir yıldan eski`}
                checked={isOldSure}
                onChange={(event) => setOldSure(event.target.checked)}
              />
            </FormGridItem>
          )}
          {taken !== null && (
            <FormGridItem span={6}>
              <MoneyField
                label="Anlaşılan ücret"
                value={agreed}
                onChange={setAgreed}
                hint="Boşsa liste fiyatından indirimler düşülür."
                isRequired={false}
              />
            </FormGridItem>
          )}
          {takesInstalments && (
            <>
              <FormGridItem span={6}>
                <MoneyField
                  label="Peşinat"
                  value={downPayment}
                  onChange={setDownPayment}
                  error={downProblem}
                  hint="Bugün alınacak kısım; kalanı taksitlere bölünür."
                  isRequired={false}
                />
              </FormGridItem>
              <FormGridItem span={6}>
                <NumberField
                  label="Taksit sayısı"
                  value={installments}
                  onChange={setInstallments}
                  error={countProblem}
                  isRequired={false}
                />
              </FormGridItem>
              {firstDueField}
            </>
          )}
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
          {isTight && (
            <FormGridItem span={12}>
              <Checkbox
                label="Kurum personelinin çocuğu: indirim ücretin yarısını aşabilir (MEB, md. 54)"
                checked={isStaffChild}
                onChange={(event) => setStaffChild(event.target.checked)}
              />
            </FormGridItem>
          )}

          <FormGridItem span={12}>
            <Checkbox
              label="Kayıt sözleşmesi hazırla"
              checked={hasContract}
              onChange={(event) => setContract(event.target.checked)}
            />
          </FormGridItem>
        </FormGrid>
        {seen !== null && <PlanTable price={seen} />}
      </div>
    </NewRecordPage>
  );
};

export { EnrollPage };

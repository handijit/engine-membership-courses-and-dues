import { formatDay } from "@handijitcom/app-kit";
import {
  MessageDialog,
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  AccountState,
  ContentCard,
  formatBalance,
  RecordPage,
  Reference,
  TableCard,
  useAccountStatus,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import {
  BOND_KINDS,
  CONTACT,
  ownRoles,
  DEFAULT_WARN_DAYS,
  hasFlatDues,
  MESSAGE_TEXTS,
} from "@handijitcom/engine-membership-courses-and-dues";
import {
  Alert,
  ConfirmDialog,
  DataTable,
  formatPhone,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useCardCells, useRecordColumns } from "../cells";
import { ReportCards } from "../cards";
import { PersonEquipment } from "../equipment";
import { PersonExams } from "../exams";
import { CertificateDialog } from "../dialogs/assessment";
import { UnitsDialog } from "../dialogs/enrollment";
import { useState } from "react";

import { AccountPanel, useAccountActions } from "../account";
import { BondDialog } from "../dialogs/bond";
import { CollectFor } from "../dialogs/collect";
import { SessionDialog } from "../dialogs/lesson";
import { MemberDialog } from "../dialogs/member";
import { MergeDialog } from "../dialogs/person";
import { TaskDialog } from "../dialogs/task";
import { useDocuments } from "../documents";
import { Facts } from "../facts";
import {
  attempt,
  capital,
  LIST_LIMIT,
  numberOf,
  textOf,
  toast,
  today,
  useEngine,
  useHistory,
  useOpen,
  useOption,
  useSaid,
  useScreenNavigation,
} from "../kit";
import type { AccountRow, Named, Page, Row, Stay } from "../kit";
import { lessonTime, STATE_TONES, stateText } from "../lesson";
import { ENROLLMENT_TONES } from "./EnrollmentsPage";
import {
  ONE_LINE,
  badge,
  count,
  day,
  long,
  money,
  name,
  text,
} from "../columns";
import { LogTable } from "../logs";
import { PassTable } from "../passes";
import { useSlots } from "../slots";

/** A bond of the person, seen from them (`party.bonds`). */
type Bond = {
  readonly id: string;
  readonly version: number;
  readonly kind: string;
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
  readonly isTheirs: boolean;
  readonly isPrimary: boolean;
};
type Recipient = { readonly name: string; readonly phone: string | null };
/** A lesson of the person's (`attendance.history`). */
type Attended = {
  readonly id: string;
  readonly session: string;
  readonly lesson: string;
  readonly startsAt: string;
  readonly status: string;
  readonly isMakeup: boolean;
  readonly note: string | null;
};
/** A day the person came to or missed (`handover.history`). */
type PastDay = {
  readonly id: string;
  readonly date: string;
  readonly state: "arrived" | "picked_up" | "absent";
  readonly arrivedAt: string | null;
  readonly pickedUpAt: string | null;
  readonly takenBy: string | null;
};
const DAY_STATES: Readonly<Record<PastDay["state"], string>> = {
  arrived: "Geldi",
  picked_up: "Teslim edildi",
  absent: "Gelmedi",
};
type Loaded = {
  readonly enrollments: readonly Row[];
  /** What of the documents everybody must have this person lacks. */
  readonly lacking: readonly string[];
  /** The last card made one with this one, which can still come back. */
  readonly merged: Named | null;
  readonly row: Row;
  readonly accounts: readonly AccountRow[];
  readonly bonds: readonly Bond[];
  readonly stays: readonly Stay[];
  readonly documents: readonly Row[];
  readonly recipient: Recipient;
};

const CARD_FIELDS = [
  "name",
  "phone",
  "email",
  "birth_date",
  "tax_number",
  "status",
] as const;
const INVOICE_FIELDS = [
  "address",
  "district",
  "city",
  "tax_office",
  "e_invoice",
] as const;
const NUMBER_FIELDS = ["person_no", "card_no", "qr_code"] as const;

type Dialog =
  | {
      readonly kind:
        | "card"
        | "other"
        | "numbers"
        | "invoice"
        | "bond"
        | "join"
        | "merge"
        | "unmerge"
        | "task"
        | "collect"
        | "message"
        | "certificate"
        | "dues"
        | "lesson"
        | "remove";
    }
  | { readonly kind: "move" | "leave"; readonly stay: Stay };

/** How the other is to the person: "Veli", or "Velisi olduğu" the other way round. */
const bondText = ({ kind, isTheirs, isPrimary }: Bond): string => {
  const label = BOND_KINDS.find(({ value }) => value === kind)?.label ?? "";
  if (kind === "sibling") return label;
  if (isTheirs) return isPrimary ? `${label} · önce aranır` : label;
  return kind === "guardian"
    ? "Velisi olduğu"
    : kind === "pickup"
      ? "Teslim alabildiği"
      : "Acil durumda arandığı";
};

/** Öğrenci, çocuk, üye, sakin: the card, the ones close to them, the groups, the account. */
const PersonPage = ({
  id,
  tab = "summary",
}: {
  readonly id: string;
  readonly tab?: string;
}): ReactElement => {
  const { call, has, lower, print, profile, recordOf, term } = useEngine();
  const navigation = useScreenNavigation();
  const optionOf = useOption();
  const slots = useSlots();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [round, setRound] = useState(0);
  const load = useLoad(async (): Promise<Loaded> => {
    const [
      row,
      accounts,
      bonds,
      stays,
      documents,
      recipient,
      enrollments,
      merged,
      lacking,
    ] = await Promise.all([
      call<Row>("party.contact:get", id),
      call<readonly AccountRow[]>("party.accounts", { contact: id }),
      call<readonly Bond[]>("party.bonds", { contact: id }),
      has("program")
        ? call<readonly Stay[]>("program.member.groups", { contact: id })
        : [],
      call<Page>("attachments.document:list", {
        filters: { contact: [id] },
        limit: LIST_LIMIT,
      }),
      call<Recipient>("messaging.recipient", { contact: id }),
      call<Page>("enrollment.enrollment:list", {
        filters: { contact: [id] },
        limit: LIST_LIMIT,
      }),
      call<Named | null>("party.duplicates.merged", { contact: id }),
      call<{ rows: readonly { missing: readonly string[] }[] }>(
        "attachments.missing",
        { contact: id }
      ),
    ]);
    return {
      row,
      accounts,
      bonds,
      stays,
      documents: documents.rows,
      recipient,
      enrollments: enrollments.rows,
      merged,
      lacking: lacking.rows[0]?.missing ?? [],
    };
  }, [id, round]);
  const data = load.data;
  const row = data?.row ?? null;
  const merged = data?.merged ?? null;
  const accounts = data?.accounts ?? [];
  // A child owes what is theirs; the family's whole is said under it.
  const theirs = accounts.map((each) => each.own ?? each);
  const shared = accounts.find(({ own: part }) => part !== null) ?? null;
  const balance = {
    balance: theirs.reduce((sum, each) => sum + each.balance, 0),
    overdueAmount: theirs.reduce((sum, each) => sum + each.overdue, 0),
    dueDate:
      theirs
        .flatMap(({ dueDate }) => (dueDate === null ? [] : [dueDate]))
        .sort()[0] ?? null,
    today: today(),
  };
  const status = useAccountStatus(balance);
  const named: Named = { id, name: row === null ? "" : String(row["name"]) };
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const ownAccount =
    accounts.find(({ kind, isTheirs }) => kind === "person" && isTheirs) ??
    null;
  // Whoever is paid for by a family owes on its account: a debt on another would stay open there.
  const charged =
    accounts.find(({ kind }) => kind === "family") ?? ownAccount ?? null;
  const own = useAccountActions(
    charged === null
      ? null
      : {
          id: charged.id,
          name: charged === ownAccount ? named.name : charged.name,
          isFlat: false,
          balance: charged.balance,
          ...(charged.own === null ? {} : { contact: id }),
        },
    changed
  );
  const others = accounts.filter((each) => each !== ownAccount);
  // The one account they pay on, with its payments: another page is not looked for.
  const onTab =
    ownAccount !== null && (ownAccount.hasMoved || others.length === 0)
      ? { id: ownAccount.id, isOwn: true }
      : others.length === 1 && others[0] === charged
        ? { id: charged.id, isOwn: false }
        : null;
  // The invoice of what stands on their own account beside a family's.
  const alone = useAccountActions(
    ownAccount === null
      ? null
      : {
          id: ownAccount.id,
          name: named.name,
          isFlat: false,
          balance: ownAccount.balance,
        },
    changed
  );
  const current = (data?.stays ?? []).filter(({ isNow }) => isNow);
  const isMain = ownRoles(profile.roles).some(
    (role) => row?.[`role_${role}`] === true
  );
  const cardFields = recordOf("contact")?.fields ?? {};
  const sector = Object.keys(cardFields).filter(
    (field) => !Object.hasOwn(CONTACT.fields, field)
  );
  const otherFields = [
    ...sector,
    ...("photo_consent" in cardFields ? ["photo_consent"] : []),
    "notes",
  ];
  const roles =
    profile.roles.length > 1 ? profile.roles.map((role) => `role_${role}`) : [];
  const ending = (data?.documents ?? []).filter((document) => {
    const left = numberOf(document, "days_left");
    return left !== null && left <= DEFAULT_WARN_DAYS;
  });
  const phone = row === null ? null : textOf(row, "phone");
  const join = {
    label: `${capital(lower("group"))} seç`,
    isWrite: true,
    onClick: () => setDialog({ kind: "join" }),
  };
  const isOfFlats = hasFlatDues(profile);
  const enroll = isOfFlats
    ? {
        label: "Aidat başlat",
        isWrite: true,
        onClick: () => setDialog({ kind: "dues" }),
      }
    : {
        label: `Yeni ${lower("enrollment")}`,
        isWrite: true,
        onClick: () => navigation.navigate({ view: "enroll", contact: id }),
      };
  // Dues start in a flat: one without any holds none to start them in.
  const canEnroll =
    !isOfFlats || (row !== null && textOf(row, "units") !== null);
  // Their own debt first; a child's is on the family's account, whoever pays it.
  const owing =
    [ownAccount, ...accounts].find(
      (account) => account !== null && (account.own ?? account).balance > 0
    ) ?? null;
  const isOwing = owing !== null;
  const payer = owing ?? charged;
  const collect = {
    label: "Tahsil et",
    isWrite: true,
    onClick: () => setDialog({ kind: "collect" }),
  };
  // Marked as gone, yet the enrolment that asks for dues runs on: the one place to say so.
  const running =
    row?.["status"] === "passive"
      ? (data?.enrollments ?? []).filter(
          ({ state }) => state !== "cancelled" && state !== "ended"
        )
      : [];
  const needsGroup = has("program") && isMain && current.length === 0;
  return (
    <>
      <RecordPage
        title={row === null ? term("person") : named.name}
        {...(row === null
          ? {}
          : {
              status,
              meta: [
                optionOf("contact", "role", row["role"]),
                phone === null ? null : formatPhone(phone),
                ...current.map(({ groupName }) => groupName),
                textOf(row, "units"),
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: term("person.plural"),
          onClick: () => navigation.navigate({ view: "people" }),
        }}
        {...(isOwing
          ? { nextStep: collect }
          : needsGroup
            ? { nextStep: join }
            : isMain && canEnroll
              ? { nextStep: enroll }
              : {})}
        actions={[
          ...(has("program") && (!needsGroup || isOwing)
            ? [
                {
                  id: "join",
                  label: join.label,
                  isWrite: true,
                  onSelect: join.onClick,
                },
              ]
            : []),
          ...(canEnroll && (isOwing || needsGroup || !isMain)
            ? [
                {
                  id: "enroll",
                  label: enroll.label,
                  isWrite: true,
                  onSelect: enroll.onClick,
                },
              ]
            : []),
          ...(isOwing || ownAccount === null
            ? []
            : [
                {
                  id: "collect",
                  label: collect.label,
                  isWrite: true,
                  onSelect: collect.onClick,
                },
              ]),
          ...(profile.menu.includes("schedule") && isMain
            ? [
                {
                  id: "lesson",
                  label: `Özel ${lower("lesson")} yaz`,
                  isWrite: true,
                  onSelect: () => setDialog({ kind: "lesson" }),
                },
              ]
            : []),
          {
            id: "bond",
            label: "Yakın ekle",
            isWrite: true,
            onSelect: () => setDialog({ kind: "bond" }),
          },
          {
            id: "task",
            label: "Hatırlatma ekle",
            isWrite: true,
            onSelect: () => setDialog({ kind: "task" }),
          },
          ...(ending.length > 0
            ? [
                {
                  id: "message",
                  label: "Mesaj yaz",
                  onSelect: () => setDialog({ kind: "message" }),
                },
              ]
            : []),
          ...(profile.hasCards
            ? [
                {
                  id: "card",
                  label: "Kart bas",
                  onSelect: () =>
                    print({ output: "card", record: id, layout: "A4" }),
                },
              ]
            : []),
          ...(profile.menu.includes("assessment") &&
          profile.certificateKinds.length > 0
            ? [
                {
                  id: "certificate",
                  label: `${term("certificate")} bas`,
                  isWrite: true,
                  onSelect: () => setDialog({ kind: "certificate" }),
                },
              ]
            : []),
          ...own.actions,
          {
            id: "merge",
            label: "Aynı kişiyi birleştir",
            isWrite: true,
            onSelect: () => setDialog({ kind: "merge" }),
          },
          ...(merged === null
            ? []
            : [
                {
                  id: "unmerge",
                  label: "Birleştirmeyi geri al",
                  isWrite: true,
                  onSelect: () => setDialog({ kind: "unmerge" }),
                },
              ]),
          {
            id: "remove",
            label: `${capital(lower("person.acc"))} sil`,
            isDanger: true,
            isWrite: true,
            onSelect: () => setDialog({ kind: "remove" }),
          },
        ]}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "person", id, tab: next })
        }
        isLoading={load.isLoading && data === null}
        error={load.error}
        onRetry={load.reload}
        testId="person"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              data === null || row === null ? null : (
                <>
                  {row["is_missing_document"] === true && (
                    <Alert tone="warning" title="Belgesi eksik">
                      Yok ya da süresi bitti: {data.lacking.join(", ")}.
                      Belgeler sekmesinden tamamlayın.
                    </Alert>
                  )}
                  {running.map((each) => (
                    <Alert
                      key={each.id}
                      tone="warning"
                      title="Ayrıldı, ama kaydı sürüyor"
                    >
                      {`${textOf(each, "service_name") ?? ""} için borç yazılmaya devam edebilir. Kaydı açıp Diğer işlemler menüsünden İptal ve iade'yi seçin. `}
                      <Reference
                        text="Kaydı aç"
                        onOpen={() =>
                          navigation.navigate({
                            view: "enrollment",
                            id: each.id,
                          })
                        }
                      />
                    </Alert>
                  ))}
                  <ContentCard title="Güncel borç" testId="person-balance">
                    <AccountState balance={balance} />
                    {shared !== null && shared.balance !== 0 && (
                      <p className="hd-membership-note">
                        {`Ailenin toplamı: ${formatBalance(shared.balance)}`}
                      </p>
                    )}
                  </ContentCard>
                  <Facts
                    title="Bilgiler"
                    record="contact"
                    row={row}
                    fields={[
                      "phone",
                      "email",
                      "birth_date",
                      "tax_number",
                      "status",
                    ]}
                    onEdit={() => setDialog({ kind: "card" })}
                  />
                  <Bonds
                    bonds={data.bonds}
                    onAdd={() => setDialog({ kind: "bond" })}
                    onChanged={changed}
                  />
                  <Facts
                    title="Diğer bilgiler"
                    record="contact"
                    row={row}
                    fields={otherFields}
                    onEdit={() => setDialog({ kind: "other" })}
                  />
                  <Facts
                    title={roles.length > 0 ? "Rolü ve numarası" : "Numarası"}
                    record="contact"
                    row={row}
                    fields={[...roles, ...NUMBER_FIELDS]}
                    onEdit={() => setDialog({ kind: "numbers" })}
                  />
                  <Facts
                    title="Adres ve fatura"
                    record="contact"
                    row={row}
                    fields={INVOICE_FIELDS}
                    onEdit={() => setDialog({ kind: "invoice" })}
                  />
                </>
              ),
          },
          ...(has("program")
            ? [
                {
                  id: "groups",
                  label: term("group.plural"),
                  frame: "cards" as const,
                  content: (
                    <Stays
                      stays={data?.stays ?? []}
                      onJoin={join.onClick}
                      onMove={(stay) => setDialog({ kind: "move", stay })}
                      onLeave={(stay) => setDialog({ kind: "leave", stay })}
                    />
                  ),
                },
              ]
            : []),
          {
            id: "enrollments",
            label: term("enrollment.plural"),
            count: data?.enrollments.length ?? 0,
            frame: "cards" as const,
            content: <Enrolled rows={data?.enrollments ?? []} />,
          },
          ...(has("attendance")
            ? [
                {
                  id: "attendance",
                  label: term("attendance"),
                  frame: "cards" as const,
                  content: (
                    <>
                      {has("handover") && <Arrivals person={id} />}
                      <Attendance person={id} isSecond={has("handover")} />
                    </>
                  ),
                },
              ]
            : []),
          ...(profile.menu.includes("gate")
            ? [
                {
                  id: "passes",
                  label: "Girişler",
                  frame: "cards" as const,
                  content: <PassTable person={id} />,
                },
              ]
            : []),
          ...(profile.menu.includes("logbook")
            ? [
                {
                  id: "logbook",
                  label: "Günlük",
                  frame: "cards" as const,
                  content: <LogTable person={id} />,
                },
              ]
            : []),
          ...(profile.menu.includes("assessment")
            ? [
                {
                  id: "assessment",
                  label: term("reportCard.plural"),
                  frame: "cards" as const,
                  content: (
                    <ReportCards key={round} person={id} onChanged={changed} />
                  ),
                },
              ]
            : []),
          ...(profile.menu.includes("exams")
            ? [
                {
                  id: "exams",
                  label: term("exam.plural"),
                  frame: "cards" as const,
                  content: <PersonExams person={id} />,
                },
              ]
            : []),
          ...(profile.menu.includes("equipment")
            ? [
                {
                  id: "equipment",
                  label: term("equipment"),
                  frame: "cards" as const,
                  content: (
                    <PersonEquipment
                      person={id}
                      name={String(row?.["name"] ?? "")}
                    />
                  ),
                },
              ]
            : []),
          ...(slots.personTabs ?? []).map(({ render, ...slot }) => ({
            ...slot,
            frame: "cards" as const,
            content: render(id),
          })),
          {
            id: "account",
            label: "Hesap",
            frame: "cards",
            content: (
              <>
                <OtherAccounts accounts={others} />
                {/* What is owed stands on the family's or the flat's: an empty statement would hide it. */}
                {onTab !== null && (
                  <AccountPanel
                    key={round}
                    account={onTab.id}
                    onInvoice={onTab.isOwn ? alone.invoice : own.invoice}
                    onChanged={changed}
                  />
                )}
              </>
            ),
          },
          {
            id: "documents",
            label: term("document.plural"),
            count: data?.documents.length ?? 0,
            content: <Documents person={id} onChanged={load.reload} />,
          },
        ]}
      />
      {own.dialog}
      {alone.dialog}
      {row === null || data === null || dialog === null ? null : dialog.kind ===
          "card" ||
        dialog.kind === "other" ||
        dialog.kind === "numbers" ||
        dialog.kind === "invoice" ? (
        <ProgramRecordDialog
          record="contact"
          row={row}
          fields={
            {
              card: CARD_FIELDS,
              other: otherFields,
              numbers: [...roles, ...NUMBER_FIELDS],
              invoice: INVOICE_FIELDS,
            }[dialog.kind]
          }
          title={named.name}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "bond" ? (
        <BondDialog person={named} onClose={close} onSaved={changed} />
      ) : dialog.kind === "join" ? (
        <MemberDialog
          person={named}
          from={null}
          to={null}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "move" || dialog.kind === "leave" ? (
        <MemberDialog
          person={named}
          from={{ id: dialog.stay.group, name: dialog.stay.groupName }}
          to={null}
          isLeaving={dialog.kind === "leave"}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "merge" ? (
        <MergeDialog
          keep={named}
          phone={phone}
          onClose={close}
          onMerged={changed}
        />
      ) : dialog.kind === "unmerge" ? (
        merged !== null && (
          <ConfirmDialog
            isOpen
            title="Birleştirme geri alınsın mı?"
            description={`${merged.name} yeniden açılır; kendi borcu, belgeleri, yakınları ve geçmişi ona döner.`}
            confirmLabel="Birleştirmeyi geri al"
            onClose={close}
            onConfirm={() =>
              attempt(async () => {
                await call("party.duplicates.unmerge", { merge: merged.id });
                changed();
                toast.success(
                  `Birleştirme geri alındı, ${merged.name} yeniden açıldı.`
                );
              })
            }
          />
        )
      ) : dialog.kind === "task" ? (
        <TaskDialog person={named} onClose={close} onSaved={close} />
      ) : dialog.kind === "collect" ? (
        payer !== null && (
          <CollectFor
            account={{ id: payer.id, name: payer.name }}
            {...(payer.own === null ? {} : { contact: id })}
            onClose={close}
            onCollected={changed}
          />
        )
      ) : dialog.kind === "dues" ? (
        <UnitsDialog of={{ payer: id }} onClose={close} onSaved={changed} />
      ) : dialog.kind === "lesson" ? (
        <SessionDialog
          lesson={null}
          person={named}
          onClose={close}
          onSaved={changed}
        />
      ) : dialog.kind === "certificate" ? (
        <CertificateDialog person={named} onClose={close} onSaved={changed} />
      ) : dialog.kind === "message" ? (
        <MessageDialog
          texts={MESSAGE_TEXTS}
          commonMarks={{ recipient: profile.personMark }}
          recipient={data.recipient as never}
          asks={ending.map((document) => ({
            kind: "documentExpiry",
            values: {
              belge: textOf(document, "title"),
              tarih: formatDay(String(document["expires_on"])),
            },
          }))}
          onClose={close}
        />
      ) : (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${named.name} silinsin mi?`}
          description="Borcu, tahsilatı ya da kaydı olan kişi silinmez; onun durumunu “Ayrıldı” yapın."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={() =>
            attempt(async () => {
              const gone = await call<{ version: number }>(
                "party.contact:remove",
                { id, version: row.version }
              );
              navigation.replace({ view: "people" });
              toast.success(`${named.name} silindi.`, {
                action: {
                  label: "Geri al",
                  onClick: () =>
                    void attempt(async () => {
                      await call("party.contact:restore", {
                        id,
                        version: gone.version,
                      });
                      navigation.open({ view: "person", id });
                    }),
                },
              });
            })
          }
        />
      )}
    </>
  );
};

/** Veli ve yakınları: who is close to the person, each with a way to the other's page. */
const Bonds = ({
  bonds,
  onAdd,
  onChanged,
}: {
  readonly bonds: readonly Bond[];
  readonly onAdd: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const said = useSaid();
  const open = useOpen();
  const cardCell = useCardCells("contact", onChanged);
  return (
    <TableCard
      title="Yakınları"
      toolbar={
        <WriteButton
          isNew
          type="button"
          variant={UIVariant.SECONDARY}
          onClick={onAdd}
        >
          Yakın ekle
        </WriteButton>
      }
    >
      <DataTable<Bond>
        label="Yakınları"
        rows={bonds}
        getRowKey={(bond) => bond.id}
        emptyMessage="Henüz yakını yazılmamış."
        columns={[
          {
            key: "name",
            readOnly: "page",
            label: "Ad",
            isAlwaysVisible: true,
            render: (bond) => (
              <Reference
                text={bond.name}
                onOpen={open("person", bond.contact)}
              />
            ),
          },
          {
            key: "kind",
            readOnly: "page",
            label: "Yakınlığı",
            render: bondText,
          },
          {
            key: "phone",
            label: "Telefon",
            ...cardCell<Bond>("phone", {
              of: ({ contact }) => contact,
              value: ({ phone }) => phone,
            }),
            className: ONE_LINE,
            render: (bond) =>
              bond.phone === null ? "–" : formatPhone(bond.phone),
          },
          {
            key: "actions",
            srLabel: "İşlemler",
            isPrintHidden: true,
            render: (bond) => (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.XSMALL}
                onClick={() =>
                  attempt(async () => {
                    await call("party.unlink", {
                      id: bond.id,
                      version: bond.version,
                    });
                    onChanged();
                    await said("Yakınlık kaldırıldı.", onChanged);
                  })
                }
              >
                Kaldır
              </WriteButton>
            ),
          },
        ]}
      />
    </TableCard>
  );
};

/** Kayıtlar: what the person takes and took, each opening its page. */
const Enrolled = ({
  rows,
}: {
  readonly rows: readonly Row[];
}): ReactElement => {
  const { profile, term } = useEngine();
  const navigation = useScreenNavigation();
  const optionOf = useOption();
  const open = (row: Row): void =>
    navigation.navigate({ view: "enrollment", id: row.id });
  const columns = useRecordColumns(
    undefined,
    [
      long(name(term("service"), "service_name")),
      // A flat's dues are of a flat, a course is of a group.
      ...(profile.isModuleOn("program")
        ? [long(text("group_name", term("group")))]
        : [text("unit_name", term("unit"))]),
      money("net_amount", "Ücret"),
      money("paid", "Ödenen"),
      money("owed", "Kalan borç"),
      ...(profile.hasRights ? [count("remaining", "Kalan hak")] : []),
      badge("state", "Durum", ENROLLMENT_TONES, (state) =>
        optionOf("enrollment", "state", state)
      ),
      day("starts_on", "Başlangıç"),
      day("ends_on", "Bitiş"),
    ],
    // Days, rights and the fee change on its page, where the debts follow: no cell is saved here.
    { closed: "page", onOpen: open, onChanged: () => undefined }
  );
  return (
    <TableCard>
      <DataTable<Row>
        label={term("enrollment.plural")}
        rows={[...rows]}
        getRowKey={(row) => row.id}
        emptyMessage="Henüz kayıt yok."
        onRowActivate={open}
        columns={columns}
      />
    </TableCard>
  );
};

/** Yoklama, where the day's flow is kept: when the person came and who took them home. */
const Arrivals = ({ person }: { readonly person: string }): ReactElement => {
  const page = useHistory<PastDay>("handover.history", { contact: person });
  return (
    <TableCard {...page.footer}>
      <DataTable<PastDay>
        label="Geliş ve teslim"
        rows={page.rows}
        getRowKey={(row) => row.id}
        emptyMessage={page.error ?? "Henüz gelmemiş."}
        columns={[
          {
            key: "date",
            readOnly: "log",
            label: "Gün",
            isAlwaysVisible: true,
            className: ONE_LINE,
            render: (row) => formatDay(row.date),
          },
          {
            key: "state",
            readOnly: "log",
            label: "Durum",
            render: (row) => (
              <StatusBadge tone={row.state === "absent" ? "danger" : "success"}>
                {DAY_STATES[row.state]}
              </StatusBadge>
            ),
          },
          {
            key: "arrived",
            readOnly: "log",
            label: "Geldiği saat",
            render: (row) => row.arrivedAt ?? "–",
          },
          {
            key: "left",
            readOnly: "log",
            label: "Teslim saati",
            render: (row) => row.pickedUpAt ?? "–",
          },
          {
            key: "by",
            readOnly: "log",
            label: "Teslim alan",
            render: (row) => row.takenBy ?? "–",
          },
        ]}
      />
    </TableCard>
  );
};

/** Yoklama: the lessons the person came to and those they missed, the newest first. */
const Attendance = ({
  person,
  isSecond,
}: {
  readonly person: string;
  /** Under the days of the flow it is shown only when there is a lesson. */
  readonly isSecond: boolean;
}): ReactElement | null => {
  const { term } = useEngine();
  const open = useOpen();
  const page = useHistory<Attended>("attendance.history", { contact: person });
  if (isSecond && page.rows.length === 0 && page.error === null) return null;
  return (
    <TableCard {...page.footer}>
      <DataTable<Attended>
        label={term("attendance")}
        rows={page.rows}
        getRowKey={(row) => row.id}
        emptyMessage={page.error ?? "Henüz gelmemiş."}
        columns={[
          {
            key: "time",
            readOnly: "log",
            label: "Gün ve saat",
            isAlwaysVisible: true,
            className: ONE_LINE,
            render: (row) => lessonTime(row.startsAt),
          },
          {
            key: "lesson",
            readOnly: "log",
            label: term("lesson"),
            render: (row) => (
              <Reference
                text={row.lesson}
                onOpen={open("lesson", row.session)}
              />
            ),
          },
          {
            key: "status",
            readOnly: "log",
            label: "Durum",
            render: (row) => (
              <StatusBadge tone={STATE_TONES[row.status] ?? "neutral"}>
                {`${stateText(row.status)}${row.isMakeup ? " (telafi)" : ""}`}
              </StatusBadge>
            ),
          },
          {
            key: "note",
            readOnly: "log",
            label: "Not",
            render: (row) => row.note ?? "–",
          },
        ]}
      />
    </TableCard>
  );
};

/** Gruplar: the groups of now and before, with the days of each. */
const Stays = ({
  stays,
  onJoin,
  onMove,
  onLeave,
}: {
  readonly stays: readonly Stay[];
  readonly onJoin: () => void;
  readonly onMove: (stay: Stay) => void;
  readonly onLeave: (stay: Stay) => void;
}): ReactElement => {
  const { lower, term } = useEngine();
  const open = useOpen();
  return (
    <TableCard
      title={term("group.plural")}
      toolbar={
        <WriteButton
          type="button"
          variant={UIVariant.SECONDARY}
          onClick={onJoin}
        >
          {`${capital(lower("group"))} seç`}
        </WriteButton>
      }
    >
      <DataTable<Stay>
        label={term("group.plural")}
        rows={stays}
        getRowKey={(stay) => stay.id}
        emptyMessage={`Henüz bir ${lower("group.acc")} seçilmemiş.`}
        columns={[
          {
            key: "group",
            readOnly: "log",
            label: term("group"),
            isAlwaysVisible: true,
            render: (stay) => (
              <Reference
                text={stay.groupName}
                onOpen={open("group", stay.group)}
              />
            ),
          },
          {
            key: "from",
            readOnly: "log",
            label: "Başlangıç",
            render: (stay) => formatDay(stay.from),
          },
          {
            key: "to",
            readOnly: "log",
            label: "Bitiş",
            render: (stay) =>
              stay.to === null ? (
                <StatusBadge tone="info">Sürüyor</StatusBadge>
              ) : (
                formatDay(stay.to)
              ),
          },
          {
            key: "reason",
            readOnly: "log",
            label: "Neden",
            render: (stay) => stay.reason ?? "–",
          },
          {
            key: "actions",
            srLabel: "İşlemler",
            isPrintHidden: true,
            render: (stay) => (
              <StayActions
                stay={stay}
                onMove={() => onMove(stay)}
                onLeave={() => onLeave(stay)}
              />
            ),
          },
        ]}
      />
    </TableCard>
  );
};

/** What is done with a stay that goes on. */
const StayActions = ({
  stay,
  onMove,
  onLeave,
}: {
  readonly stay: Stay;
  readonly onMove: () => void;
  readonly onLeave: () => void;
}): ReactElement | null =>
  stay.isNow && stay.to === null ? (
    <span className="hd-membership-actions">
      <WriteButton
        type="button"
        variant={UIVariant.SECONDARY}
        size={UISize.XSMALL}
        onClick={onMove}
      >
        Değiştir
      </WriteButton>
      <WriteButton
        type="button"
        variant={UIVariant.SECONDARY}
        size={UISize.XSMALL}
        onClick={onLeave}
      >
        Çıkar
      </WriteButton>
    </span>
  ) : null;

/** The family's and the flats' accounts the person pays for or is in. */
const OtherAccounts = ({
  accounts,
}: {
  readonly accounts: readonly AccountRow[];
}): ReactElement | null => {
  const navigation = useScreenNavigation();
  return accounts.length === 0 ? null : (
    <TableCard title="Birlikte ödenen borçlar">
      <DataTable<AccountRow>
        label="Birlikte ödenen borçlar"
        rows={accounts}
        getRowKey={(row) => row.id}
        onRowActivate={(row) =>
          navigation.navigate({ view: "account", id: row.id })
        }
        columns={[
          {
            // A long text takes a second line: the amounts after it stay in sight at 1280 pixels.
            key: "name",
            isWrapped: true,
            readOnly: "page",
            label: "Ad",
            isAlwaysVisible: true,
            render: (row) => row.name,
          },
          {
            key: "payer",
            isWrapped: true,
            readOnly: "computed",
            label: "Ödeyen",
            render: (row) => row.payer,
          },
          {
            key: "balance",
            readOnly: "computed",
            label: "Hesap",
            isNumeric: true,
            render: (row) => formatBalance(row.balance),
          },
        ]}
      />
    </TableCard>
  );
};

/** Belgeler: the person's papers with their files, their kinds, numbers and days. */
const Documents = ({
  person,
  onChanged,
}: {
  readonly person: string;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const api = useDocuments();
  const kinds = useLoad(
    () =>
      call<Page>("attachments.kind:list", {
        filters: { active: true },
        limit: LIST_LIMIT,
      }),
    []
  );
  const [seen, setSeen] = useState<string | null>(null);
  return (
    <AttachmentPanel
      api={api}
      entity={{ type: "party.contact", id: person }}
      categories={(kinds.data?.rows ?? []).map((row) => ({
        value: String(row["code"]),
        label: String(row["label"]),
      }))}
      hasOpenButton
      isAddPrimary={false}
      onChange={(documents) => {
        // The first reading changes nothing; one after a paper came, went or was corrected does.
        const now = documents
          .map(({ id, version }) => `${id} ${String(version)}`)
          .join();
        if (seen !== null && seen !== now) onChanged();
        setSeen(now);
      }}
    />
  );
};

export { PersonPage, StayActions };

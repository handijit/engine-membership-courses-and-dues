import { formatDay } from "@handijitcom/app-kit";
import { MessageDialog } from "@handijitcom/app-kit/program-react";
import type { MessageAsk } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  LEAD_STAGES,
  LOST_REASONS,
  MESSAGE_TEXTS,
} from "@handijitcom/engine-membership-courses-and-dues";
import {
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  formatDateTime,
  Input,
  toast,
} from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { RowButton, RowButtons } from "../buttons";
import { badge, choice, count, day, name, phone, reference } from "../columns";
import { LessonDialog } from "../dialogs/lesson";
import {
  attempt,
  textOf,
  useEngine,
  useOpen,
  useOption,
  useSaid,
  useSave,
  useScreenNavigation,
} from "../kit";
import type { Named, Row } from "../kit";
import { hourOf } from "../lesson";
import { ListScreen, listTab, rulesTab } from "../list";
import type { LeadsTab } from "../routes";
import { NumberRules } from "../rules";

const emptyOf = (lead: string): Readonly<Record<string, string>> => ({
  new: `Yeni ${lead} yok.`,
  contacted: "Görüşülüp yanıt beklenen yok.",
  trial: "Deneme dersi bekleyen yok.",
  lost: `Kayıp ${lead} yok.`,
});
const STAGE_TONES: Readonly<Record<string, StatusTone>> = {
  new: "warning",
  contacted: "info",
  trial: "info",
  enrolled: "success",
  lost: "neutral",
};
const QUEUE_TONES: Readonly<Record<string, StatusTone>> = {
  waiting: "warning",
  offered: "info",
  accepted: "success",
  expired: "danger",
  withdrawn: "neutral",
};
const LEAD_FIELDS = [
  "name",
  "phone",
  "service",
  "source",
  "owner",
  "note",
] as const;

/** Why one who asked will not come; the reasons are counted in the report. */
const LostDialog = ({
  lead,
  onClose,
  onSaved,
}: {
  readonly lead: Named & { readonly stage: string };
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const said = useSaid();
  const [lostReason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const save = useSave(["lostReason", "note"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Kayıp · ${lead.name}`}
      submitLabel="Kaydet"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("leads.advance", {
              lead: lead.id,
              stage: "lost",
              lostReason,
              note: note.trim() === "" ? null : note.trim(),
            }),
          { lostReason: lostReason === null && "Nedenini seçin." }
        );
        if (!isDone) return;
        onClose();
        onSaved();
        await said(`${lead.name} kayıp olarak kapandı.`, onSaved, () =>
          call("leads.advance", {
            lead: lead.id,
            stage: lead.stage,
            undoes: "lost",
          })
        );
      }}
      size="compact"
      testId="lost-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Neden" isRequired error={save.fieldError("lostReason")}>
            {(props) => (
              <ChipGroup<string>
                {...props}
                label="Neden"
                options={LOST_REASONS.map(({ value, label }) => ({
                  value,
                  label,
                }))}
                value={lostReason}
                onChange={setReason}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Not" error={save.fieldError("note")}>
            {(props) => (
              <Input
                {...props}
                maxLength={500}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** What a kept place or an offer is told with, ready to be sent by the user. */
type Message = {
  readonly recipient: { readonly name: string; readonly phone: string | null };
  readonly ask: MessageAsk;
};

/** Adaylar: who asked and how far they have come, and the line for a full group. */
const LeadsPage = ({
  tab = "new",
}: {
  readonly tab?: LeadsTab;
}): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  // A trial is a seat in a lesson: a program without lessons gives none.
  const hasTrials = profile.menu.includes("attendance");
  const navigation = useScreenNavigation();
  const open = useOpen();
  const optionOf = useOption();
  const said = useSaid();
  const [revision, setRevision] = useState(0);
  const [act, setAct] = useState<{
    readonly kind: "trial" | "lost";
    readonly lead: Named & { readonly stage: string };
  } | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const again = (): void => setRevision((round) => round + 1);
  const named = (row: Row) => ({
    id: row.id,
    name: textOf(row, "name") ?? "",
    stage: String(row["stage"]),
  });
  const move = (row: Row, stage: string, done: string): Promise<void> =>
    attempt(async () => {
      const before = String(row["stage"]);
      await call("leads.advance", { lead: row.id, stage });
      again();
      await said(done, again, () =>
        before === "lost"
          ? call("leads.advance", {
              lead: row.id,
              stage: "lost",
              lostReason: row["lost_reason"],
              undoes: stage,
            })
          : call("leads.advance", {
              lead: row.id,
              stage: before,
              undoes: stage,
            })
      );
    });
  const actions = (row: Row): ReactElement | null => {
    const stage = String(row["stage"]);
    if (stage === "enrolled") return null;
    if (stage === "lost")
      return (
        <RowButton
          label="Yeniden aç"
          onClick={() =>
            move(row, "contacted", `${named(row).name} yeniden açıldı.`)
          }
        />
      );
    return (
      <RowButtons>
        {stage === "new" && (
          <RowButton
            label="Görüşüldü"
            onClick={() =>
              move(row, "contacted", `${named(row).name} ile görüşüldü.`)
            }
          />
        )}
        {hasTrials && stage !== "trial" && (
          <RowButton
            label="Deneme dersi ver"
            onClick={() => setAct({ kind: "trial", lead: named(row) })}
          />
        )}
        <RowButton
          label="Kayda çevir"
          onClick={() => navigation.navigate({ view: "enroll", lead: row.id })}
        />
        <RowButton
          label="Kayıp"
          onClick={() => setAct({ kind: "lost", lead: named(row) })}
        />
      </RowButtons>
    );
  };
  const queueActions = (row: Row): ReactElement | null => {
    const status = String(row["status"]);
    if (status === "accepted" || status === "withdrawn") return null;
    return (
      <RowButtons>
        {status !== "offered" && (
          <RowButton
            label="Yer teklif et"
            onClick={() =>
              attempt(async () => {
                const offer = await call<{
                  name: string;
                  phone: string | null;
                  place: string;
                  until: string;
                }>("leads.queue.offer", { entry: row.id });
                again();
                await said(`${offer.name} için yer ayrıldı.`, again);
                setMessage({
                  recipient: offer,
                  ask: {
                    kind: "offer",
                    values: {
                      hizmet: offer.place,
                      tarih: formatDateTime(offer.until),
                    },
                  },
                });
              })
            }
          />
        )}
        <RowButton
          label="Kayda çevir"
          onClick={() =>
            navigation.navigate({
              view: "enroll",
              contact: String(row["contact"]),
              ...(textOf(row, "group") === null
                ? {}
                : { group: String(row["group"]) }),
            })
          }
        />
        <RowButton
          label="Vazgeçti"
          onClick={() =>
            attempt(async () => {
              await call("leads.queue.answer", {
                entry: row.id,
                isAccepted: false,
              });
              again();
              await said("Sıradan çıkarıldı.", again);
            })
          }
        />
      </RowButtons>
    );
  };
  // A stage's tab says the stage: only what the next call needs stands beside the buttons.
  const leads = (stage: string | null) => ({
    source: "leads.opportunity",
    record: "lead",
    fields: LEAD_FIELDS,
    placeholder: "Ad ya da telefon",
    add: { label: `Yeni ${lower("lead")}` },
    columns: [
      name(),
      phone(),
      ...(stage === null
        ? [
            badge("stage", "Aşama", STAGE_TONES, (value) =>
              optionOf("lead", "stage", value)
            ),
          ]
        : []),
      choice("service", "İlgilendiği"),
      stage === "trial"
        ? day("trial_on", "Deneme dersi")
        : stage === "new"
          ? day("opened_on", "Başvurduğu gün")
          : day("last_contact", "Son görüşme"),
      ...(stage === "new" ? [] : [day("opened_on", "Başvurduğu gün")]),
      badge("source", "Nereden duydu", {}, (value) =>
        optionOf("lead", "source", value)
      ),
      {
        key: "act",
        srLabel: "İşlemler",
        align: "end" as const,
        render: actions,
      },
    ],
  });
  return (
    <>
      <ListScreen
        title={term("lead.plural")}
        activeId={tab}
        routeOf={(id) => ({ view: "leads", tab: id as LeadsTab })}
        revision={revision}
        testId="leads"
        tabs={[
          ...LEAD_STAGES.filter(
            ({ value }) =>
              value !== "enrolled" && (value !== "trial" || hasTrials)
          ).map(({ value, label }) =>
            listTab({
              ...leads(value),
              id: value,
              label,
              filters: { stage: [value] },
              empty: emptyOf(lower("lead"))[value] ?? "",
            })
          ),
          listTab({
            ...leads(null),
            id: "all",
            label: "Tümü",
            empty: `Henüz ${lower("lead")} yok.`,
            emptyHint:
              "Arayan ya da kapıdan soran herkesi yazın; kime ne zaman dönüleceğini program gösterir.",
          }),
          listTab({
            id: "queue",
            label: term("queueEntry.plural"),
            source: "leads.queue",
            record: "queue_entry",
            fields: ["contact", "group", "service", "requested_on", "priority"],
            empty: "Sırada kimse yok.",
            emptyHint: `Dolu bir ${lower("group")} için bekleyenleri buraya yazın; yer açılınca program sıradakini söyler.`,
            placeholder: "Ad ya da telefon",
            add: { label: "Sıraya ekle", isNew: true },
            columns: [
              reference("contact", term("person"), (id) => open("person", id)),
              reference("group", term("group"), (id) => open("group", id)),
              choice("service", term("service")),
              count("place", "Sıra"),
              badge("status", "Durum", QUEUE_TONES, (status) =>
                optionOf("queue_entry", "status", status)
              ),
              day("requested_on", "İstediği gün"),
              {
                key: "act",
                srLabel: "İşlemler",
                align: "end" as const,
                render: queueActions,
              },
            ],
          }),
          rulesTab(
            <NumberRules
              label="Takip ve bekleme listesi"
              testId="lead-rules"
              rules={[
                {
                  key: "leads.stage_alert_days",
                  label: `Kaç gün aranmayan ${lower("lead")} hatırlatılsın`,
                  hint: `Bu kadar gün yerinde sayan ${lower("lead")} Bugün'de görünür.`,
                  min: 1,
                  max: 365,
                },
                {
                  key: "waitlist.offer_min",
                  label: "Ayrılan yer kaç dakika beklesin",
                  hint: "Süre dolunca yer sıradakine teklif edilir.",
                  min: 1,
                  max: 43200,
                },
              ]}
            />
          ),
        ]}
      />
      {act?.kind === "lost" && (
        <LostDialog
          lead={act.lead}
          onClose={() => setAct(null)}
          onSaved={again}
        />
      )}
      {act?.kind === "trial" && (
        <LessonDialog
          title={`Deneme dersi · ${act.lead.name}`}
          description="O gün aramanız için Bugün'e hatırlatma yazılır."
          submitLabel="Yerini ayır"
          onClose={() => setAct(null)}
          onSubmit={async (session) => {
            const { phone: to, startsAt } = await call<{
              phone: string | null;
              startsAt: string;
            }>("leads.trial.book", { lead: act.lead.id, session });
            again();
            const ask = {
              kind: "trial",
              values: {
                tarih: formatDay(startsAt.slice(0, 10)),
                saat: hourOf(startsAt),
              },
            };
            toast.success(`${act.lead.name} için yer ayrıldı.`, {
              action: {
                label: "Mesaj yaz",
                onClick: () =>
                  setMessage({
                    recipient: { name: act.lead.name, phone: to },
                    ask,
                  }),
              },
            });
          }}
        />
      )}
      {message !== null && (
        <MessageDialog
          texts={MESSAGE_TEXTS}
          commonMarks={{ recipient: profile.personMark }}
          recipient={message.recipient as never}
          asks={[message.ask]}
          onClose={() => setMessage(null)}
        />
      )}
    </>
  );
};

export { LeadsPage };

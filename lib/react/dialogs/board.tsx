import { formatDay } from "@handijitcom/app-kit";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import type { QuorumBasis } from "@handijitcom/engine-membership-courses-and-dues";
import {
  Field,
  FormGrid,
  FormGridItem,
  Select,
  Textarea,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  DayField,
  NumberField,
  RecordChoice,
  today,
  useEngine,
  useSave,
} from "../kit";
import type { Named } from "../kit";

/** A resolution as the book lists it (`board.resolutions`). */
type Decision = {
  readonly id: string;
  readonly meeting: string;
  readonly date: string;
  readonly body: string;
  readonly no: string;
  readonly text: string;
  readonly votesFor: number;
  readonly votesAgainst: number;
  readonly votesAbstain: number;
  readonly followUpOn: string | null;
  readonly followUp: "open" | "done" | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string | null;
};
type Quorum = {
  readonly votes: number;
  readonly present: number;
  readonly needed: number;
  readonly shares: number;
  readonly presentShares: number;
  readonly shareless: number;
  readonly asksShares: boolean;
  readonly isMet: boolean;
};

const plain = (value: number): string => value.toLocaleString("tr-TR");

/** What is still to be done about a resolution, and how loudly it is said. */
const followText = ({
  cancelledAt,
  followUp,
  followUpOn,
}: Pick<Decision, "cancelledAt" | "followUp" | "followUpOn">): {
  readonly label: string;
  readonly tone: "danger" | "warning" | "success" | null;
} =>
  cancelledAt !== null
    ? { label: "İptal", tone: null }
    : followUp === "done"
      ? { label: "Yapıldı", tone: "success" }
      : followUp === "open" && followUpOn !== null
        ? {
            label: formatDay(followUpOn),
            tone: followUpOn < today() ? "danger" : "warning",
          }
        : { label: "–", tone: null };

/** "26 / 48 oy, en az 25 gerekli · 700 / 960 arsa payı". */
const quorumText = (quorum: Quorum, basis: QuorumBasis | string): string =>
  [
    `${plain(quorum.present)} / ${plain(quorum.votes)} ${basis === "share" ? "oy" : "kişi"}, en az ${plain(quorum.needed)} gerekli`,
    ...(quorum.asksShares
      ? [
          `${plain(quorum.presentShares)} / ${plain(quorum.shares)} arsa payı, yarısından fazlası gerekli`,
        ]
      : []),
  ].join(" · ");

/** Votes left empty are no nought: the book cannot be put right afterwards. */
const NO_VOTES = "Sayıyı yazın; yoksa 0 yazın.";

/** Karar ekle: its text, how they voted, and by when it is to be done. */
const ResolutionDialog = ({
  meeting,
  present,
  onClose,
  onSaved,
}: {
  readonly meeting: string;
  /** The votes that were there: all of them for it, until said otherwise. */
  readonly present: number;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [text, setText] = useState("");
  const [against, setAgainst] = useState("0");
  const [abstain, setAbstain] = useState("0");
  const [given, setGiven] = useState<string | null>(null);
  const [followUpOn, setFollowUpOn] = useState("");
  const save = useSave([
    "text",
    "votesFor",
    "votesAgainst",
    "votesAbstain",
    "followUpOn",
  ]);
  const votesFor =
    given ?? String(Math.max(0, present - Number(against) - Number(abstain)));
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Karar ekle"
      description="Karar yazılınca sıradaki numarayı alır ve değişmez; yanlış yazılan iptal edilir."
      submitLabel="Karar defterine yaz"
      isSubmitting={save.isSaving}
      isDirty={text !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("board.resolution.add", {
              meeting,
              text: text.trim(),
              votesFor: Number(votesFor),
              votesAgainst: Number(against),
              votesAbstain: Number(abstain),
              followUpOn: followUpOn === "" ? null : followUpOn,
            }),
          {
            text: text.trim() === "" && "Kararı yazın.",
            votesFor: votesFor === "" && NO_VOTES,
            votesAgainst: against === "" && NO_VOTES,
            votesAbstain: abstain === "" && NO_VOTES,
          }
        );
        if (!isDone) return;
        onClose();
        onSaved();
      }}
      size="standard"
      testId="resolution-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Karar" isRequired error={save.fieldError("text")}>
            {(props) => (
              <Textarea
                {...props}
                rows={5}
                maxLength={4000}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={4}>
          <NumberField
            label="Kabul oyu"
            value={votesFor}
            onChange={setGiven}
            error={save.fieldError("votesFor")}
          />
        </FormGridItem>
        <FormGridItem span={4}>
          <NumberField
            label="Ret oyu"
            value={against}
            onChange={setAgainst}
            error={save.fieldError("votesAgainst")}
          />
        </FormGridItem>
        <FormGridItem span={4}>
          <NumberField
            label="Çekimser"
            value={abstain}
            onChange={setAbstain}
            error={save.fieldError("votesAbstain")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <DayField
            label="Takip günü"
            isRequired={false}
            hint="Yapılacak bir iş varsa; günü gelince Bugün'de görünür."
            value={followUpOn}
            onChange={setFollowUpOn}
            error={save.fieldError("followUpOn")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Kurula üye ekle: one who sits on the board. */
const BoardMemberDialog = ({
  meeting,
  onClose,
  onSaved,
}: {
  readonly meeting: string;
  readonly onClose: () => void;
  readonly onSaved: (text: string) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [person, setPerson] = useState<Named | null>(null);
  const save = useSave(["contact"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Kurul üyesi ekle"
      submitLabel="Ekle"
      isSubmitting={save.isSaving}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () => call("board.member.add", { meeting, contact: person?.id }),
          { contact: person === null && "Kişiyi seçin." }
        );
        if (!isDone) return;
        onClose();
        onSaved(`${(person as Named).name} kurul listesine eklendi.`);
      }}
      size="compact"
      testId="board-member-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="party.contact"
            label="Kişi"
            isRequired
            filters={{ status: ["active"] }}
            value={person}
            onChange={setPerson}
            error={save.fieldError("contact")}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Which year's book is printed, asked once there is more than one. */
const BookDialog = ({
  title,
  years,
  first,
  onClose,
  onPrint,
}: {
  readonly title: string;
  /** The newest first. */
  readonly years: readonly string[];
  /** The year picked until another is. */
  readonly first: string;
  readonly onClose: () => void;
  readonly onPrint: (year: string) => Promise<void>;
}): ReactElement => {
  const [year, setYear] = useState(first);
  // A book only reads the records: a read-only program prints it too.
  return (
    <WriteFormDialog
      isWrite={false}
      isOpen
      onClose={onClose}
      title={title}
      submitLabel="Yazdır"
      onSubmit={async () => {
        onClose();
        await onPrint(year);
      }}
      size="compact"
      testId="resolution-book-dialog"
    >
      <Field label="Yıl">
        {(props) => (
          <Select<string>
            {...props}
            label="Yıl"
            options={years.map((value) => ({ value, label: value }))}
            value={year}
            onChange={setYear}
          />
        )}
      </Field>
    </WriteFormDialog>
  );
};

export type { Decision, Quorum };
export {
  BoardMemberDialog,
  BookDialog,
  followText,
  quorumText,
  ResolutionDialog,
};

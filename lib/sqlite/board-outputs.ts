import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  membershipError,
  MEETING_BODIES,
  MEETING_KINDS,
  OUTPUT_NAMES,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { MeetingBody } from "@handijitcom/engine-membership-courses-and-dues";

import { bodyName, dayOf, dayText } from "./board";
import type { Board, Meeting, Resolution } from "./board";
import { fileName } from "./file-name";
import type { MembershipWorld } from "./world";

const template = (
  code: string,
  kind: TemplateDefinition["kind"],
  source: string
): TemplateDefinition => ({
  key: `membership.${code}`,
  name: OUTPUT_NAMES[code] as string,
  kind,
  paper: "A4",
  source: `{{> letterhead}}\n${source}\n{{> footer}}`,
});

const AGENDA = `<h2>Gündem</h2>
<ol>{{#each agenda as item}}<li>{{item}}</li>{{/each}}</ol>`;
const SIGNS = `<div class="hd-signs">
{{#each signs as sign}}<div><div class="hd-sign__title">{{sign}}</div><div class="hd-sign__caption">Ad, soyad, imza</div></div>{{/each}}
</div>`;

const CALL = template(
  "meeting-call",
  "letter",
  `{{#each lines as line}}<p>{{line}}</p>{{/each}}
${AGENDA}
${SIGNS}
{{#if rows}}
<h2>Çağrıyı aldım</h2>
<table class="hd-table">
<thead><tr><th class="num">Sıra</th>{{#if hasUnits}}<th>{{unitLabel}}</th>{{/if}}<th>Ad</th><th>Tarih</th><th>İmza</th></tr></thead>
<tbody>
{{#each rows as row}}
<tr><td class="num">{{row.no}}</td>{{#if row.unit}}<td>{{row.unit}}</td>{{/if}}<td>{{row.name}}</td><td></td><td></td></tr>
{{/each}}
</tbody>
</table>
{{/if}}`
);
const ROLL = template(
  "attendance-roll",
  "list",
  `<p>{{where}}</p>
<table class="hd-table">
<thead><tr><th class="num">Sıra</th>{{#if hasUnits}}<th>{{unitLabel}}</th><th class="num">Arsa payı</th>{{/if}}<th>Ad</th>{{#if hasUnits}}<th>Vekili</th>{{/if}}<th>İmza</th></tr></thead>
<tbody>
{{#each rows as row}}
<tr><td class="num">{{row.no}}</td>{{#if row.unit}}<td>{{row.unit}}</td><td class="num">{{row.share}}</td>{{/if}}<td>{{row.name}}</td>{{#if row.unit}}<td>{{row.proxy}}</td>{{/if}}<td>{{row.here}}</td></tr>
{{/each}}
</tbody>
</table>
{{#each lines as line}}<p>{{line}}</p>{{/each}}
${SIGNS}`
);
const PROXY = template(
  "proxy-form",
  "letter",
  `<p>{{unitLabel}} no: ..............................</p>
{{#each lines as line}}<p>{{line}}</p>{{/each}}
<p>Vekilin adı, soyadı: ............................................................</p>
<p>Vekilin T.C. kimlik no: ............................................................</p>
<p>Tarih: ..... / ..... / ..........</p>
${SIGNS}`
);
const DECISIONS = `{{#if decisions}}
{{#each decisions as decision}}
<p><strong>Karar {{decision.no}}</strong>{{decision.day}}<br>{{decision.text}}<br>{{decision.votes}}</p>
{{/each}}
{{else}}<p>Karar alınmamıştır.</p>{{/if}}`;
const MINUTES = template(
  "minutes",
  "letter",
  `{{#each lines as line}}<p>{{line}}</p>{{/each}}
${AGENDA}
<h2>Kararlar</h2>
${DECISIONS}
${SIGNS}`
);
const BOOK = template("resolution-book", "list", DECISIONS);

/** The papers of a meeting: the call, the roll, the proxy's form, the minutes, the book. */
const registerBoardOutputs = (
  { outputs, program }: MembershipWorld,
  board: Board
): void => {
  const kindName = ({ kind }: Meeting): string =>
    (MEETING_KINDS.find(({ value }) => value === kind) as { label: string })
      .label;
  /** "Olağan genel kurul"; a board's meeting has no kind. */
  const nameOf = (meeting: Meeting): string =>
    meeting.body === "board"
      ? "Yönetim kurulu toplantısı"
      : `${kindName(meeting)} genel kurul toplantısı`;
  const heading = (code: string, subtitle: string) => ({
    title: (OUTPUT_NAMES[code] as string).toLocaleUpperCase("tr"),
    subtitle,
  });
  const whenOf = (meeting: Meeting): string =>
    `${dayText(dayOf(meeting))} günü saat ${meeting.starts_at_local.slice(11)}`;
  const subtitleOf = (meeting: Meeting): string =>
    `${nameOf(meeting)} · ${dayText(dayOf(meeting))} ${meeting.starts_at_local.slice(11)}`;
  const unitLabel = (): string => program.term("apartment");
  /** Of a board everyone on it signs; of an assembly those who led it. */
  const signsOf = ({ body, id }: Meeting): readonly string[] =>
    body === "board"
      ? board
          .roll(id)
          .rows.filter(({ eligible }) => eligible)
          .map((_, index) => (index === 0 ? "Başkan" : "Üye"))
      : ["Divan başkanı", "Yazman", "Yazman"];
  const decisionsOf = (
    rows: readonly Resolution[],
    hasDay: boolean
  ): readonly Record<string, string>[] =>
    [...rows].reverse().map((row) => ({
      no: row.no,
      day: hasDay ? ` · ${dayText(row.date)}` : "",
      text: row.text,
      votes: [
        `Kabul ${String(row.votesFor)}, ret ${String(row.votesAgainst)}, çekimser ${String(row.votesAbstain)}.`,
        ...(row.cancelledAt === null
          ? []
          : [`İPTAL EDİLDİ: ${row.cancelReason as string}`]),
      ].join(" "),
    }));
  const fileOf = (code: string, id: string) => {
    const meeting = board.need(id);
    return fileName(code, bodyName(meeting.body), dayOf(meeting));
  };
  const ALL = { limit: 5000, offset: 0 };

  outputs.register({
    code: "meeting-call",
    fileName: (id) => fileOf("meeting-call", id),
    layouts: { A4: CALL },
    data: (id, company) => {
      const meeting = board.need(id);
      const { rows } = board.roll(id);
      const hasUnits = meeting.quorum_basis === "share";
      return {
        company,
        document: heading("meeting-call", nameOf(meeting)),
        lines: [
          `${nameOf(meeting)} ${whenOf(meeting)} yapılacaktır. Yer: ${meeting.place}. Katılmanızı rica ederiz.`,
          ...(meeting.round > 1
            ? [
                "İlk toplantıda çoğunluk sağlanamadığından bu, ikinci toplantıdır.",
              ]
            : []),
          ...(meeting.second_on === null
            ? []
            : [
                `Çoğunluk sağlanamazsa ikinci toplantı ${dayText(meeting.second_on)} günü aynı saatte ve aynı yerde yapılacaktır.`,
              ]),
        ],
        agenda: board.agenda(id),
        signs: [meeting.body === "board" ? "Başkan" : "Çağrıyı yapan"],
        hasUnits,
        unitLabel: unitLabel(),
        rows: rows.map(({ name, unitCode }, index) => ({
          no: index + 1,
          unit: unitCode,
          name,
        })),
      };
    },
  });
  const quorumLines = (id: string): readonly string[] => {
    const { quorum } = board.roll(id);
    const { basis, votes } = {
      basis: board.need(id).quorum_basis,
      votes: quorum.votes,
    };
    return [
      `Toplam ${String(votes)} oydan ${String(quorum.present)} oy ${basis === "share" ? "kendisi ya da vekiliyle " : ""}temsil edilmiştir; gereken en az ${String(quorum.needed)}.`,
      ...(quorum.asksShares
        ? [
            `Toplam ${String(quorum.shares)} arsa payından ${String(quorum.presentShares)} pay temsil edilmiştir.`,
          ]
        : []),
    ];
  };
  outputs.register({
    code: "attendance-roll",
    fileName: (id) => fileOf("attendance-roll", id),
    layouts: { A4: ROLL },
    data: (id, company) => {
      const meeting = board.need(id);
      const isClosed =
        meeting.status === "held" || meeting.status === "no_quorum";
      return {
        company,
        document: heading("attendance-roll", subtitleOf(meeting)),
        where: meeting.place,
        hasUnits: meeting.quorum_basis === "share",
        unitLabel: unitLabel(),
        lines: isClosed ? quorumLines(id) : [],
        signs: signsOf(meeting),
        rows: board
          .roll(id)
          .rows.filter(({ eligible }) => eligible)
          .map((row, index) => ({
            no: index + 1,
            unit: row.unitCode,
            share: row.landShare ?? "",
            name: row.name,
            proxy: row.proxy ?? "",
            here: isClosed && !row.present ? "Gelmedi" : "",
          })),
      };
    },
  });
  outputs.register({
    code: "proxy-form",
    fileName: (id) => fileOf("proxy-form", id),
    layouts: { A4: PROXY },
    data: (id, company) => {
      const meeting = board.need(id);
      if (meeting.quorum_basis === "person")
        throw membershipError(
          "BLOCKED",
          "Bu toplantıda vekille oy kullanılmaz; vekâletname basılmaz."
        );
      return {
        company,
        document: heading("proxy-form", nameOf(meeting)),
        unitLabel: unitLabel(),
        lines: [
          `${whenOf(meeting)} yapılacak ${nameOf(meeting).toLocaleLowerCase("tr")}nda ve çoğunluk sağlanamazsa yapılacak ikinci toplantıda beni temsil etmeye, adıma söz almaya ve oy kullanmaya aşağıda adı yazılı kişiyi vekil ettim.`,
        ],
        signs: ["Vekâlet veren", "Vekil"],
      };
    },
  });
  outputs.register({
    code: "minutes",
    fileName: (id) => fileOf("minutes", id),
    layouts: { A4: MINUTES },
    data: (id, company) => {
      const meeting = board.need(id);
      if (meeting.status !== "held" && meeting.status !== "no_quorum")
        throw membershipError(
          "BLOCKED",
          "Tutanak, hazirun kapatılınca basılır."
        );
      const { rows } = board.resolutions({ ...ALL, meeting: id });
      return {
        company,
        document: heading("minutes", subtitleOf(meeting)),
        lines: [
          `${nameOf(meeting)} ${whenOf(meeting)} ${meeting.round > 1 ? "ikinci kez " : ""}toplanmıştır. Yer: ${meeting.place}.`,
          ...quorumLines(id),
          meeting.status === "held"
            ? "Çoğunluk sağlandığından toplantı açılmış ve gündeme geçilmiştir."
            : "Çoğunluk sağlanamadığından toplantı yapılamamıştır.",
        ],
        agenda: board.agenda(id),
        decisions: decisionsOf(rows, false),
        signs: signsOf(meeting),
      };
    },
    // Kept as it was handed out; one more resolution, or one cancelled, makes another paper.
    frozen: (id) => {
      const { rows } = board.resolutions({ ...ALL, meeting: id });
      return `${String(board.need(id).version)}-${String(rows.length)}-${String(rows.filter(({ cancelledAt }) => cancelledAt !== null).length)}`;
    },
  });
  outputs.register({
    // The record is the organ; `year` the book's year, else all of it.
    code: "resolution-book",
    fileName: (body, { year }) =>
      fileName("resolution-book", bodyName(body as MeetingBody), year),
    layouts: { A4: BOOK },
    data: (record, company, { year }) => {
      const body = MEETING_BODIES.find(({ value }) => value === record)?.value;
      if (body === undefined)
        throw membershipError("INVALID", "Kurulu seçin.", "body");
      const { rows } = board.resolutions({
        ...ALL,
        body,
        year: typeof year === "string" ? year : undefined,
      });
      return {
        company,
        document: heading(
          "resolution-book",
          [bodyName(body as MeetingBody), year].filter(Boolean).join(" · ")
        ),
        decisions: decisionsOf(rows, true),
      };
    },
  });
};

export { registerBoardOutputs };

import { createSequences, createStore } from "@handijitcom/data/sqlite";
import { instantToZonedTime } from "@handijitcom/date";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import type { Evaluation, RecordRef } from "@handijitcom/domain-assessment";
import {
  membershipError,
  OUTPUT_NAMES,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { CertificateKind } from "@handijitcom/engine-membership-courses-and-dues";
import { foldTurkish } from "@handijitcom/tr";

import type { People } from "./people";
import { presenceOf } from "./presence";
import { MEMBERSHIP_TABLE } from "./schema";
import { CONTACT_TYPE } from "./services";
import { fileName } from "./file-name";
import type { MembershipWorld } from "./world";

/** A certificate as a list shows it. */
type Certificate = {
  readonly id: string;
  readonly contact: string;
  readonly name: string;
  readonly kind: string;
  readonly no: string;
  readonly code: string;
  readonly issuedAt: string;
  readonly cancelledAt: string | null;
  readonly cancelReason: string | null;
};

type Certificates = {
  /** Found by the person, the number or the verification code. */
  readonly list: (query: {
    readonly contact?: string | undefined;
    readonly search?: string | undefined;
    readonly limit: number;
    readonly offset: number;
  }) => { readonly rows: readonly Certificate[]; readonly total: number };
  readonly issue: (given: {
    readonly enrollment: string;
    readonly kind: string;
  }) => string;
  readonly cancel: (id: string, reason: string) => void;
};

const PAPER: TemplateDefinition = {
  key: "membership.certificate",
  name: OUTPUT_NAMES["certificate"] as string,
  kind: "certificate",
  paper: "A4-landscape",
  source: `<div class="hd-certificate">
<div class="hd-certificate__company">{{company.name}}</div>
<h1>{{document.title}}</h1>
<div class="hd-certificate__name">{{name}}</div>
{{#each lines as line}}<p>{{line}}</p>{{/each}}
<div class="hd-certificate__foot">
<div>No {{no}}<br>Doğrulama kodu {{code}}<br>{{issuedOn}}</div>
<div class="hd-certificate__sign">Ad, imza, kaşe</div>
</div>
</div>`,
  css: `.hd-certificate { min-height: 165mm; display: flex; flex-direction: column; align-items: center; justify-content: space-between; box-sizing: border-box; padding: 14mm 18mm; border: 0.6mm solid currentColor; text-align: center; }
.hd-certificate h1 { font-size: 30pt; line-height: 1.2; margin: 0; }
.hd-certificate p { font-size: 14pt; line-height: 1.5; margin: 0; }
.hd-certificate__company { font-size: 14pt; font-weight: 600; }
.hd-certificate__name { font-size: 24pt; font-weight: 600; }
.hd-certificate__foot { width: 100%; display: flex; justify-content: space-between; align-items: flex-end; text-align: start; font-size: 10pt; }
.hd-certificate__sign { width: 70mm; padding-top: 2mm; border-top: 0.3mm solid currentColor; text-align: center; }`,
};

const dayText = (day: string): string => day.split("-").reverse().join(".");
/** 2.550 minutes as "42 saat 30 dakika". */
const lengthText = (minutes: number): string =>
  [
    [Math.floor(minutes / 60), "saat"],
    [minutes % 60, "dakika"],
  ]
    .flatMap(([count, unit]) =>
      count === 0 ? [] : [`${String(count)} ${String(unit)}`]
    )
    .join(" ");

/** `assessment`: the papers given at the end, each with its number and a code it is checked by. */
const createCertificates = (
  {
    clock,
    data,
    definition,
    hooks,
    outputs,
    program,
    services: { assessments },
  }: MembershipWorld,
  people: People
): Certificates => {
  const store = createStore(data, MEMBERSHIP_TABLE.certificate);
  const numbers = createSequences(data);
  const one = <Row>(sql: string, ...params: string[]) =>
    data.db.prepare(sql).get(...params) as Row | undefined;
  const need = (id: string): Record<string, unknown> => {
    const row = store.get(id);
    if (row === undefined)
      throw membershipError(
        "NOT_FOUND",
        "Belge bulunamadı; silinmiş olabilir."
      );
    return row;
  };

  /** The last evaluation they passed in a group that has a level, in the days of the enrolment. */
  const passed = (contact: string, from: string, to: string) =>
    assessments.evaluations
      .list({ subject: { type: CONTACT_TYPE, id: contact }, result: "passed" })
      .filter(({ evaluatedOn }) => evaluatedOn >= from && evaluatedOn <= to)
      .flatMap((evaluation: Evaluation) => {
        const level = one<{ name: string }>(
          `SELECT l.name FROM membership_group g JOIN membership_level l ON l.id = g.level_id WHERE g.id = ?`,
          (evaluation.context as RecordRef).id
        );
        return level === undefined ? [] : [{ evaluation, level: level.name }];
      })
      .at(-1);

  /** What the paper says; refused when it would not be true. */
  const wordsOf = (
    enrollment: string,
    { basis }: CertificateKind,
    on: string
  ): { contact: string; lines: readonly string[] } => {
    const row = one<{
      contact: string;
      service: string;
      startsOn: string;
      endsOn: string | null;
      group: string | null;
    }>(
      `SELECT e.contact_id AS contact, s.name AS service, e.starts_on AS startsOn, e.ends_on AS endsOn,
         e.group_id AS "group"
       FROM membership_enrollment e JOIN membership_service s ON s.id = e.service_id
       WHERE e.id = ? AND e.deleted_at IS NULL`,
      enrollment
    );
    if (row === undefined)
      throw membershipError(
        "NOT_FOUND",
        "Kayıt bulunamadı; silinmiş olabilir."
      );
    const { contact, group, service, startsOn } = row;
    const { name } = people.need(contact);
    const until = row.endsOn !== null && row.endsOn < on ? row.endsOn : on;
    const span = `${dayText(startsOn)} – ${dayText(until)} tarihleri arasında`;
    if (basis === "attended") {
      const { came, minutes } = presenceOf(data, contact, {
        from: startsOn,
        to: until,
        group,
      });
      if (came === 0)
        throw membershipError(
          "BLOCKED",
          `${name} bu kayıtla hiç gelmemiş görünüyor; katılım belgesi verilmez.`,
          "enrollment"
        );
      return {
        contact,
        lines: [
          `${span} ${service} programına (${lengthText(minutes)} ders) katılmıştır.`,
        ],
      };
    }
    const best = passed(contact, startsOn, on);
    if (best === undefined)
      throw membershipError(
        "BLOCKED",
        `${name} için bu kayıtta geçtiği bir ${program.lower("level")} yok; belgesi verilmez.`,
        "enrollment"
      );
    const { level, evaluation } = best;
    const score =
      evaluation.wholeScore === null
        ? ""
        : `${String(evaluation.wholeScore)} puanla `;
    return {
      contact,
      lines: [
        `${span} ${service} programına katılmış,`,
        `${level} değerlendirmesini ${score}geçmiştir.`,
      ],
    };
  };

  const list: Certificates["list"] = ({
    contact = null,
    limit,
    offset,
    search = "",
  }) => {
    const from = `membership_certificate f JOIN party_contact c ON c.id = f.contact_id
      WHERE f.deleted_at IS NULL AND (?1 IS NULL OR f.contact_id = ?1)
        AND (?2 = '' OR c.search LIKE '%' || ?2 || '%' OR lower(f.no) LIKE '%' || ?2 || '%' OR f.verify_code = ?2)`;
    const asked = [contact, foldTurkish(search.trim())] as const;
    const { total } = data.db
      .prepare(`SELECT COUNT(*) AS total FROM ${from}`)
      .get(...asked) as { total: number };
    return {
      total,
      rows: data.db
        .prepare(
          `SELECT f.id, f.contact_id AS contact, c.name, f.kind, f.no, f.verify_code AS code,
             f.issued_at AS issuedAt, f.cancelled_at AS cancelledAt, f.cancel_reason AS cancelReason
           FROM ${from} ORDER BY f.issued_at DESC, f.id DESC LIMIT ?3 OFFSET ?4`
        )
        .all(...asked, limit, offset) as Certificate[],
    };
  };

  hooks.inUse.push((type, id) =>
    type === CONTACT_TYPE &&
    list({ contact: id, limit: 1, offset: 0 }).total > 0
      ? "Belge verilmiş kişi silinmez; durumunu “Ayrıldı” yapın."
      : null
  );
  const kindOf = (value: unknown): CertificateKind | undefined =>
    definition.certificateKinds.find((kind) => kind.value === value);
  const valid = (id: string) => {
    const row = need(id);
    if (row["cancelled_at"] !== null)
      throw membershipError("BLOCKED", "İptal edilmiş belge basılmaz.");
    return row;
  };
  outputs.register({
    code: "certificate",
    fileName: (_id, _params, { name, no }) => fileName("certificate", name, no),
    layouts: { "A4-landscape": PAPER },
    title: (_id, _params, { name, no }) =>
      `${OUTPUT_NAMES["certificate"] as string} ${String(no)} · ${String(name)}`,
    data: (id, company) => {
      const row = valid(id);
      const kind = kindOf(row["kind"]) as CertificateKind;
      const issuedOn = instantToZonedTime(
        Date.parse(row["issued_at"] as string)
      ).date;
      const { contact, lines } = wordsOf(
        row["enrollment_id"] as string,
        kind,
        issuedOn
      );
      return {
        company,
        document: { title: kind.label.toLocaleUpperCase("tr"), subtitle: "" },
        name: people.need(contact).name,
        lines,
        no: row["no"],
        code: row["verify_code"],
        issuedOn: dayText(issuedOn),
      };
    },
    // What was handed out does not change with the records.
    frozen: () => true,
    // Asked at every printing, the kept copy's too: a cancelled one is not given again.
    live: (id) => {
      valid(id);
      return {};
    },
  });

  return {
    list,
    issue: ({ enrollment, kind: value }) => {
      const kind = kindOf(value);
      if (kind === undefined)
        throw membershipError("INVALID", "Belgenin türünü seçin.", "kind");
      const { contact } = wordsOf(enrollment, kind, clock.today());
      let code: string;
      // Eight digits nobody can count on to from another paper's.
      do
        code = String(
          10_000_000 +
            ((crypto.getRandomValues(new Uint32Array(1))[0] as number) %
              90_000_000)
        );
      while (store.count({ where: "verify_code = ?", params: [code] }) > 0);
      return store.insert({
        contact_id: contact,
        enrollment_id: enrollment,
        kind: kind.value,
        no: numbers.next(`membership.certificate.${kind.value}`, {
          prefix: kind.prefix,
          width: 5,
        }).text,
        verify_code: code,
        issued_at: clock.now(),
      })["id"] as string;
    },
    cancel: (id, reason) => {
      if (need(id)["cancelled_at"] !== null)
        throw membershipError("WRONG_STATUS", "Bu belge zaten iptal edilmiş.");
      store.link(id, "cancelled_at", clock.now());
      store.link(id, "cancel_reason", reason);
    },
  };
};

export type { Certificates };
export { createCertificates };

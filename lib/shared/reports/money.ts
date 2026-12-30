import type { ReportDefinition } from "@handijitcom/report";

import { DUE } from "../due";
import { PAY_METHODS } from "../payments";
import {
  count,
  COUNTED,
  during,
  labelled,
  lower,
  money,
  MONEY_ITEM,
  MONEY_KIND,
  MONEY_ROWS,
} from "./common";
import type { ReportWords } from "./common";
import { keptOn, lastDay, stoodOn, until, writtenBy } from "./past";

/** What a movement says of itself; one that takes another back, of which. */
const MONEY_TEXT = `CASE WHEN o.id IS NULL THEN COALESCE(t.description, '')
  ELSE 'Geri alındı: ' || COALESCE(o.description, '') END`;

/** What was asked for and what was paid, month by month. */
const chargesAndPayments = (): ReportDefinition => ({
  id: "charges-and-payments",
  group: "billing",
  title: "Borçlandırma ve tahsilat",
  description: "Ay ay yazılan borç, düşülen, tahsil edilen ve iade edilen.",
  keywords: "tahakkuk tahsilat özet aylık",
  // What was taken back (`o`) stays on its own day and is taken off on the day it was (`m`), so that
  // a month gone by keeps what it said; a pair of one day never stood. What stands is added up from
  // the index of days alone, what was taken back is found by its own.
  source: (values) => ({
    sql: `SELECT y.month AS id, y.month || '-01' AS month, y.charged, y.taken_off, y.collected, y.refunded FROM (
      SELECT z.month, SUM(CASE WHEN z.side = 'debit' AND z.kind <> 'refund' THEN z.amount ELSE 0 END) AS charged,
        SUM(CASE WHEN z.side = 'credit' AND z.kind <> 'collection' THEN z.amount ELSE 0 END) AS taken_off,
        SUM(CASE WHEN z.side = 'credit' AND z.kind = 'collection' THEN z.amount ELSE 0 END) AS collected,
        SUM(CASE WHEN z.side = 'debit' AND z.kind = 'refund' THEN z.amount ELSE 0 END) AS refunded
      FROM (SELECT substr(m.date, 1, 7) AS month, m.side AS side, m.kind AS kind, SUM(m.amount) AS amount
        FROM party_movement m
        WHERE m.deleted_at IS NULL AND m.reversal_of IS NULL AND m.reversed_by IS NULL AND m.date <= ?1
        GROUP BY m.date, m.side, m.kind
        UNION ALL
        SELECT substr(v.date, 1, 7), v.side, v.kind, v.amount
        FROM (SELECT o.date, o.side, o.kind, o.amount FROM party_movement m JOIN party_movement o ON o.id = m.reversal_of
            WHERE m.reversal_of IS NOT NULL AND m.date <> o.date
          UNION ALL
          SELECT m.date, o.side, o.kind, -o.amount FROM party_movement m JOIN party_movement o ON o.id = m.reversal_of
            WHERE m.reversal_of IS NOT NULL AND m.date <> o.date) v
        WHERE v.date <= ?1) z
      WHERE z.kind <> 'opening' GROUP BY z.month) y
    WHERE y.charged <> 0 OR y.taken_off <> 0 OR y.collected <> 0 OR y.refunded <> 0`,
    params: [until(values)],
  }),
  rowKey: "id",
  columns: [
    { key: "month", label: "Ay başı", kind: "date", sort: true },
    money("charged", "Borç yazılan"),
    money("taken_off", "Düşülen"),
    money("collected", "Tahsil edilen"),
    money("refunded", "İade edilen"),
  ],
  filters: [
    {
      key: "period",
      label: "Tarih",
      type: "dateRange",
      column: "month",
      default: "last365",
    },
  ],
  sort: { key: "month", direction: "desc" },
});

/** Money taken that closed no debt yet, less what was given back. */
const UNSPENT = "Borca sayılmamış ödeme";
/**
 * An allocation (`x`) counts from the day it was written; one written with its payment (`k`), on the
 * payment's. Of the same hour is of the same day, and most are: the day itself is asked of the rest.
 */
const COUNTS_ON = `CASE WHEN substr(x.created_at, 1, 13) = substr(k.created_at, 1, 13)
    OR report_day(x.created_at) = report_day(k.created_at) THEN k.date
  ELSE MAX(report_day(x.created_at), k.date) END`;
/**
 * What was taken for which item, by the day: a payment stands under no item until a debt takes it,
 * and moves to the debt's on the day it does, so that a day gone by keeps what it said.
 */
const RECEIVED = `SELECT 'taken:' || z.date || z.item, z.date, 'Gelir', z.item, 'Tahsilat', 0, SUM(z.amount), 0 FROM (
    SELECT m.date AS date, '${UNSPENT}' AS item,
      CASE WHEN COALESCE(o.side, m.side) = 'credit' THEN 1 ELSE -1 END * CASE WHEN o.id IS NULL THEN m.amount ELSE -m.amount END AS amount
    FROM party_movement m LEFT JOIN party_movement o ON o.id = m.reversal_of
    WHERE m.deleted_at IS NULL AND COALESCE(o.side, m.side) || COALESCE(o.kind, m.kind) IN ('creditcollection', 'debitrefund')
    UNION ALL
    SELECT q.date, CASE s.value WHEN 1 THEN q.item ELSE '${UNSPENT}' END, s.value * q.amount FROM (
    SELECT ${COUNTS_ON} AS date, COALESCE(i.name, CASE d.kind WHEN 'opening' THEN 'Önceki borç' ELSE 'Diğer' END) AS item,
      SUM(CASE WHEN x.reversal_of IS NULL THEN x.amount ELSE -x.amount END) AS amount
    FROM party_allocation x JOIN party_movement k ON k.id = x.credit_id AND k.kind = 'collection'
      JOIN party_movement d ON d.id = x.debit_id AND d.kind <> 'refund'
      LEFT JOIN billingschedule_accrual r ON r.party_movement_id = d.id
      LEFT JOIN billingschedule_revenue_item i ON i.id = r.revenue_item_id
    WHERE x.deleted_at IS NULL GROUP BY 1, 2) q, json_each('[1,-1]') s) z
  GROUP BY z.date, z.item HAVING SUM(z.amount) <> 0`;

/** What was asked and taken for which item and what money was spent on; money put in or taken out by hand is neither. */
const incomeAndExpense = ({ term }: ReportWords): ReportDefinition => ({
  id: "income-and-expense",
  group: "treasury",
  title: "Gelir ve gider",
  description:
    "Kalem kalem yazılan borç, alınan ödeme ve ödenen gider; geri alınan, geri alındığı gün düşülür.",
  keywords: "kâr zarar kalem gider gelir tahsilat",
  source: `SELECT r.id AS id, r.date AS date, 'Gelir' AS side, COALESCE(i.name, 'Diğer') AS item,
      CASE WHEN r.reversal_of IS NULL THEN COALESCE(r.description, '')
        ELSE 'Geri alındı: ' || COALESCE(x.description, '') END AS description,
      CASE r.side WHEN 'debit' THEN r.amount ELSE -r.amount END AS income,
      0 AS received, 0 AS expense
    FROM billingschedule_accrual r LEFT JOIN billingschedule_revenue_item i ON i.id = r.revenue_item_id
      LEFT JOIN billingschedule_accrual x ON x.id = COALESCE(r.reversal_of, r.reversed_by)
    WHERE r.deleted_at IS NULL AND x.date IS NOT r.date
    UNION ALL
    ${RECEIVED}
    UNION ALL
    SELECT t.id, t.date, CASE ${MONEY_KIND} WHEN 'income' THEN 'Gelir' ELSE 'Gider' END, COALESCE(g.name, 'Diğer'),
      ${MONEY_TEXT}, CASE ${MONEY_KIND} WHEN 'income' THEN t.amount ELSE 0 END,
      CASE ${MONEY_KIND} WHEN 'income' THEN t.amount ELSE 0 END,
      CASE ${MONEY_KIND} WHEN 'expense' THEN -t.amount ELSE 0 END
    FROM ${MONEY_ROWS} LEFT JOIN treasury_category g ON g.id = ${MONEY_ITEM}
    WHERE ${MONEY_KIND} IN ('income', 'expense') AND ${MONEY_ITEM} IS NOT NULL AND ${COUNTED}`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "side", label: "Gelir ya da gider", kind: "text" },
    { key: "item", label: term("revenueItem"), kind: "text" },
    { key: "description", label: "Açıklama", kind: "text" },
    money("income", "Yazılan"),
    money("received", "Alınan"),
    money("expense", "Gider"),
  ],
  filters: [during()],
  groupings: [{ key: "item", label: "Kaleme göre", columns: ["side", "item"] }],
  defaultGrouping: "item",
  sort: { key: "date", direction: "desc" },
});

/** Every payment with its receipt. */
const payments = (): ReportDefinition => ({
  id: "payments",
  group: "billing",
  title: "Tahsilatlar",
  description:
    "Alınan ödemeler, makbuz numarası ve ödeme türüyle; geri alınan, geri alındığı gün düşülür.",
  keywords: "makbuz ödeme nakit kart havale",
  source: `SELECT t.id AS id, t.date AS date, COALESCE(o.number, t.number, '') AS number,
      COALESCE(o.party_name, t.party_name, '') AS name, ${labelled("COALESCE(o.method, t.method)", PAY_METHODS)} AS method,
      a.name AS account, ${MONEY_TEXT} AS description, t.amount AS amount
    FROM ${MONEY_ROWS} JOIN treasury_account a ON a.id = t.account_id
    WHERE ${MONEY_KIND} = 'collection' AND ${COUNTED}`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true },
    { key: "number", label: "Makbuz no", kind: "code" },
    { key: "name", label: "Ödeyen", kind: "text" },
    { key: "method", label: "Ödeme türü", kind: "text" },
    { key: "account", label: "Kasa ya da banka", kind: "text" },
    { key: "description", label: "Açıklama", kind: "text" },
    money("amount", "Tutar"),
  ],
  filters: [during()],
  groupings: [
    { key: "method", label: "Ödeme türüne göre", columns: ["method"] },
    { key: "account", label: "Kasa ve bankaya göre", columns: ["account"] },
  ],
  sort: { key: "date", direction: "desc" },
});

/** Discounts given, by their rule. */
/** Its day is the enrolment's: a discount given or changed later is of no day before that. */
const discounts = ({ term, today }: ReportWords): ReportDefinition => ({
  id: "discounts",
  group: "enrollment",
  title: `${term("discount.plural")}`,
  description: "Kime, hangi kayıtta, hangi indirim yapıldı.",
  keywords: "kardeş erken kayıt peşin burs",
  source: (values) => ({
    sql: `SELECT p.id AS id, e.starts_on AS date, c.name AS name, c.name_sort AS name_sort,
      e.enrollment_no AS number, s.name AS service, p.rule_name AS discount, p.amount AS amount
    FROM promotion_applied p JOIN membership_enrollment e ON e.id = p.subject_id AND ${stoodOn("?1", "e.created_at", "e.deleted_at")}
      LEFT JOIN promotion_applied w ON w.id = p.reversed_by
      JOIN party_contact c ON c.id = ${keptOn("?1", "contact_id")} JOIN membership_service s ON s.id = e.service_id
    WHERE p.subject_type = 'membership.enrollment' AND p.deleted_at IS NULL AND p.amount > 0
      AND p.reverses IS NULL AND ${stoodOn("?1", "p.created_at", "w.created_at")}
      AND (${writtenBy("p.created_at", "?1")} OR NOT ${writtenBy("e.created_at", "?1")})`,
    params: [lastDay(values, today())],
  }),
  rowKey: "id",
  columns: [
    { key: "date", label: "Başlangıç", kind: "date", sort: true },
    { key: "name", label: term("person"), kind: "text", sort: "name_sort" },
    { key: "number", label: "Kayıt no", kind: "code" },
    { key: "service", label: term("service"), kind: "text" },
    { key: "discount", label: term("discount"), kind: "text" },
    money("amount", "Tutar"),
  ],
  filters: [during("date", "Başlangıç")],
  groupings: [
    { key: "discount", label: "İndirime göre", columns: ["discount"] },
  ],
  sort: { key: "date", direction: "desc" },
});

/** A line of the meals not eaten; one corrected after somebody left moves it either way. */
const IS_REFUND =
  "(r.purpose = 'attendance_refund' OR r.source_type = 'membership.meal_refund')";

/** The meals not eaten and the half days come, as they were settled, with what was corrected since. */
const attendanceMoney = ({ term }: ReportWords): ReportDefinition => ({
  id: "attendance-money",
  group: "attendance",
  title: `${term("dayRefund")} ve ${lower(term("dayCharge"))}`,
  description: "Gelinmeyen günlerin iadesi, gelinen günlerin ek ücreti.",
  keywords: `${lower(term("dayRefund"))} ${lower(term("dayCharge"))} devamsızlık`,
  source: `SELECT r.id AS id, r.period || '-01' AS month, c.name AS name, c.name_sort AS name_sort,
      s.name AS service, COALESCE(r.description, '') AS description,
      CASE WHEN ${IS_REFUND} THEN CASE r.side WHEN 'credit' THEN r.amount ELSE -r.amount END ELSE 0 END AS refunded,
      CASE WHEN ${IS_REFUND} THEN 0 ELSE CASE r.side WHEN 'debit' THEN r.amount ELSE -r.amount END END AS charged
    FROM billingschedule_accrual r JOIN membership_enrollment e ON e.id = r.source_id
      JOIN party_contact c ON c.id = e.contact_id JOIN membership_service s ON s.id = e.service_id
    WHERE (r.purpose IN ('attendance_refund', 'attendance_charge')
        OR r.source_type IN ('membership.meal_refund', 'membership.half_day')) AND r.deleted_at IS NULL
      AND r.reversal_of IS NULL AND r.reversed_by IS NULL`,
  rowKey: "id",
  columns: [
    { key: "month", label: "Ay başı", kind: "date", sort: true },
    { key: "name", label: term("person"), kind: "text", sort: "name_sort" },
    { key: "service", label: term("service"), kind: "text" },
    { key: "description", label: "Açıklama", kind: "text" },
    money("refunded", "İade"),
    money("charged", "Ücret"),
  ],
  filters: [
    {
      key: "period",
      label: "Ay",
      type: "dateRange",
      column: "month",
      default: "last90",
    },
  ],
  sort: { key: "month", direction: "desc" },
});

/** Each place with what it owes and how much of it is late compensation. */
const unitDebts = ({ term, today }: ReportWords): ReportDefinition => ({
  id: "unit-debts",
  group: "party",
  title: `${term("apartment")} bazında borç ve gecikme`,
  description: `Her ${lower(term("apartment"))} için açık borcun tamamı, gecikmiş kısmı ve ${lower(term("lateFee"))}.`,
  keywords: `${lower(term("apartment"))} aidat ${lower(term("lateFee"))}`,
  source: () => ({
    sql: `SELECT u.id AS id, u.code AS code, u.code_key AS code_key,
        GROUP_CONCAT(DISTINCT c.name) AS holder, COUNT(DISTINCT o.movement_id) AS lines,
        SUM(${DUE.open}) AS owed, SUM(CASE WHEN ${DUE.day} < ?1 THEN ${DUE.open} ELSE 0 END) AS overdue,
        SUM(CASE WHEN h.id IS NOT NULL THEN ${DUE.open} ELSE 0 END) AS late,
        MIN(CASE WHEN ${DUE.open} > 0 THEN ${DUE.day} END) AS oldest
      FROM ${DUE.from} JOIN party_account a ON a.id = o.account_id AND a.kind = 'unit'
        JOIN asset_object u ON u.id = (SELECT w.object_id FROM asset_ownership w WHERE w.party_id = a.id
          AND w.deleted_at IS NULL ORDER BY w.from_date DESC, w.id LIMIT 1)
        JOIN party_contact c ON c.id = a.contact_id
        LEFT JOIN billingschedule_accrual r ON r.party_movement_id = o.movement_id
        LEFT JOIN billingschedule_charge h ON h.accrual_id = r.id AND h.kind = 'late'
      WHERE o.side = 'debit'
      GROUP BY u.id`,
    params: [today()],
  }),
  rowKey: "id",
  columns: [
    { key: "code", label: term("apartment"), kind: "text", sort: "code_key" },
    { key: "holder", label: "Borçlu", kind: "text" },
    count("lines", "Açık satır"),
    money("owed", "Borç"),
    money("overdue", "Gecikmiş"),
    money("late", term("lateFee")),
    { key: "oldest", label: "En eski vade", kind: "date", sort: true },
  ],
  sort: { key: "overdue", direction: "desc" },
});

export {
  attendanceMoney,
  chargesAndPayments,
  discounts,
  incomeAndExpense,
  payments,
  unitDebts,
};

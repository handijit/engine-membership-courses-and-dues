import { defineRecord } from "@handijitcom/engine-kit";

const MATCH_STATUSES = Object.freeze([
  { value: "planned", label: "Yaklaşan" },
  { value: "played", label: "Oynandı" },
  { value: "cancelled", label: "İptal" },
] as const);

/** What one is in a match's squad. */
const SQUAD_ROLES = Object.freeze([
  { value: "squad", label: "Kadro" },
  { value: "reserve", label: "Yedek" },
  { value: "staff", label: "Görevli" },
] as const);
type SquadRole = (typeof SQUAD_ROLES)[number]["value"];

/** What one who was asked said. */
const ANSWERS = Object.freeze([
  { value: "yes", label: "Geliyor" },
  { value: "maybe", label: "Belli değil" },
  { value: "no", label: "Gelmiyor" },
] as const);
type Answer = (typeof ANSWERS)[number]["value"];

/**
 * What was spent on the matches, as SQL: a cost is as good as the money that left the till, so
 * one taken back there no longer counts here.
 */
const MATCH_COSTS = `SELECT e.id, e.match_id, e.item, ABS(m.amount) AS amount, m.id AS movement, m.date, a.name AS account
  FROM membership_match_expense e JOIN treasury_movement m ON m.id = e.treasury_movement_id
    JOIN treasury_account a ON a.id = m.account_id
  WHERE e.deleted_at IS NULL AND m.reversed_by IS NULL
    AND NOT EXISTS (SELECT 1 FROM treasury_movement k WHERE k.kind = 'adjustment'
      AND k.document_ref_type = 'treasury.movement' AND k.document_ref_id = m.id)`;

/** Maç (`match.match`): against whom, when, where and what it may cost. */
const MATCH = defineRecord({
  id: "match",
  module: "match",
  class: "main",
  channel: "match.match",
  terms: { one: "match", many: "match.plural" },
  fields: {
    opponent: {
      kind: "text",
      label: "Rakip",
      required: true,
      search: true,
      maxLength: 120,
    },
    group: {
      kind: "ref",
      label: { term: "group" },
      record: "group",
      display: "name",
      table: "membership_group",
    },
    date: { kind: "date", label: "Tarih", required: true },
    time: { kind: "time-of-day", label: "Saat", required: true },
    venue: { kind: "text", label: "Yer", search: true, maxLength: 120 },
    away: { kind: "boolean", label: "Deplasman", default: false },
    budget: { kind: "number", label: "Bütçe", scale: "kurus", min: 0 },
    status: {
      kind: "choice",
      label: "Durum",
      required: true,
      default: "planned",
      options: MATCH_STATUSES,
    },
    result: {
      kind: "text",
      label: "Sonuç",
      maxLength: 60,
      help: "Örneğin 3-1.",
    },
    squad_count: { kind: "integer", label: "Kadro", readOnly: true },
    spent: {
      kind: "number",
      label: "Harcanan",
      scale: "kurus",
      readOnly: true,
    },
  },
  title: "opponent",
  list: {
    columns: [
      { field: "date" },
      { field: "opponent", sortable: false },
      { field: "group", sortable: false },
      { field: "venue", sortable: false },
      { field: "budget", sortable: false },
      { field: "spent", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "group", label: { term: "group" }, field: "group", kind: "ref" },
    ],
  },
  import: false,
  export: {
    columns: [
      "date",
      "time",
      "opponent",
      "group",
      "venue",
      "away",
      "budget",
      "spent",
      "status",
      "result",
    ],
  },
  print: false,
});

export type { Answer, SquadRole };
export { ANSWERS, MATCH, MATCH_COSTS, MATCH_STATUSES, SQUAD_ROLES };

import {
  DOCUMENT_CHOICE_CHANNELS,
  documentChoiceOps,
} from "@handijitcom/doc-template/sqlite";
import {
  operation,
  operationTable,
  settingsOps,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  DOCUMENT_KIND,
  membershipError,
  RECEIPT_ROLL,
  SETUP_KIND,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { SetupKind } from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import { nothing } from "../input";
import { installPresets } from "../presets";
import type { MembershipWorld } from "../world";

/** A message text of Ayarlar › Mesaj metinleri: never empty. */
const messageText = z
  .string()
  .trim()
  .min(1, "Mesaj metni boş kalmaz.")
  .max(4000);

const SCHEMAS: Readonly<Record<string, z.ZodType>> = {
  "entitlement.low_threshold": z.number().int().min(0).max(1000),
  "attendance.unclosed_alert_min": z.number().int().min(0).max(1440),
  "attendance.absence_threshold": z.number().int().min(1).max(365),
  "waitlist.offer_min": z.number().int().min(1).max(43_200),
  "gate.repeat_sec": z.number().int().min(0).max(86_400),
  "gate.debt_block": z.boolean(),
  "leads.stage_alert_days": z.number().int().min(1).max(365),
  "handover.late_min": z.number().int().min(1).max(1440),
  "exams.drop_net": z.number().int().min(1).max(400),
  "exams.study_miss_pct": z.number().int().min(1).max(100),
  "board.organ_members": z.number().int().min(1).max(200),
  // Chosen once, at the first start (`core.setup.apply`).
  [RECEIPT_ROLL]: z.boolean(),
  [SETUP_KIND]: z.never("Kurulum türü sonradan değişmez."),
};

/** The rule of a setting's value, by its key; a setting without one keeps any JSON value. */
const schemaOf = (key: string): z.ZodType | undefined =>
  key.startsWith("messaging.text.") ? messageText : SCHEMAS[key];

const outputItem = z.object({
  output: z.string(),
  record: z.string(),
  layout: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

const outputItems = z.object({ items: z.array(outputItem).min(1) });

/** The papers a receipt printer's 80 mm roll takes, and their layout on it. */
const ROLLED: readonly string[] = ["payment", "cash-close"];
const ROLL_LAYOUT = "receipt-80";

/** `core`: the settings, the kind of business, the value lists and the outputs main asks for. */
const coreModule = (world: MembershipWorld): OperationTable => {
  const {
    bridge,
    definition,
    hooks,
    lists,
    operations,
    outputs,
    program,
    settings,
    takeBack,
    undo,
  } = world;
  const choices = documentChoiceOps(outputs);
  /** The receipt and the day end's report go to the paper chosen in Ayarlar › Cihazlar. */
  const onItsPaper = (item: z.infer<typeof outputItem>) =>
    item.layout === undefined &&
    ROLLED.includes(item.output) &&
    settings.read(RECEIPT_ROLL) === true
      ? { ...item, layout: ROLL_LAYOUT }
      : item;
  return {
    ...bridge(DOCUMENT_KIND.id, lists.record("document_kind")),
    ...settingsOps(operations, {
      settings,
      schemaOf,
      // Offered in Ayarlar › Firma, written by nobody but the user.
      bankAccounts: () =>
        world.data.db
          .prepare(
            `SELECT COALESCE(NULLIF(bank_name, ''), name) AS bank, iban FROM treasury_account
             WHERE kind = 'bank' AND is_active = 1 AND deleted_at IS NULL AND COALESCE(iban, '') <> '' ORDER BY created_at, id`
          )
          .all() as { bank: string; iban: string }[],
    }),
    ...operationTable(operations, "core", {
      // The words of the kind chosen: they are read when asked, not when the file opened.
      "core.terms.get": operation({
        input: nothing,
        run: () => program.face().terms,
      }),
      "core.setup.apply": operation({
        input: z.object({ kind: z.string() }),
        write: true,
        run: ({ kind }) => {
          const chosen = definition.setup?.kinds.find(
            ({ value }) => value === kind
          );
          if (chosen === undefined)
            throw membershipError("INVALID", "Bir seçenek seçin.", "kind");
          if (settings.read(SETUP_KIND) !== null)
            throw membershipError(
              "WRONG_STATUS",
              "Kurulum türü seçilmiş; sonradan değişmez."
            );
          settings.save(SETUP_KIND, (chosen as SetupKind).value);
          program.become(kind);
          installPresets(world);
          return { kind, start: program.face().start };
        },
      }),
      // The last change when it can be taken back, else nothing: a screen then offers no "Geri al"; `step` is what `core.undo` is asked with.
      "core.undo.peek": operation({
        input: nothing,
        run: () => {
          const last = undo.peek();
          return last === null || !takeBack.isOpen(last)
            ? null
            : { step: last.to, label: last.label };
        },
      }),
      "core.undo": operation({
        input: z.object({ step: z.number().int() }),
        write: true,
        run: ({ step }) => {
          const last = undo.peek();
          // Another change came after the one the message names: taking that back would surprise.
          if (last?.to !== step)
            throw membershipError(
              "WRONG_STATUS",
              "Ardından başka bir değişiklik yapıldı; bu değişiklik artık geri alınmaz."
            );
          const tables = takeBack.tablesOf(last);
          undo.undo();
          for (const refresh of hooks.undone) refresh(tables);
          return { label: last.label };
        },
      }),
      // Ayarlar › Belge seçenekleri (ORTAK §15), over every document of the engine and the sector.
      [DOCUMENT_CHOICE_CHANNELS.get]: operation({
        input: z.unknown(),
        run: choices.get,
      }),
      [DOCUMENT_CHOICE_CHANNELS.save]: operation({
        input: z.unknown(),
        undo: "Belge seçenekleri değişti",
        run: choices.save,
      }),
      // A document only looked at follows its record; `outputs.keep` keeps the one handed out.
      "outputs.render": operation({
        input: outputItem,
        run: (item) => outputs.render(onItsPaper(item), { keep: false }),
      }),
      "outputs.merge": operation({
        input: outputItems,
        run: ({ items }) =>
          outputs.merge(items.map(onItsPaper), { keep: false }),
      }),
      // Printed or saved as a PDF: that is when a contract or a certificate is issued (ORTAK §15).
      "outputs.keep": operation({
        input: outputItems,
        write: true,
        run: ({ items }) => {
          outputs.merge(items.map(onItsPaper));
        },
      }),
      "outputs.excel": operation({ input: outputItem, run: outputs.excel }),
    }),
  };
};

export { coreModule };

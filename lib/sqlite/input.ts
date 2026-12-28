import { z } from "zod";

/** The operations' inputs: a record's id, a day, an amount in kuruş. */
const id = z.string().min(1, "Seçin.");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih yazın.");
const kurus = z
  .number()
  .int()
  .min(1, "Tutar sıfırdan büyük olmalı.")
  .max(100_000_000_000);
/** An operation that asks for nothing. */
const nothing = z.object({}).optional();
/** Why something is taken back or ended: never demanded, and said to be missing where it is. */
const reason = z
  .string()
  .trim()
  .max(300)
  .default("")
  .transform((text) => (text === "" ? "Neden yazılmadı" : text));

/** The questions the user said yes to: a till that holds less than leaves it, a count far off. */
const accept = z
  .array(z.enum(["insufficient_balance", "large_difference"]))
  .default([]);

type Accepted = z.infer<typeof accept>[number];

export type { Accepted };
export { accept, day, id, kurus, nothing, reason };

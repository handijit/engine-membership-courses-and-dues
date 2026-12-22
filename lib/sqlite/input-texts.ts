import { z } from "zod";

const written = (value: unknown): string =>
  Number(value).toLocaleString("tr-TR");

/**
 * What a field says when its schema has no words of its own; zod's own are English. The user
 * reads it under the field.
 */
const inputText: z.core.$ZodErrorMap = (issue) => {
  const { input } = issue;
  if (input === undefined || input === null || input === "")
    return "Bu alanı doldurun.";
  if (issue.code === "too_big")
    return issue.origin === "string"
      ? `En çok ${written(issue.maximum)} karakter yazın.`
      : issue.origin === "array"
        ? `En çok ${written(issue.maximum)} satır seçin.`
        : `En çok ${written(issue.maximum)} olabilir.`;
  if (issue.code === "too_small")
    return issue.origin === "array"
      ? `En az ${written(issue.minimum)} satır seçin.`
      : `En az ${written(issue.minimum)} olmalı.`;
  return "Geçerli bir değer girin.";
};

/** Puts the Turkish words in place; the data process runs it before its first operation. */
const useTurkishInputTexts = (): void => {
  z.config({ customError: inputText });
};

export { inputText, useTurkishInputTexts };

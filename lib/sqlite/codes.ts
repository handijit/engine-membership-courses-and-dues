type Coded = { readonly code: string; readonly label: string };

/**
 * The codes of rows typed by their names alone: one renamed or moved is the one it was, so what was
 * written under it is still read; a new one takes the next number.
 */
const codesOf = (
  before: readonly Coded[],
  rows: readonly { readonly label: string }[],
  prefix: string
): readonly string[] => {
  const named = rows.map(
    ({ label }) => before.find((each) => each.label === label)?.code
  );
  const kept = rows.map((_, index) => {
    const inPlace = before[index]?.code;
    return (
      named[index] ??
      (inPlace === undefined || named.includes(inPlace) ? null : inPlace)
    );
  });
  let last = Math.max(
    0,
    ...before.map(({ code }) => Number(code.replace(/\D/g, "")))
  );
  return kept.map((code) => code ?? `${prefix}${String((last += 1))}`);
};

export { codesOf };

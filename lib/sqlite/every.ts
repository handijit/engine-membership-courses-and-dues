/** One page of what a package lists, and how much there is in all. */
type Part<Item> = { readonly rows: readonly Item[]; readonly total: number };

/** Every row of a list that a package answers a page at a time, in its order. */
const everyRow = <Item>(
  limit: number,
  read: (page: {
    readonly limit: number;
    readonly offset: number;
  }) => Part<Item>
): readonly Item[] => {
  const rows: Item[] = [];
  let part: Part<Item>;
  do {
    part = read({ limit, offset: rows.length });
    rows.push(...part.rows);
  } while (part.rows.length > 0 && rows.length < part.total);
  return rows;
};

/** Rows by a key of theirs, each group in the rows' own order. */
const groupedBy = <Row>(
  rows: readonly Row[],
  keyOf: (row: Row) => string
): ReadonlyMap<string, readonly Row[]> => {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [row]);
    else group.push(row);
  }
  return groups;
};

export { everyRow, groupedBy };

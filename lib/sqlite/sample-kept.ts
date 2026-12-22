import type { DataContext } from "@handijitcom/data/sqlite";
import type { moduleTables } from "@handijitcom/engine-kit/sqlite";

/** The classes whose rows are worked out from others: they hold on to nothing. */
const WORKED_OUT = new Set(["auxiliary", "derived"]);

/**
 * Takes the sample's mark off every row that a row of the business's own needs: the till its money
 * went into, the group its student joined, the service it sold. What the business built on stays
 * when the sample goes, and so does what that stands on in turn.
 */
const keepWhatIsUsed = (
  { db }: DataContext,
  registry: ReturnType<typeof moduleTables>
): void => {
  const releases = registry
    .list()
    // A table of more keys is never marked, so its rows do not say whose they are.
    .filter(({ class: kind, key }) => key.length === 1 && !WORKED_OUT.has(kind))
    .flatMap(({ key: [own], name: child }) =>
      (
        db
          .prepare(
            `SELECT "from" AS "column", "table" AS parent, "to" AS key FROM pragma_foreign_key_list(?)`
          )
          .all(child) as { column: string; parent: string; key: string }[]
      ).map(({ column, key, parent }) =>
        db.prepare(
          `DELETE FROM data_sample WHERE table_name = '${parent}' AND row_id IN (
             SELECT p."${key}" FROM "${child}" c JOIN "${parent}" p ON p."${key}" = c."${column}"
              WHERE NOT EXISTS (SELECT 1 FROM data_sample s WHERE s.table_name = '${child}' AND s.row_id = c."${own as string}"))`
        )
      )
    );
  while (
    releases.reduce((sum, release) => sum + Number(release.run().changes), 0) >
    0
  );
};

export { keepWhatIsUsed };

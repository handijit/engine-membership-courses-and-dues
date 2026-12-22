import {
  CONTACT,
  EMPLOYEE,
  GROUP,
  SERVICE,
  UNIT,
} from "@handijitcom/engine-membership-courses-and-dues";
import type { RecordServiceRow } from "@handijitcom/engine-kit";
import { firstRunOps, searchOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SearchSource,
} from "@handijitcom/engine-kit/sqlite";
import { formatPhone } from "@handijitcom/tr";

import type { People } from "../people";
import type { MembershipWorld } from "../world";

/** The records a business writes itself; what a new file starts with does not make it one in use. */
const WRITTEN = [CONTACT, UNIT, SERVICE, GROUP, EMPLOYEE] as const;

/** `shell`: the first start and the search in the top bar. */
const shellModule = (
  world: MembershipWorld,
  people: People
): OperationTable => {
  const { data, operations, program, settings } = world;
  const find = (record: string, search: string, limit: number) =>
    world.record(record).list({
      search,
      filters: {},
      sort: { field: "name", direction: "asc" },
      offset: 0,
      limit,
    });
  const source = (
    record: { readonly id: string; readonly module: string },
    hit: (row: RecordServiceRow) => { title: string; subtitle: string }
  ): SearchSource => ({
    module: record.module,
    find: (text, limit) =>
      find(record.id, text, limit).rows.map((row) => ({
        kind: record.id,
        id: row.id,
        ...hit(row),
      })),
  });
  const personHit = (row: RecordServiceRow) => ({
    title: row["name"] as string,
    subtitle: [
      ...(row["role"] === null
        ? []
        : [program.term(`role.${String(row["role"])}`)]),
      formatPhone(row["phone"]),
    ]
      .filter(Boolean)
      .join(" · "),
  });
  return {
    ...firstRunOps(operations, {
      data,
      settings,
      hasRecords: () =>
        WRITTEN.some((record) => find(record.id, "", 1).total > 0),
    }),
    ...searchOps(operations, {
      sources: [
        source(CONTACT, personHit),
        source(UNIT, (row) => ({
          title: row["path"] as string,
          subtitle: ((row["occupant"] ?? row["owner"]) as string | null) ?? "",
        })),
        source(GROUP, (row) => ({
          title: row["name"] as string,
          subtitle: `${String(row["members"])} kişi`,
        })),
      ],
      // A card read on any screen opens whose it is.
      scan: [
        {
          module: CONTACT.module,
          find: (code) => {
            const person = people.byCard(code);
            return person === null
              ? null
              : {
                  kind: CONTACT.id,
                  id: person,
                  ...personHit(
                    world.record(CONTACT.id).get(person) as RecordServiceRow
                  ),
                };
          },
        },
      ],
    }),
  };
};

export { shellModule };

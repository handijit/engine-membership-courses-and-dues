import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { REPORT_TEMPLATE } from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import type { Assessments } from "../assessment";
import type { Certificates } from "../certificates";
import { id } from "../input";
import type { Levels } from "../levels";
import type { MembershipWorld } from "../world";

const page = z.object({
  contact: id.optional(),
  search: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(500).default(100),
  offset: z.number().int().min(0).default(0),
});
const place = z.object({ group: id, period: id });

/** `assessment`: the marks and the cards, the next level, and the certificates. */
const assessmentModule = (
  { bridge, operations }: MembershipWorld,
  {
    assessments,
    certificates,
    levels,
  }: {
    readonly assessments: Assessments;
    readonly certificates: Certificates;
    readonly levels: Levels;
  }
): OperationTable => ({
  ...bridge(REPORT_TEMPLATE.id, assessments.template),
  ...operationTable(operations, "assessment", {
    "assessment.sheet": operation({
      input: z.object({
        template: id.optional(),
        group: id.optional(),
        period: id.optional(),
      }),
      run: assessments.sheet,
    }),
    "assessment.enter": operation({
      input: place.extend({
        template: id,
        rows: z
          .array(
            z.object({
              contact: id,
              version: z.number().int().min(1).nullable().default(null),
              scores: z
                .record(z.string(), z.number().int().nullable())
                .default({}),
              result: z
                .enum(["passed", "failed", "absent"])
                .nullable()
                .optional(),
              comment: z.string().trim().max(2000).optional(),
            })
          )
          .min(1, "Yazılan bir not yok.")
          .max(500),
      }),
      undo: "Not girişi",
      run: (given) => {
        assessments.enter(given);
        return assessments.sheet(given);
      },
    }),
    "assessment.cards": operation({ input: page, run: assessments.cards }),
    "assessment.person": operation({
      input: z.object({ contact: id }),
      run: ({ contact }) => ({
        level: levels.of(contact),
        cards: assessments.cards({ contact, limit: 500, offset: 0 }).rows,
        certificates: certificates.list({ contact, limit: 500, offset: 0 })
          .rows,
      }),
    }),
    "assessment.levels.propose": operation({
      input: place,
      run: ({ group, period }) => levels.propose(group, period),
    }),
    "assessment.levels.move": operation({
      input: place.extend({
        contacts: z.array(id).min(1, "En az bir kişi seçin.").max(500),
      }),
      write: true,
      run: levels.move,
    }),
    "assessment.levels.reverse": operation({
      input: z.object({ moves: z.array(id).min(1).max(500) }),
      write: true,
      run: ({ moves }) => {
        levels.takeBack(moves);
      },
    }),
    "assessment.certificates": operation({
      input: page,
      run: certificates.list,
    }),
    // Given to a person: it is not taken back but cancelled, with the reason.
    "assessment.certificate.issue": operation({
      input: z.object({ enrollment: id, kind: z.string().max(40) }),
      write: true,
      run: (given) => ({ id: certificates.issue(given) }),
    }),
    "assessment.certificate.cancel": operation({
      input: z.object({
        id,
        reason: z.string().trim().min(1, "Nedenini yazın.").max(300),
      }),
      write: true,
      run: ({ id: certificate, reason }) => {
        certificates.cancel(certificate, reason);
      },
    }),
  }),
});

export { assessmentModule };

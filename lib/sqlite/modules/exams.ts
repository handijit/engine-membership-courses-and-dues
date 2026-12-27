import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { EXAM } from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import type { Exams } from "../exams";
import { day, id } from "../input";
import type { MembershipWorld } from "../world";

const version = z.number().int().min(1);
const many = z.number().int().min(0).max(400);
const file = z.object({
  exam: id,
  rows: z
    .array(
      z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])).max(500)
    )
    .max(5100, "Dosyada 5.000 satırdan çok var."),
  mapping: z.record(z.string(), z.number().int().min(0).nullable()).optional(),
  decisions: z
    .array(
      z.object({
        index: z.number().int().min(0),
        contact: id.optional(),
        booklet: z.string().max(8).optional(),
      })
    )
    .max(5000)
    .optional(),
});

/** `exams`: the mock exams, their results and what the results say to do. */
const examsModule = (
  { bridge, operations }: MembershipWorld,
  exams: Exams
): OperationTable => ({
  ...bridge(EXAM.id, exams.record),
  ...operationTable(operations, "exams", {
    "exams.questions": operation({
      input: z.object({ exam: id }),
      run: ({ exam }) => exams.questions(exam),
    }),
    "exams.questions.save": operation({
      input: z.object({
        exam: id,
        version,
        changes: z
          .array(
            z.object({
              index: z.number().int().min(0),
              topic: z.string().trim().min(1).max(200).nullable().optional(),
              isCancelled: z.boolean().optional(),
            })
          )
          .min(1, "Yazılan bir konu yok.")
          .max(400),
      }),
      undo: "Soru konuları",
      run: ({ changes, exam, version: seen }) => {
        exams.ask(exam, seen, changes);
      },
    }),
    "exams.read": operation({ input: file, run: exams.read }),
    "exams.import": operation({
      input: file,
      undo: "Sonuç dosyası",
      run: exams.take,
    }),
    "exams.analysis": operation({
      input: z.object({ exam: id }),
      run: ({ exam }) => exams.analysis(exam),
    }),
    "exams.guidance": operation({
      input: z.object({ exam: id }),
      run: ({ exam }) => exams.guidance(exam),
    }),
    "exams.studyGroups.suggest": operation({
      input: z.object({ exam: id }),
      run: ({ exam }) => exams.suggest(exam),
    }),
    "exams.studyGroups.create": operation({
      input: z.object({
        exam: id,
        groups: z
          .array(
            z.object({
              topic: z.string().trim().min(1).max(500),
              contacts: z
                .array(id)
                .min(1, "Her birinde en az bir kişi olmalı."),
            })
          )
          .min(1, "En az bir konu seçin.")
          .max(100),
      }),
      undo: "Etüt grupları",
      run: exams.study,
    }),
    "exams.result.enter": operation({
      input: z.object({
        exam: id,
        contact: id,
        counts: z.record(z.string(), z.object({ correct: many, wrong: many })),
      }),
      undo: "Deneme sonucu",
      run: exams.enter,
    }),
    "exams.result.remove": operation({
      input: z.object({ id }),
      undo: "Deneme sonucu",
      run: ({ id: result }) => {
        exams.removeResult(result);
      },
    }),
    "exams.person": operation({
      input: z.object({ contact: id }),
      run: ({ contact }) => exams.person(contact),
    }),
    "exams.quickTest.save": operation({
      input: z.object({
        id: id.optional(),
        version: version.optional(),
        contact: id,
        takenOn: day,
        section: z.string().trim().min(1, "Dersi yazın.").max(100),
        topic: z.string().trim().max(200).default(""),
        questions: many.min(1, "Soru sayısını yazın."),
        correct: many,
        wrong: many,
        wrongPerRight: z.number().int().min(0).max(10),
      }),
      undo: "Mini deneme",
      run: exams.saveQuickTest,
    }),
    "exams.quickTest.remove": operation({
      input: z.object({ id, version }),
      undo: "Mini deneme",
      run: ({ id: test, version: seen }) => {
        exams.removeQuickTest(test, seen);
      },
    }),
    "exams.target.save": operation({
      input: z.object({
        contact: id,
        examType: z.string().trim().min(1, "Sınav türünü yazın.").max(40),
        label: z.string().trim().max(200).default(""),
        scoreType: z.string().trim().max(40).default(""),
        net: z.number().int().min(0).max(40_000).nullable(),
      }),
      undo: "Hedef",
      run: exams.saveTarget,
    }),
  }),
});

export { examsModule };

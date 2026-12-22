import { createStore } from "@handijitcom/data/sqlite";
import type { TaskId } from "@handijitcom/domain-reminder";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { day, id } from "../input";
import type { People } from "../people";
import { MEMBERSHIP_TABLE } from "../schema";
import { CONTACT_TYPE } from "../services";
import type { MembershipWorld } from "../world";

const subject = z.object({
  /** What people are invited to: `membership.match`, `membership.meeting`. */
  type: z.string().regex(/^[a-z]+\.[a-z_]+$/),
  id,
});
const change = z.object({
  id,
  version: z.number().int(),
  note: z.string().trim().max(500).optional(),
});

/** `messaging`: whom to write to, the invitations with their answers, the things to do. */
const messagingModule = (
  { clock, data, operations, services: { tasks } }: MembershipWorld,
  people: People
): OperationTable => {
  const invitations = createStore(data, MEMBERSHIP_TABLE.invitation);
  const names = data.db.prepare("SELECT name FROM party_contact WHERE id = ?");
  const nameOfContact = (contact: string): string =>
    (names.get(contact) as { name: string }).name;
  const listed = (about: z.infer<typeof subject>) =>
    data.db
      .prepare(
        `SELECT i.id, i.version, i.contact_id AS contact, c.name, i.invited_at AS invitedAt,
           i.answer, i.answered_at AS answeredAt
         FROM membership_invitation i JOIN party_contact c ON c.id = i.contact_id
         WHERE i.subject_type = ? AND i.subject_id = ? AND i.deleted_at IS NULL ORDER BY c.name_sort, i.id`
      )
      .all(about.type, about.id);
  return operationTable(operations, "messaging", {
    "messaging.recipient": operation({
      input: z.object({ contact: id }),
      run: ({ contact }) => people.recipient(contact),
    }),
    "messaging.invitations": operation({
      input: z.object({ subject }),
      run: ({ subject: about }) => listed(about),
    }),
    "messaging.invite": operation({
      input: z.object({
        subject,
        contacts: z.array(id).min(1, "Davet edilecekleri seçin.").max(2000),
      }),
      undo: "Davet edildi",
      run: ({ subject: about, contacts }) => {
        for (const contact of new Set(contacts)) {
          people.need(contact);
          const isInvited =
            invitations.count({
              where: "subject_type = ? AND subject_id = ? AND contact_id = ?",
              params: [about.type, about.id, contact],
            }) > 0;
          if (!isInvited)
            invitations.insert({
              subject_type: about.type,
              subject_id: about.id,
              contact_id: contact,
              invited_at: clock.now(),
            });
        }
        return listed(about);
      },
    }),
    "messaging.answer": operation({
      input: z.object({
        id,
        version: z.number().int(),
        answer: z.enum(["yes", "no", "maybe"]).nullable(),
      }),
      undo: "Yanıt yazıldı",
      run: ({ id: invitation, version, answer }) => {
        invitations.update(invitation, version, {
          answer,
          answered_at: answer === null ? null : clock.now(),
        });
      },
    }),
    "messaging.task.list": operation({
      input: z.object({
        status: z.enum(["open", "done", "cancelled", "all"]).default("open"),
        contact: id.optional(),
        dueBefore: day.optional(),
        offset: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(200).default(50),
      }),
      run: ({ contact, dueBefore, ...query }) => {
        const page = tasks.listTasks({
          ...query,
          ...(contact === undefined
            ? {}
            : { target: { type: CONTACT_TYPE, id: contact } }),
          ...(dueBefore === undefined ? {} : { dueBefore }),
        });
        return {
          ...page,
          /** `person`: the name of the one it is about. */
          items: page.items.map((task) => ({
            ...task,
            person: task.target === null ? null : nameOfContact(task.target.id),
          })),
        };
      },
    }),
    "messaging.task.add": operation({
      input: z.object({
        title: z.string().trim().min(1, "Yapılacak işi yazın.").max(200),
        dueDate: day.nullable().default(null),
        contact: id.nullable().default(null),
      }),
      undo: "Yeni görev",
      run: ({ title, dueDate, contact }) => {
        if (contact !== null) people.need(contact);
        return tasks.addTask({
          title,
          dueDate,
          target: contact === null ? null : { type: CONTACT_TYPE, id: contact },
        });
      },
    }),
    "messaging.task.complete": operation({
      input: change,
      undo: "Görev yapıldı",
      run: ({ id: task, note, version }) =>
        tasks.completeTask(task as TaskId, version, note),
    }),
    "messaging.task.cancel": operation({
      input: change,
      undo: "Görev iptal edildi",
      run: ({ id: task, note, version }) =>
        tasks.cancelTask(task as TaskId, version, note),
    }),
  });
};

export { messagingModule };

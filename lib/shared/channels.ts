import {
  ENGINE_KIT_INTERNAL_CHANNELS,
  ENGINE_KIT_OPERATIONS,
  engineChannels,
} from "@handijitcom/engine-kit";
import type { ChannelAccess } from "@handijitcom/engine-kit";

import { RECORDS, SERVICE_RECORDS } from "./records";

/** The outputs main asks the data process for, never a page. */
const MEMBERSHIP_OUTPUT_CHANNELS = Object.freeze([
  "outputs.render",
  "outputs.merge",
  "outputs.excel",
] as const);

/** The hand-written operations (engine document section 5.2), each with its access. */
const MEMBERSHIP_OPERATIONS: Readonly<Record<string, ChannelAccess>> =
  Object.freeze({
    "core.setup.apply": "write",
    "core.undo": "write",
    "core.undo.peek": "read",
    "party.bonds": "read",
    "party.link": "write",
    "party.unlink": "write",
    "party.duplicates.find": "read",
    "party.duplicates.merge": "write",
    "party.openingDebt": "write",
    "party.accounts": "read",
    "party.account.state": "read",
    "party.account.statement": "read",
    "party.account.debtors": "read",
    "units.history": "read",
    "units.move": "write",
    "units.owner.change": "write",
    "messaging.recipient": "read",
    "messaging.invitations": "read",
    "messaging.invite": "write",
    "messaging.answer": "write",
    "messaging.task.list": "read",
    "messaging.task.add": "write",
    "messaging.task.complete": "write",
    "messaging.task.cancel": "write",
    "attachments.missing": "read",
    "attachments.letter": "read",
    "catalog.price.preview": "read",
    "program.group.suggest": "read",
    "program.group.members": "read",
    "program.member.groups": "read",
    "program.member.move": "write",
    "enrollment.detail": "read",
    "enrollment.wizard.submit": "write",
    "enrollment.units.enroll": "write",
    "enrollment.freeze": "write",
    "enrollment.freeze.end": "write",
    "enrollment.freeze.cancel": "write",
    "enrollment.takeBack": "write",
    "enrollment.extra.reverse": "write",
    "enrollment.extend": "write",
    "enrollment.addEntitlement": "write",
    "enrollment.cancel.preview": "read",
    "enrollment.cancel": "write",
    "enrollment.cancel.reverse": "write",
    "enrollment.renew": "write",
    "schedule.board": "read",
    "schedule.series.preview": "read",
    "schedule.series.create": "write",
    "schedule.series.end": "write",
    "schedule.session.save": "write",
    "schedule.session.cancel": "write",
    "schedule.book": "write",
    "attendance.sessions": "read",
    "attendance.list": "read",
    "attendance.history": "read",
    "attendance.mark": "write",
    "attendance.markAll": "write",
    "attendance.sayNo": "write",
    "attendance.close": "write",
    "attendance.sheet": "read",
    "attendance.sheet.enter": "write",
    "attendance.makeups": "read",
    "attendance.makeup.assign": "write",
    "dashboard.tiles": "read",
    "dashboard.report.list": "read",
    "dashboard.report.get": "read",
    "dashboard.report.page": "read",
  });

/** The engine's channels: the records', the shared operations and its own. */
const MEMBERSHIP_CHANNELS = engineChannels({
  records: [...RECORDS, ...SERVICE_RECORDS],
  operations: { ...ENGINE_KIT_OPERATIONS, ...MEMBERSHIP_OPERATIONS },
  internal: [...ENGINE_KIT_INTERNAL_CHANNELS, ...MEMBERSHIP_OUTPUT_CHANNELS],
});

export {
  MEMBERSHIP_CHANNELS,
  MEMBERSHIP_OPERATIONS,
  MEMBERSHIP_OUTPUT_CHANNELS,
};

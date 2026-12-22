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

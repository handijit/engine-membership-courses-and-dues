import { exposeProgramBridge } from "@handijitcom/app-kit/preload";

/**
 * The engine's main-side channel a page reaches. The name is written here, so the program bundles
 * only app-kit's small preload (a test holds it equal to `ATTACHMENTS_CHANNEL`).
 */
const MEMBERSHIP_PRELOAD_CHANNELS = Object.freeze({
  invoke: Object.freeze({ "attachments:call": true } as const),
});

/** The preload of a program on the engine: `window.desktop` with the program's channels. */
const exposeMembershipProgramBridge = (): void => {
  exposeProgramBridge(MEMBERSHIP_PRELOAD_CHANNELS);
};

export { exposeMembershipProgramBridge, MEMBERSHIP_PRELOAD_CHANNELS };
